"""The only code that changes wallet balances.

Two primitives:
- transfer(): moves money between two wallets (two ledger lines, one transfer_id).
- post_external(): money entering or leaving the platform (deposit, payout,
  admin adjustment), one ledger line.

Both run in a transaction, update the balance with a conditional UPDATE so a
debit can never take a wallet below zero, and write the ledger line in the
same transaction.
"""

import logging
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.admin.models import StaffAction, record
from apps.notification.services import notify, notify_staff
from apps.rules.models import current_rules
from backend.api_exceptions import Conflict, InsufficientFunds

from . import paystack
from .models import Deposit, LedgerEntry, Wallet, Withdrawal

logger = logging.getLogger(__name__)

Entry = LedgerEntry.EntryType

# Why a top-up failed when money did arrive, but not the amount or currency asked for.
WRONG_AMOUNT = "amount_or_currency_mismatch"


def user_wallet(user_id) -> Wallet:
    wallet, _ = Wallet.objects.get_or_create(user_id=user_id, defaults={"kind": Wallet.Kind.USER})
    return wallet


def system_wallet(kind) -> Wallet:
    wallet, _ = Wallet.objects.get_or_create(kind=kind, user=None)
    return wallet


def _apply(wallet_id, amount_pesewas, entry_type, transfer_id, *, errand=None, memo="", actor=None):
    rows = Wallet.objects.filter(pk=wallet_id)
    if amount_pesewas < 0:
        rows = rows.filter(balance_pesewas__gte=-amount_pesewas)
    updated = rows.update(
        balance_pesewas=F("balance_pesewas") + amount_pesewas, updated_at=timezone.now()
    )
    balance_after = Wallet.objects.values_list("balance_pesewas", flat=True).get(pk=wallet_id)
    if not updated:
        raise InsufficientFunds(required_pesewas=-amount_pesewas, balance_pesewas=balance_after)
    return LedgerEntry.objects.create(
        wallet_id=wallet_id,
        transfer_id=transfer_id,
        entry_type=entry_type,
        amount_pesewas=amount_pesewas,
        balance_after_pesewas=balance_after,
        errand=errand,
        memo=memo,
        created_by=actor,
    )


@transaction.atomic
def transfer(from_wallet_id, to_wallet_id, amount_pesewas, entry_type, *, errand=None, memo="", actor=None):
    if amount_pesewas <= 0:
        raise ValueError("transfer amount must be positive")
    # Lock both rows in a fixed order so two opposite transfers cannot deadlock.
    list(
        Wallet.objects.select_for_update()
        .filter(pk__in=[from_wallet_id, to_wallet_id])
        .order_by("pk")
        .values_list("pk", flat=True)
    )
    transfer_id = uuid.uuid4()
    _apply(from_wallet_id, -amount_pesewas, entry_type, transfer_id, errand=errand, memo=memo, actor=actor)
    _apply(to_wallet_id, amount_pesewas, entry_type, transfer_id, errand=errand, memo=memo, actor=actor)
    return transfer_id


@transaction.atomic
def post_external(wallet_id, amount_pesewas, entry_type, *, memo="", actor=None):
    if amount_pesewas == 0:
        raise ValueError("amount must be non-zero")
    return _apply(wallet_id, amount_pesewas, entry_type, uuid.uuid4(), memo=memo, actor=actor)


# Deposits (Paystack) ----------------------------------------------------------


def start_deposit(user, amount_pesewas) -> Deposit:
    """Create a pending deposit and get a Paystack checkout URL.

    The Paystack call happens outside any transaction so no row locks are held
    while waiting on the network. If Paystack fails the deposit is marked failed
    and PaymentProviderError propagates; nothing is credited.
    """
    wallet = user_wallet(user.id)
    deposit = Deposit.objects.create(
        wallet=wallet,
        amount_pesewas=amount_pesewas,
        reference=f"TSD-{uuid.uuid4().hex[:20].upper()}",
    )
    try:
        deposit.authorization_url = paystack.initialize_transaction(
            email=user.email,
            amount_pesewas=amount_pesewas,
            reference=deposit.reference,
            callback_url=f"{settings.FRONTEND_URL}/wallet/topup?reference={deposit.reference}",
        )
    except Exception:
        deposit.status = Deposit.Status.FAILED
        deposit.failure_reason = "initialize_failed"
        deposit.save(update_fields=["status", "failure_reason", "updated_at"])
        raise
    deposit.save(update_fields=["authorization_url", "updated_at"])
    return deposit


def mark_deposit_succeeded(reference, amount_pesewas, currency, *, agreed_pesewas=None, staff=None):
    """Credit a deposit once. Safe to call any number of times for the same
    reference (webhook retries, reconciliation): only the first call credits.

    An amount other than the one asked for is credited only when a staff member
    has agreed to exactly that amount."""
    with transaction.atomic():
        deposit = Deposit.objects.select_for_update().filter(reference=reference).first()
        if deposit is None:
            logger.warning("Paystack success for unknown deposit reference %s", reference)
            return None
        if deposit.status == Deposit.Status.SUCCEEDED:
            return deposit
        right_amount = amount_pesewas == deposit.amount_pesewas or (
            agreed_pesewas is not None and amount_pesewas == agreed_pesewas
        )
        if currency != settings.TSUMI_CURRENCY or not right_amount:
            if deposit.failure_reason != WRONG_AMOUNT:
                deposit.status = Deposit.Status.FAILED
                deposit.failure_reason = WRONG_AMOUNT
                deposit.save(update_fields=["status", "failure_reason", "updated_at"])
                logger.error("Deposit %s amount/currency mismatch; not credited", deposit.id)
                notify_staff("money", "staff_topup", "A top-up arrived with the wrong amount", reference)
            return deposit
        memo = reference
        if amount_pesewas != deposit.amount_pesewas:
            memo = f"{reference}, asked for GHS {deposit.amount_pesewas / 100:.2f}"
        deposit.amount_pesewas = amount_pesewas
        deposit.status = Deposit.Status.SUCCEEDED
        deposit.paid_at = timezone.now()
        deposit.failure_reason = ""
        deposit.save(update_fields=["amount_pesewas", "status", "paid_at", "failure_reason", "updated_at"])
        post_external(deposit.wallet_id, amount_pesewas, Entry.DEPOSIT, memo=memo, actor=staff)
        if staff:
            record(
                staff, "money", StaffAction.Action.TOPUP_CREDITED, user_id=deposit.wallet.user_id,
                text=f"GHS {amount_pesewas / 100:.2f}, {memo}",
            )
        notify(
            deposit.wallet.user_id,
            "deposit_succeeded",
            "Wallet topped up",
            f"GHS {deposit.amount_pesewas / 100:.2f} was added to your wallet.",
        )
        return deposit


def check_deposit(deposit, *, agreed_pesewas=None, staff=None):
    """Ask Paystack what became of a deposit and settle it if there is an answer.
    Returns (deposit, Paystack's answer). If Paystack is down, nothing changes."""
    answer = paystack.verify_transaction(deposit.reference)
    now = timezone.now()
    if answer.get("status") == "success":
        deposit = mark_deposit_succeeded(
            deposit.reference, answer.get("amount"), answer.get("currency"), agreed_pesewas=agreed_pesewas, staff=staff
        )
    # "abandoned" is also Paystack's word for a checkout that is still open, so give it an hour.
    elif answer.get("status") in ("failed", "abandoned", "reversed") and deposit.created_at <= now - timedelta(hours=1):
        Deposit.objects.filter(pk=deposit.pk, status=Deposit.Status.PENDING).update(
            status=Deposit.Status.FAILED, failure_reason=answer["status"], updated_at=now
        )
        deposit.refresh_from_db()
    return deposit, answer


def deposits_needing_a_person():
    """Paystack still has no answer hours after the job that asks it should have settled
    the deposit, or money arrived that does not match what was asked for."""
    return Deposit.objects.filter(
        Q(status=Deposit.Status.PENDING, created_at__lte=timezone.now() - timedelta(hours=2))
        | Q(status=Deposit.Status.FAILED, failure_reason=WRONG_AMOUNT)
    )


# Withdrawals (manual MoMo payout by an admin) ---------------------------------


def request_withdrawal(user, amount_pesewas, network, momo_number) -> Withdrawal:
    minimum = current_rules().min_withdrawal_pesewas
    if amount_pesewas < minimum:
        raise ValidationError({"amount_pesewas": f"The minimum withdrawal is GHS {minimum / 100:.2f}."})
    return withdraw(user, amount_pesewas, network, momo_number)


@transaction.atomic
def withdraw(user, amount_pesewas, network, momo_number) -> Withdrawal:
    """Any amount, however small: the last of someone's money when their account is deleted."""
    wallet = user_wallet(user.id)
    withdrawal = Withdrawal.objects.create(
        wallet=wallet, amount_pesewas=amount_pesewas, network=network, momo_number=momo_number
    )
    transfer(
        wallet.id,
        system_wallet(Wallet.Kind.PAYOUT_CLEARING).id,
        amount_pesewas,
        Entry.WITHDRAWAL_HOLD,
        memo=f"Withdrawal {withdrawal.id}",
        actor=user,
    )
    notify_staff(
        "money", "staff_withdrawal", "A withdrawal to pay",
        f"GHS {amount_pesewas / 100:.2f} to {withdrawal.get_network_display()}",
    )
    return withdrawal


def lock_balance(user_id) -> int:
    """Someone's balance, held as it is until the transaction ends. Locks what paying it out
    needs too, in the same order as transfer()."""
    wallet_ids = [user_wallet(user_id).id, system_wallet(Wallet.Kind.PAYOUT_CLEARING).id]
    rows = Wallet.objects.select_for_update().filter(pk__in=wallet_ids).order_by("pk")
    return dict(rows.values_list("pk", "balance_pesewas"))[wallet_ids[0]]


@transaction.atomic
def settle_withdrawal(withdrawal_id, admin, *, approve, payout_reference="", reason=""):
    """PENDING -> PAID (money left the platform) or PENDING -> REJECTED (money
    returned to the user's wallet). Exactly once, under a row lock."""
    withdrawal = Withdrawal.objects.select_for_update().select_related("wallet").get(pk=withdrawal_id)
    if withdrawal.status != Withdrawal.Status.PENDING:
        raise Conflict(f"Withdrawal is already {withdrawal.status}.")
    if withdrawal.wallet.user_id == admin.id:
        raise PermissionDenied("This is your own withdrawal. Someone else has to settle it.")
    clearing = system_wallet(Wallet.Kind.PAYOUT_CLEARING)
    if approve:
        post_external(
            clearing.id, -withdrawal.amount_pesewas, Entry.PAYOUT,
            memo=f"Withdrawal {withdrawal.id} {payout_reference}".strip(), actor=admin,
        )
        withdrawal.status = Withdrawal.Status.PAID
        withdrawal.payout_reference = payout_reference
        title, body = "Withdrawal paid", "Your withdrawal has been sent to your mobile money wallet."
    else:
        transfer(
            clearing.id, withdrawal.wallet_id, withdrawal.amount_pesewas,
            Entry.WITHDRAWAL_REVERSAL, memo=f"Withdrawal {withdrawal.id} rejected", actor=admin,
        )
        withdrawal.status = Withdrawal.Status.REJECTED
        withdrawal.rejection_reason = reason
        title, body = "Withdrawal rejected", f"The money is back in your wallet. Reason: {reason}"
    withdrawal.reviewed_by = admin
    withdrawal.reviewed_at = timezone.now()
    withdrawal.save()
    notify(withdrawal.wallet.user_id, "withdrawal_" + withdrawal.status, title, body)
    return withdrawal
