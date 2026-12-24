"""Deleting an account, with 30 days to change your mind.

Asking for it switches the account off, signs it out everywhere and pays out what is in the
wallet. Until `due_at` the person can sign in and keep the account. After that, erase()
empties everything personal, in the database and in storage. What the books need stays,
without a name: amounts, dates, payment references, and which account they belonged to.

Everything here first locks the user's row, so asking twice, changing your mind, staff
stepping in and erasing always happen one after the other.
"""

from datetime import timedelta

from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Case, Q, Value, When
from django.utils import timezone
from django.utils.formats import date_format
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken

from apps.admin.models import StaffAction
from apps.Authentication.sessions import end_sessions
from apps.chat.models import Message
from apps.chat.realtime import disconnect
from apps.dispute.models import Dispute
from apps.errand.models import Errand, ErrandEvent, ErrandStop, Rating
from apps.errand.services import LEGAL_TRANSITIONS
from apps.notification.models import Notification
from apps.notification.services import notify
from apps.notification.tasks import email_account_deleted
from apps.trust.models import UserBadge
from apps.wallet.models import Deposit, LedgerEntry, Wallet, Withdrawal
from apps.wallet.services import (
    deposits_needing_a_person,
    lock_balance,
    system_wallet,
    transfer,
    user_wallet,
    withdraw,
)
from backend.api_exceptions import Conflict, FilesUnavailable
from backend.files import chat_folder, file_key

from .models import AccountDeletion, AgentProfile, User, kyc_folder

# The public site says this number too: /delete-account, the privacy policy and the FAQ.
RECOVERY_DAYS = 30

# What staff wrote down when they moved money by hand. It says why, so it stays with the books.
MONEY_ACTIONS = (
    StaffAction.Action.TOPUP_CREDITED,
    StaffAction.Action.WITHDRAWAL_PAID,
    StaffAction.Action.WALLET_ADJUSTED,
)


class NotYet(Exception):
    """The time is up, but this account can't be erased yet. The text tells staff why."""


def deletes_at():
    """When an account is erased if its owner asks for it now."""
    return timezone.now() + timedelta(days=RECOVERY_DAYS)


def running_errands(user):
    """Errands that can still change. Money is held for them, so both accounts have to stay."""
    return Errand.objects.filter(Q(customer=user) | Q(agent=user), status__in=list(LEGAL_TRANSITIONS))


def _locked(user_id):
    # no_key: ledger lines and notifications point at this row and must not wait for it.
    return User.objects.select_for_update(no_key=True).get(pk=user_id)


@transaction.atomic
def start_deletion(user, asked_by, network=None, momo_number=None, leave_money=False):
    """Switch an account off and set the moment it is erased. What is in the wallet goes to this
    mobile money number, or stays behind if the person says so. Asking again changes nothing."""
    user = _locked(user.pk)
    if user.is_staff:
        raise PermissionDenied("This is a staff account. An owner can suspend it instead.")
    if deletion := AccountDeletion.objects.filter(user=user).first():
        return deletion

    # Accepting an errand locks the runner's profile first, and posting one locks the wallet. With
    # both locked, no errand can start between the check below and the account being off.
    AgentProfile.objects.filter(user=user).update(is_available=False)
    balance = lock_balance(user.pk)
    if running_errands(user).exists():
        raise Conflict("An errand on this account is still running. It has to be finished or cancelled first.")

    money_note, left_behind = "", 0
    if balance and network and momo_number:
        withdrawal = withdraw(user, balance, network, momo_number)
        money_note = f"GHS {balance / 100:.2f} is on its way to your {withdrawal.get_network_display()} number. "
    elif balance and asked_by != user:
        raise Conflict(
            f"There is GHS {balance / 100:.2f} in their wallet. Only they can say where it goes, "
            "so ask them to delete the account themselves, or settle the money first."
        )
    elif balance and leave_money:
        left_behind = balance
    elif balance:
        raise ValidationError({"momo_number": f"There is GHS {balance / 100:.2f} in your wallet. Say where to send it."})

    user.is_active = False
    user.save(update_fields=["is_active"])
    end_sessions(user)
    disconnect(user.pk)
    deletion = AccountDeletion.objects.create(
        user=user, requested_by=asked_by, due_at=deletes_at(), left_behind_pesewas=left_behind
    )
    day = date_format(deletion.due_at, "j F Y")
    if asked_by == user:
        keep = (
            f"To keep it, sign in before {day} and choose Keep my account. "
            "If you didn't ask for this, do that now and then change your password."
        )
    else:
        keep = f"Tsumi support did this for you. To keep the account, write to support@tsumi.app before {day}."
    notify(
        user.pk, "account_leaving", f"Your account will be deleted on {day}",
        f"It is switched off until then. {money_note}{keep}",
    )
    return deletion


def stop_deletion(user):
    """Take back a deletion that isn't done yet. False when there was none. The caller has locked
    the user's row, and decides whether the account is on again."""
    stopped, _ = AccountDeletion.objects.filter(user=user, done_at=None).delete()
    if stopped:
        Notification.objects.filter(user=user, kind="account_leaving").delete()
    return bool(stopped)


@transaction.atomic
def keep_account(user):
    """The person signed in and wants their account back. Returns whether it is on again."""
    user = _locked(user.pk)
    deletion = AccountDeletion.objects.filter(user=user).first()
    if deletion and deletion.can_be_kept:
        stop_deletion(user)
        user.is_active = True
        user.save(update_fields=["is_active"])
    return user.is_active


# Erasing ------------------------------------------------------------------------


@transaction.atomic
def erase(user_id):
    """Erase one account whose time is up. Files go first: if storage fails, nothing in the
    database has changed and the next run starts over. Raises NotYet when something about the
    account has to be settled first. Running it again changes nothing."""
    user = _locked(user_id)
    deletion = AccountDeletion.objects.filter(user=user, done_at=None, due_at__lte=timezone.now()).first()
    if deletion is None:
        return
    require_settled(user, deletion, user_wallet(user.pk).balance_pesewas)
    _delete_files(user)
    # Only now, so a payment for this wallet never waits for storage.
    balance = lock_balance(user.pk)
    require_settled(user, deletion, balance)
    if balance:
        transfer(
            user_wallet(user.pk).pk, system_wallet(Wallet.Kind.PLATFORM).pk, balance,
            LedgerEntry.EntryType.ADJUSTMENT, memo="Left in the wallet of a deleted account",
        )
    email, first_name = user.email, user.first_name
    _empty(user)
    deletion.done_at = timezone.now()
    deletion.save(update_fields=["done_at", "updated_at"])
    transaction.on_commit(lambda: email_account_deleted.delay(email, first_name, str(deletion.pk)), robust=True)


def require_settled(user, deletion, balance):
    """Nobody loses money because their time is up."""
    if running_errands(user).exists():
        raise NotYet("An errand on this account is still running.")
    if Withdrawal.objects.filter(wallet__user=user, status=Withdrawal.Status.PENDING).exists():
        raise NotYet("Its last withdrawal still has to be paid.")
    if deposits_needing_a_person().filter(wallet__user=user).exists():
        raise NotYet("One of its top-ups still has to be checked.")
    if balance > deletion.left_behind_pesewas:
        raise NotYet(f"There is GHS {balance / 100:.2f} in its wallet that nobody has said where to send.")


def _delete_files(user):
    """ID photos, and every photo and voice note of the chats they were in."""
    in_chats = Message.objects.filter(
        Q(sender=user) | Q(recipient=user), kind__in=(Message.Kind.PHOTO, Message.Kind.VOICE)
    )
    try:
        for folder, known in (
            (kyc_folder(user.pk), AgentProfile.objects.filter(user=user, id_document__gt="")),
            (chat_folder(user.pk), in_chats),
        ):
            try:
                # Everything in the folder, so files that were replaced or never sent go too. A
                # listing stops at 1,000 names.
                while names := default_storage.listdir(folder)[1]:
                    for name in names:
                        default_storage.delete(f"{folder}/{name}")
            except FileNotFoundError:
                # Without a bucket, files are on the disk of whichever machine received them.
                if known.exists():
                    raise FilesUnavailable() from None
        # What others sent them is in the others' folders.
        for sender_id, message_id in in_chats.filter(recipient=user).values_list("sender", "pk"):
            default_storage.delete(file_key(sender_id, message_id))
    except FilesUnavailable:
        raise NotYet("Its photos and voice notes can't be reached, so they can't be deleted.") from None


def _empty(user):
    took_part = Q(errand__customer=user) | Q(errand__agent=user)
    Message.objects.filter(Q(sender=user) | Q(recipient=user)).delete()
    # Notifications to other people quote the title of the errand, or what staff wrote about it.
    Notification.objects.filter(
        Q(user=user)
        | Q(errand__customer=user)
        | Q(errand__agent=user, kind__in=("support_acted", "support_message", "dispute_resolved"))
    ).delete()
    ErrandStop.objects.filter(errand__customer=user).delete()
    ErrandEvent.objects.filter(took_part | Q(actor=user)).update(note="")
    Dispute.objects.filter(took_part).update(description="", resolution_note="")
    Rating.everything.filter(Q(rater=user) | Q(ratee=user)).update(comment="")
    StaffAction.objects.filter(took_part | Q(user=user)).exclude(action__in=MONEY_ACTIONS).update(text="")
    Errand.objects.filter(agent=user).update(cancel_reason="")
    Errand.objects.filter(customer=user).update(
        title=Case(*(When(errand_type=kind, then=Value(label)) for kind, label in Errand.ErrandType.choices)),
        description="",
        cancel_reason="",
        pickup_address="",
        pickup_lat=None,
        pickup_lng=None,
        dropoff_address="",
        dropoff_lat=None,
        dropoff_lng=None,
    )
    Deposit.objects.filter(wallet__user=user).update(authorization_url="")
    Withdrawal.objects.filter(wallet__user=user).update(momo_number="", rejection_reason="")
    UserBadge.objects.filter(user=user).delete()
    OutstandingToken.objects.filter(user=user).delete()
    AgentProfile.objects.filter(user=user).update(
        kyc_status=AgentProfile.KycStatus.NOT_SUBMITTED,
        kyc_rejection_reason="",
        kyc_submitted_at=None,
        kyc_reviewed_at=None,
        kyc_reviewed_by=None,
        id_type="",
        id_number="",
        id_document="",
        selfie="",
    )
    # Errands and payments of other people still point at this row, so it stays, with nobody in it.
    user.first_name, user.last_name = "Deleted account", ""
    user.email, user.phone_number, user.last_login = user.erased_email, None, None
    user.set_unusable_password()
    user.save()
