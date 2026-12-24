import tempfile
import time
import uuid
from datetime import timedelta
from pathlib import Path
from threading import Thread
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, unquote, urlsplit

import requests
from django.apps import apps as django_apps
from django.contrib.gis.db.models import GeometryField
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection, models, transaction
from django.test import SimpleTestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied
from rest_framework.test import APITestCase
from rest_framework.throttling import ScopedRateThrottle

from apps.chat.models import Message
from apps.dispute.models import Dispute
from apps.errand import services as errand_services
from apps.errand.models import Errand, Rating
from apps.errand.tests import API, assert_ledger_consistent, balance, make_user
from apps.notification.models import Notification
from apps.notification.tests import CONFIGURED, POST, reply
from apps.trust.models import TrustBadge
from apps.wallet.models import Deposit, LedgerEntry, Wallet, Withdrawal
from apps.wallet.services import mark_deposit_succeeded, post_external, settle_withdrawal, user_wallet
from backend.api_exceptions import Conflict

from .deletion import erase, start_deletion
from .models import AccountDeletion, AgentProfile, User
from .tasks import erase_due_accounts

# Every column that can hold something about a person: what erase() empties, and what stays. A new
# column has to be added here, and to ErasingTests.use_everything() if it is emptied.
EMPTIED = {
    "User.User": "email first_name last_name password phone_number",
    "User.AgentProfile": "id_document id_number kyc_rejection_reason selfie",
    "chat.Message": "body levels",
    "custom_admin.StaffAction": "text",
    "dispute.Dispute": "description resolution_note",
    "errand.Errand": "cancel_reason description dropoff_address dropoff_lat dropoff_lng"
    " pickup_address pickup_lat pickup_lng title",
    "errand.ErrandEvent": "note",
    "errand.ErrandStop": "address lat lng note",
    "errand.Rating": "comment",
    "notification.Notification": "body title",
    "wallet.Deposit": "authorization_url",
    "wallet.Withdrawal": "momo_number rejection_reason",
}
STAYS = {
    # The books: what a payment is found by, and why staff moved money by hand.
    "wallet.Deposit": "failure_reason reference",
    "wallet.LedgerEntry": "memo",
    "wallet.Wallet": "currency",
    "wallet.Withdrawal": "payout_reference",
    # Words from the code, not from people.
    "custom_admin.StaffAction": "area",
    "errand.ErrandEvent": "from_status to_status",
    "notification.Notification": "kind",
    # Not about one person.
    "geo.ServiceArea": "boundary name note",
    "rules.Rules": "pause_note",
    "trust.TrustBadge": "code description icon name",
}

PASSWORD = "Str0ng-pass!"
MOMO = {"network": "mtn", "momo_number": "0201112224"}
STATICFILES = {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"}
BUCKET = override_settings(
    R2_ENDPOINT_URL="https://r2.test",
    R2_BUCKET="b",
    R2_ACCESS_KEY_ID="id",
    R2_SECRET_ACCESS_KEY="secret",
    STORAGES={"default": {"BACKEND": "backend.files.BucketStorage"}, "staticfiles": STATICFILES},
)


class FakeBucket:
    """As much of R2 as BucketStorage uses. A listing holds two names, where R2 holds 1,000."""

    def __init__(self, *names):
        self.files = dict.fromkeys(names, b"photo")
        self.down = False

    def __call__(self, method, url, data=None, timeout=None):
        assert timeout, "Every call to R2 needs a timeout."
        if self.down:
            raise requests.ConnectionError(url)
        link = urlsplit(url)
        name = unquote(link.path).removeprefix("/b").removeprefix("/")
        if not name:
            found = [file for file in sorted(self.files) if file.startswith(parse_qs(link.query)["prefix"][0])]
            return Mock(ok=True, status_code=200, text="".join(f"<Key>{file}</Key>" for file in found[:2]))
        if method == "PUT":
            self.files[name] = data
        elif method == "DELETE":
            self.files.pop(name, None)
        elif name not in self.files:
            return Mock(ok=False, status_code=404)
        return Mock(ok=True, status_code=200, content=self.files.get(name))


class DeletionTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        emails = patch(POST, return_value=reply(202))
        self.emails = emails.start()
        self.addCleanup(emails.stop)
        self.customer = make_user("customer@example.test")
        self.runner = make_user("runner@example.test", User.UserType.AGENT)
        self.staff = make_user("owner@example.test", is_staff=True, is_superuser=True)

    def sign_in(self, user, password=PASSWORD, **extra):
        self.client.force_authenticate(None)
        return self.client.post(
            f"{API}/auth/login/", {"email": user.email, "password": password, **extra}, format="json"
        )

    def delete(self, user, password=PASSWORD, **money):
        self.client.force_authenticate(user)
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(f"{API}/auth/delete-account/", {"password": password, **money}, format="json")

    def fund(self, user, pesewas):
        post_external(user_wallet(user.pk).pk, pesewas, LedgerEntry.EntryType.ADJUSTMENT, memo="test funding")

    def errand(self, status, customer=None, agent=None):
        return Errand.objects.create(
            customer=customer or self.customer, agent=agent, status=status, title="Buy rice", errand_type="shopping",
            price_pesewas=1000, commission_bps=1500, commission_pesewas=150, agent_payout_pesewas=850,
        )

    def time_is_up(self, user):
        AccountDeletion.objects.filter(user=user).update(due_at=timezone.now())

    def run_the_job(self):
        with self.captureOnCommitCallbacks(execute=True):
            erase_due_accounts()

    def state(self, user):
        return User.objects.get(pk=user.pk).state

    def sent(self):
        """The emails since the last time this was asked."""
        emails = [call.kwargs["json"] for call in self.emails.call_args_list]
        self.emails.reset_mock()
        return emails


class AskingTests(DeletionTestCase):
    def test_the_account_is_off_everywhere_at_once(self):
        AgentProfile.objects.update(is_available=True)
        session = self.sign_in(self.runner).data
        response = self.delete(self.runner)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertAlmostEqual(
            response.data["deletes_at"], timezone.now() + timedelta(days=30), delta=timedelta(minutes=1)
        )
        self.assertEqual(self.state(self.runner), "leaving")
        self.assertFalse(AgentProfile.objects.get().is_available)
        self.client.force_authenticate(None)
        refresh = self.client.post(f"{API}/auth/refresh_token/", {"refresh": session["refresh"]})
        self.assertEqual(refresh.status_code, 401)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {session['access']}")
        self.assertEqual(self.client.get(f"{API}/auth/user/").status_code, 401)

    def test_the_password_is_asked_for_again(self):
        response = self.delete(self.customer, password="not-it")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error"]["details"][0]["field"], "password")
        self.assertEqual(self.state(self.customer), "active")
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(f"{API}/auth/delete-account/", {"password": PASSWORD}).status_code, 401)

    def test_guessing_the_password_is_slowed_down_but_the_page_opens(self):
        with patch.object(ScopedRateThrottle, "THROTTLE_RATES", {"auth": "2/min"}):
            tries = [self.delete(self.customer, password="not-it").status_code for _ in range(3)]
            self.assertEqual(tries, [400, 400, 429])
            self.assertEqual(self.client.get(f"{API}/auth/delete-account/").status_code, 200)

    def test_the_page_shows_what_applies(self):
        self.fund(self.runner, 730)
        Withdrawal.objects.create(
            wallet=user_wallet(self.runner.pk), amount_pesewas=2000, network="mtn", momo_number="+233201112224"
        )
        self.errand("completed", agent=self.runner)
        running = self.errand("in_progress", agent=self.runner)
        self.client.force_authenticate(self.runner)
        data = self.client.get(f"{API}/auth/delete-account/").data
        self.assertEqual(
            (data["recovery_days"], data["balance_pesewas"], data["pending_withdrawals_pesewas"]), (30, 730, 2000)
        )
        self.assertEqual(
            list(data["running_errands"]), [{"id": running.pk, "title": "Buy rice", "status": "in_progress"}]
        )

    def test_the_last_of_the_money_goes_to_their_phone_however_little_it_is(self):
        self.fund(self.customer, 7)
        for incomplete in ({}, {"network": "mtn"}, {"momo_number": "0201112224"}):
            refused = self.delete(self.customer, **incomplete)
            self.assertEqual(refused.status_code, 400)
            self.assertIn("GHS 0.07", refused.data["error"]["message"])
        self.assertEqual(self.delete(self.customer, network="mtn", momo_number="123").status_code, 400)
        self.assertEqual(self.state(self.customer), "active")
        self.assertEqual(self.delete(self.customer, **MOMO).status_code, 200)
        withdrawal = Withdrawal.objects.get()
        self.assertEqual(
            (withdrawal.amount_pesewas, withdrawal.momo_number, withdrawal.status), (7, "+233201112224", "pending")
        )
        self.assertEqual((balance(self.customer), balance(kind=Wallet.Kind.PAYOUT_CLEARING)), (0, 7))
        self.assertEqual(Notification.objects.get(kind="staff_withdrawal").body, "GHS 0.07 to MTN MoMo")
        assert_ledger_consistent(self)

    def test_money_can_stay_behind_so_nobody_is_kept_in(self):
        self.fund(self.customer, 500)
        self.assertEqual(self.delete(self.customer, leave_money=True).status_code, 200)
        self.assertEqual((balance(self.customer), Withdrawal.objects.count()), (500, 0))
        self.assertEqual(AccountDeletion.objects.get().left_behind_pesewas, 500)

    def test_a_running_errand_has_to_end_first(self):
        for status in ("open", "accepted", "in_progress", "delivered", "disputed"):
            errand = self.errand(status, agent=None if status == "open" else self.runner)
            for person in (self.customer, self.runner) if errand.agent else (self.customer,):
                response = self.delete(person)
                self.assertEqual((response.status_code, self.state(person)), (409, "active"), status)
            errand.delete()
        for status in ("completed", "cancelled", "refunded"):
            self.errand(status, agent=self.runner)
        self.assertEqual(self.delete(self.customer).status_code, 200)
        self.assertEqual(self.delete(self.runner).status_code, 200)

    def test_asking_twice_keeps_the_first_date_and_pays_once(self):
        self.fund(self.customer, 500)
        first, again = [self.delete(self.customer, **MOMO) for _ in range(2)]
        self.assertEqual((first.status_code, again.status_code), (200, 200))
        self.assertEqual(first.data, again.data)
        self.assertEqual((AccountDeletion.objects.count(), Withdrawal.objects.count()), (1, 1))

    def test_staff_accounts_are_not_deleted_this_way(self):
        self.assertEqual(self.delete(self.staff).status_code, 403)
        self.assertEqual(self.state(self.staff), "active")

    @CONFIGURED
    def test_they_get_the_date_by_email(self):
        self.fund(self.customer, 500)
        day = self.delete(self.customer, **MOMO).data["deletes_at"]
        [email] = self.sent()
        self.assertEqual(email["to_email"], "customer@example.test")
        self.assertIn(f"deleted on {day.day} {day:%B %Y}", email["text_content"])
        self.assertIn("GHS 5.00 is on its way to your MTN MoMo number.", email["text_content"])
        self.assertIn("choose Keep my account", email["text_content"])


class KeepingTests(DeletionTestCase):
    def test_signing_in_asks_first_and_then_keeps_it(self):
        elsewhere = self.sign_in(self.customer).data["refresh"]
        self.delete(self.customer)
        due_at = AccountDeletion.objects.get().due_at
        asked = self.sign_in(self.customer)
        self.assertEqual((asked.status_code, asked.data["error"]["code"]), (409, "account_being_deleted"))
        self.assertEqual(asked.data["error"]["meta"], {"deletes_at": due_at, "can_keep": True})
        self.assertEqual(self.state(self.customer), "leaving")

        kept = self.sign_in(self.customer, restore=True)
        self.assertEqual(kept.status_code, 200)
        self.assertTrue(kept.data["user"]["is_active"])
        self.assertEqual((self.state(self.customer), AccountDeletion.objects.count()), ("active", 0))
        self.assertFalse(Notification.objects.filter(kind="account_leaving").exists())
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {kept.data['access']}")
        self.assertEqual(self.client.get(f"{API}/auth/user/").status_code, 200)
        # A phone that was signed in before stays signed out.
        self.client.credentials()
        self.assertEqual(self.client.post(f"{API}/auth/refresh_token/", {"refresh": elsewhere}).status_code, 401)
        # The same button tapped twice, and a deletion later on, both work.
        self.assertEqual(self.sign_in(self.customer, restore=True).status_code, 200)
        self.assertEqual(self.delete(self.customer).status_code, 200)

    def test_a_wrong_password_learns_nothing(self):
        self.delete(self.customer)
        answers = [self.sign_in(person, "not-it", restore=True) for person in (self.customer, self.runner)]
        self.assertEqual([answer.status_code for answer in answers], [401, 401])
        self.assertEqual(answers[0].data, answers[1].data)
        self.assertEqual(self.state(self.customer), "leaving")

    def test_it_is_too_late_from_the_promised_moment(self):
        self.delete(self.customer)
        self.time_is_up(self.customer)
        response = self.sign_in(self.customer, restore=True)
        self.assertEqual((response.status_code, response.data["error"]["meta"]["can_keep"]), (409, False))
        self.assertEqual(self.state(self.customer), "leaving")

    def test_signing_in_never_opens_what_staff_closed(self):
        User.objects.filter(pk=self.runner.pk).update(is_active=False)
        suspended = self.sign_in(self.runner, restore=True)
        self.assertEqual(suspended.status_code, 401)
        self.assertIn("suspended", suspended.data["error"]["message"])
        start_deletion(self.customer, asked_by=self.staff)
        by_staff = self.sign_in(self.customer, restore=True)
        self.assertEqual((by_staff.status_code, by_staff.data["error"]["meta"]["can_keep"]), (409, False))
        self.assertIn("support@tsumi.app", by_staff.data["error"]["message"])
        self.assertEqual((self.state(self.runner), self.state(self.customer)), ("suspended", "leaving"))

    @CONFIGURED
    def test_a_forgotten_password_does_not_lock_them_out(self):
        self.delete(self.customer)
        self.client.force_authenticate(None)
        self.client.post(f"{API}/auth/password-reset/", {"email": self.customer.email})
        link = self.sent()[-1]["text_content"].split("#")[1].split()[0]
        uid, token = (part.split("=", 1)[1] for part in link.split("&"))
        changed = self.client.post(
            f"{API}/auth/password-reset/confirm/", {"uid": uid, "token": token, "new_password": "a-Fresh-pass-91"}
        )
        self.assertEqual(changed.status_code, 204)
        self.assertEqual(self.sign_in(self.customer, "a-Fresh-pass-91").status_code, 409)
        self.assertEqual(self.sign_in(self.customer, "a-Fresh-pass-91", restore=True).status_code, 200)

    @CONFIGURED
    def test_they_still_hear_about_their_money_and_it_comes_back_with_them(self):
        self.fund(self.customer, 500)
        self.delete(self.customer, **MOMO)
        with self.captureOnCommitCallbacks(execute=True):
            settle_withdrawal(Withdrawal.objects.get().pk, self.staff, approve=False, reason="Wrong number")
        self.assertIn("The money is back in your wallet", self.sent()[-1]["text_content"])
        self.assertEqual(self.sign_in(self.customer, restore=True).status_code, 200)
        self.assertEqual(balance(self.customer), 500)

    def test_signing_up_again_meanwhile_points_to_the_account_they_have(self):
        self.delete(self.customer)
        self.client.force_authenticate(None)
        body = {"email": self.customer.email, "password": PASSWORD, "first_name": "Test", "last_name": "User"}
        response = self.client.post(f"{API}/auth/register/", body, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("Log in instead", response.data["error"]["message"])


def tables_with(words):
    """(table, word) for every word that is still in any column of any row of the database."""
    found = set()
    with connection.cursor() as cursor:
        for table in connection.introspection.table_names(cursor):
            for word in words:
                cursor.execute(f'SELECT count(*) FROM "{table}" AS line WHERE line::text ILIKE %s', [f"%{word}%"])
                if cursor.fetchone()[0]:
                    found.add((table, word))
    return found


class EveryColumnTests(SimpleTestCase):
    def test_a_new_column_is_not_forgotten(self):
        free = (models.CharField, models.TextField, models.FileField, models.DecimalField, GeometryField)
        columns = {
            f"{model._meta.label}.{field.name}"
            for model in django_apps.get_models()
            if model.__module__.startswith("apps.")
            for field in model._meta.concrete_fields
            if isinstance(field, (*free, models.JSONField)) and not field.choices
        }
        known = {f"{label}.{name}" for part in (EMPTIED, STAYS) for label in part for name in part[label].split()}
        self.assertEqual(columns, known, "Say at the top of this file whether erase() empties it.")


@CONFIGURED
@BUCKET
class ErasingTests(DeletionTestCase):
    """Two people who used everything Tsumi has, and then one of them leaves."""

    CUSTOMER_WORDS = (
        "Abena", "Zormelo", "customer@example.test", "241112223", "201112224", "Cantonments", "Nungua", "5.603",
        "insulin", "Gate code", "blue door", "changed my plans", "always friendly", "box was open", "called us twice",
        "paystack.com/customer",
    )
    RUNNER_WORDS = (
        "Kwadwo", "Quarshie", "runner@example.test", "241115556", "551113335", "GHA-111222333-4", "blurry",
        "near the shop", "flat tyre", "always friendly", "box was open", "knows the area", "paystack.com/agent",
        "never came", "card has expired",
    )

    def setUp(self):
        super().setUp()
        self.bucket = FakeBucket()
        storage = patch("backend.files.requests.request", side_effect=self.bucket)
        storage.start()
        self.addCleanup(storage.stop)
        for person, first_name, last_name, phone_number in (
            (self.customer, "Abena", "Zormelo", "+233241112223"), (self.runner, "Kwadwo", "Quarshie", "+233241115556")
        ):
            person.first_name, person.last_name, person.phone_number = first_name, last_name, phone_number
            person.last_login = timezone.now()
            person.save()
        self.fund(self.customer, 20_000)

    def call(self, user, path, expect, body=None, **how):
        self.client.force_authenticate(user)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(f"{API}/{path}/", body or {}, **{"format": "json", **how})
        self.assertEqual(response.status_code, expect, (path, response.data))
        return response.data

    def send_file(self, sender, errand_id, sent=True, **message):
        message_id = str(uuid.uuid4())
        upload = {"id": message_id, "content_type": "image/jpeg", "size": 5}
        link = self.call(sender, f"chat/{errand_id}/upload", 200, upload)["url"]
        self.bucket("PUT", link, data=b"photo", timeout=1)
        if sent:
            self.call(sender, f"chat/{errand_id}/messages", 201, {"id": message_id, **message})

    def post_errand(self):
        return self.call(self.customer, "errands", 201, {
            "title": "Pick up insulin", "description": "The insulin has to stay cold", "errand_type": "pickup",
            "price_pesewas": 5000,
            "stops": [
                {"kind": "pickup", "address": "Cantonments 14", "lat": "5.603700", "lng": "-0.187000"},
                {"kind": "dropoff", "address": "Nungua 9", "note": "Gate code 4411"},
            ],
        })["id"]

    def use_everything(self):
        photos = {
            name: SimpleUploadedFile(f"{name}.jpg", b"photo", content_type="image/jpeg")
            for name in ("id_document", "selfie")
        }
        AgentProfile.objects.update(kyc_status="not_submitted")
        papers = {"id_type": "ghana_card", "id_number": "GHA-111222333-4", **photos}
        self.call(self.runner, "agents/me/kyc", 201, papers, format="multipart")
        decide = f"admin/users/{self.runner.pk}/kyc"
        self.call(self.staff, decide, 200, {"decision": "reject", "reason": "The photo is blurry"})
        for photo in photos.values():
            photo.seek(0)
        self.call(self.runner, "agents/me/kyc", 201, papers, format="multipart")
        self.call(self.staff, decide, 200, {"decision": "approve"})
        self.assertEqual(len(self.bucket.files), 4)  # the photos that were replaced are still there

        done = self.post_errand()
        self.call(self.runner, f"errands/{done}/accept", 200)
        self.call(self.customer, f"chat/{done}/messages", 201, {"id": str(uuid.uuid4()), "body": "The blue door"})
        self.call(self.runner, f"chat/{done}/messages", 201, {"id": str(uuid.uuid4()), "body": "I'm near the shop"})
        for person in (self.customer, self.runner):
            for _ in range(3):
                self.send_file(person, done, kind="photo", width=9, height=9)
            self.send_file(person, done, kind="voice", duration_ms=900, levels="123")
            self.send_file(person, done, sent=False)
        self.call(self.runner, f"errands/{done}/start", 200)
        self.call(self.runner, f"errands/{done}/deliver", 200)
        self.call(self.customer, f"errands/{done}/confirm", 200)
        self.call(self.customer, f"errands/{done}/rate", 200, {"stars": 4, "comment": "Kwadwo is always friendly"})

        dropped = self.post_errand()
        self.call(self.runner, f"errands/{dropped}/accept", 200)
        self.call(self.runner, f"errands/{dropped}/release", 204)
        self.call(self.customer, f"errands/{dropped}/cancel", 200, {"reason": "I changed my plans"})

        disputed = self.post_errand()
        self.call(self.runner, f"errands/{disputed}/accept", 200)
        self.call(self.staff, f"admin/errands/{disputed}/start", 200, {"note": "Kwadwo had a flat tyre"})
        self.call(self.customer, "disputes", 201, {
            "errand": disputed, "reason": "damaged", "description": "The box was open",
        })
        self.call(self.staff, f"admin/disputes/{Dispute.objects.get().pk}/resolve", 200, {
            "resolution": "refund_customer", "note": "Abena sent a photo, the box was open",
        })

        late = self.post_errand()
        self.call(self.runner, f"errands/{late}/accept", 200)
        self.call(self.staff, f"admin/errands/{late}/cancel", 200, {"reason": "Kwadwo never came"})

        self.call(self.staff, f"admin/users/{self.customer.pk}/notes", 201, {"text": "Abena called us twice"})
        self.call(self.staff, f"admin/users/{self.runner.pk}/notes", 201, {"text": "Kwadwo knows the area"})
        for person in (self.customer, self.runner):
            self.call(self.staff, f"admin/users/{person.pk}/message", 204, {"title": "Hello", "body": "We called you"})
            Deposit.objects.create(
                wallet=user_wallet(person.pk), amount_pesewas=100, reference=f"TSD-{person.user_type}",
                status="succeeded", authorization_url=f"https://checkout.paystack.com/{person.user_type}",
            )
            self.fund(person, 3000)
            for action, answer in (
                ("approve", {"payout_reference": "MP-77"}),
                ("reject", {"reason": f"The number is not in the name of {person.first_name}"}),
            ):
                self.call(person, "wallet/withdrawals", 201, {"amount_pesewas": 1500, **self.momo(person)})
                pending = Withdrawal.objects.get(status="pending")
                self.call(self.staff, f"admin/withdrawals/{pending.pk}/{action}", 200, answer)
            self.assertEqual(self.sign_in(person).status_code, 200)
        TrustBadge.objects.create(code="kind", name="Kind", description="Says thank you")
        self.call(self.staff, f"admin/users/{self.runner.pk}/badges/kind", 204)
        self.call(self.staff, decide, 200, {"decision": "revoke", "reason": "The card has expired"})

    def momo(self, person):
        return MOMO if person == self.customer else {"network": "mtn", "momo_number": "0551113335"}

    def leave(self, person):
        self.assertEqual(self.delete(person, **self.momo(person)).status_code, 200)
        last = Withdrawal.objects.get(status="pending")
        settle_withdrawal(last.pk, self.staff, approve=True, payout_reference="MP-78")
        self.time_is_up(person)
        self.sent()

    def test_nothing_personal_is_left_of_a_customer(self):
        self.use_everything()
        self.assertEqual({word for _, word in tables_with(self.CUSTOMER_WORDS)}, set(self.CUSTOMER_WORDS))
        self.leave(self.customer)
        money = (balance(self.runner), balance(kind=Wallet.Kind.PLATFORM), balance(kind=Wallet.Kind.ESCROW))
        lines, theirs = LedgerEntry.objects.count(), Errand.objects.filter(customer=self.customer).count()
        self.run_the_job()
        self.assertEqual(self.state(self.customer), "deleted")
        self.assertEqual(tables_with(self.CUSTOMER_WORDS), set())
        # Of the files, only the runner's own ID photos and the photo nobody was sent are left.
        self.assertEqual(
            sorted(name.split("/")[0] for name in self.bucket.files if str(self.runner.pk) in name),
            ["chat", "kyc", "kyc", "kyc", "kyc"],
        )
        self.assertEqual(len(self.bucket.files), 5)

        # The books and the runner's side of it stay as they were.
        self.assertEqual(
            money, (balance(self.runner), balance(kind=Wallet.Kind.PLATFORM), balance(kind=Wallet.Kind.ESCROW))
        )
        self.assertEqual(
            (lines, theirs), (LedgerEntry.objects.count(), Errand.objects.filter(customer=self.customer).count())
        )
        assert_ledger_consistent(self)
        paid = Withdrawal.objects.filter(wallet__user=self.customer, status="paid", amount_pesewas=1500).get()
        self.assertEqual((paid.payout_reference, paid.network), ("MP-77", "mtn"))
        self.client.force_authenticate(self.runner)
        errand = self.client.get(f"{API}/errands/?status=completed").data["results"][0]
        self.assertEqual((errand["title"], errand["customer"]["display_name"]), ("Pickup", "Deleted account"))
        self.assertEqual((errand["customer"]["is_deleted"], errand["agent"]["is_deleted"]), (True, False))
        self.assertEqual((errand["agent_payout_pesewas"], errand["stops"]), (4250, []))
        self.assertEqual(self.client.get(f"{API}/chat/{errand['id']}/messages/").data["results"], [])
        self.assertEqual(Rating.objects.get().stars, 4)

        # They hear that it is done at the address Tsumi has just forgotten, and can start over with it.
        [email] = self.sent()
        self.assertEqual(email["to_email"], "customer@example.test")
        self.assertIn("Hi Abena,", email["text_content"])
        self.assertNotIn("http", email["text_content"])
        self.assertEqual(self.sign_in(self.customer, restore=True).status_code, 401)
        self.call(None, "auth/register", 201, {
            "email": "customer@example.test", "password": PASSWORD, "first_name": "Abena", "last_name": "Zormelo",
            "phone_number": "0241112223",
        })

    def test_nothing_personal_is_left_of_a_runner(self):
        unrated = self.errand("completed", agent=self.runner)
        self.use_everything()
        self.assertEqual({word for _, word in tables_with(self.RUNNER_WORDS)}, set(self.RUNNER_WORDS))
        person = User.objects.get(pk=self.runner.pk)
        self.assertTrue(person.last_login and person.outstandingtoken_set.exists() and person.badges.exists())
        self.leave(self.runner)
        self.run_the_job()
        self.call(self.customer, f"errands/{unrated.pk}/rate", 409, {"stars": 5, "comment": "Kwadwo was quick"})
        self.assertEqual(tables_with(self.RUNNER_WORDS), set())
        nobody = User.objects.get(pk=self.runner.pk)
        self.assertEqual((nobody.last_login, nobody.has_usable_password()), (None, False))
        self.assertFalse(nobody.outstandingtoken_set.exists() or nobody.badges.exists())
        self.assertEqual([name.split("/")[1] for name in self.bucket.files], [str(self.customer.pk)])
        self.client.force_authenticate(self.customer)
        errand = self.client.get(f"{API}/errands/?status=completed").data["results"][0]
        self.assertEqual((errand["title"], errand["agent"]["display_name"]), ("Pick up insulin", "Deleted account"))
        self.assertEqual((errand["customer"]["is_deleted"], errand["agent"]["is_deleted"]), (False, True))
        self.assertEqual(len(errand["stops"]), 2)
        assert_ledger_consistent(self)

    def test_nothing_happens_before_the_date(self):
        self.leave(self.customer)
        AccountDeletion.objects.update(due_at=timezone.now() + timedelta(minutes=1))
        self.run_the_job()
        # A job that was queued before they kept the account and asked again.
        erase(self.customer.pk)
        self.assertEqual(self.state(self.customer), "leaving")
        self.assertEqual(User.objects.get(pk=self.customer.pk).first_name, "Abena")

    def test_it_waits_until_the_money_is_settled(self):
        """Staff are told, but not every hour, and the account is erased once it is settled."""
        self.assertEqual(self.delete(self.customer, **MOMO).status_code, 200)
        self.time_is_up(self.customer)

        def try_again():
            self.run_the_job()
            told = Notification.objects.filter(kind="staff_deletion", user=self.staff)
            return self.state(self.customer), told.values_list("body", flat=True).first()

        def shown_to_staff():
            self.client.force_authenticate(self.staff)
            return self.client.get(f"{API}/admin/users/{self.customer.pk}/").data["deletion"].get("held_up_by")

        self.assertEqual(shown_to_staff(), "Its last withdrawal still has to be paid.")
        for _ in range(2):
            self.assertEqual(try_again(), ("leaving", "Its last withdrawal still has to be paid."))
        self.assertEqual(Notification.objects.filter(kind="staff_deletion").count(), 1)
        settle_withdrawal(Withdrawal.objects.get().pk, self.staff, approve=False, reason="Wrong number")
        cache.clear()
        self.assertIn("GHS 200.00 in its wallet", try_again()[1])
        self.assertIn("GHS 200.00 in its wallet", shown_to_staff())
        post_external(user_wallet(self.customer.pk).pk, -20_000, LedgerEntry.EntryType.ADJUSTMENT, memo="Paid by hand")

        wrong = Deposit.objects.create(wallet=user_wallet(self.customer.pk), amount_pesewas=100, reference="TSD-9")
        mark_deposit_succeeded("TSD-9", 90, "GHS")
        cache.clear()
        self.assertEqual(try_again()[1], "One of its top-ups still has to be checked.")
        Deposit.objects.filter(pk=wrong.pk).update(failure_reason="abandoned")
        self.assertIsNone(shown_to_staff())
        self.assertEqual(try_again()[0], "deleted")
        self.assertEqual(User.objects.get(pk=self.customer.pk).first_name, "Deleted account")

    def test_money_that_arrives_during_the_job_stops_it(self):
        self.leave(self.customer)
        with patch("apps.User.deletion._delete_files", side_effect=lambda user: self.fund(user, 1)):
            self.run_the_job()
        self.assertEqual(self.state(self.customer), "leaving")

    def test_money_left_behind_goes_to_tsumi_once_and_never_more_than_agreed(self):
        platform = balance(kind=Wallet.Kind.PLATFORM)
        self.assertEqual(self.delete(self.customer, leave_money=True).status_code, 200)
        self.time_is_up(self.customer)
        self.fund(self.customer, 1)
        self.run_the_job()
        self.assertEqual((self.state(self.customer), balance(self.customer)), ("leaving", 20_001))
        post_external(user_wallet(self.customer.pk).pk, -1, LedgerEntry.EntryType.ADJUSTMENT, memo="Paid by hand")
        for _ in range(2):
            self.run_the_job()
        self.assertEqual((self.state(self.customer), balance(self.customer)), ("deleted", 0))
        self.assertEqual(balance(kind=Wallet.Kind.PLATFORM), platform + 20_000)
        assert_ledger_consistent(self)

    def test_storage_that_is_down_stops_it_and_the_next_run_finishes(self):
        self.use_everything()
        self.leave(self.customer)
        self.bucket.down = True
        self.run_the_job()
        self.assertEqual((self.state(self.customer), Message.objects.filter(kind="photo").count()), ("leaving", 6))
        self.assertIn("can't be reached", Notification.objects.get(kind="staff_deletion", user=self.staff).body)
        self.bucket.down = False
        self.run_the_job()
        self.assertEqual((self.state(self.customer), tables_with(self.CUSTOMER_WORDS)), ("deleted", set()))

    def test_a_job_that_stopped_halfway_or_runs_twice(self):
        self.use_everything()
        self.leave(self.customer)
        with patch("apps.User.deletion._empty", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            erase(self.customer.pk)
        self.assertEqual(self.state(self.customer), "leaving")
        for _ in range(2):
            self.run_the_job()
        erase(self.customer.pk)
        self.assertEqual((self.state(self.customer), len(self.sent())), ("deleted", 1))

    def test_one_that_has_to_wait_does_not_hold_up_the_others(self):
        self.assertEqual(self.delete(self.customer, **MOMO).status_code, 200)
        self.assertEqual(self.delete(self.runner).status_code, 200)
        for person in (self.customer, self.runner):
            self.time_is_up(person)
        self.run_the_job()
        self.assertEqual((self.state(self.customer), self.state(self.runner)), ("leaving", "deleted"))

    def test_it_is_done_even_when_the_last_email_fails(self):
        self.leave(self.customer)
        self.emails.side_effect = requests.ConnectionError
        self.run_the_job()
        self.emails.assert_called()
        self.assertEqual(self.state(self.customer), "deleted")

    def test_photos_go_through_the_bucket_and_a_lost_one_is_said_to_be_lost(self):
        self.use_everything()
        self.client.force_authenticate(self.staff)
        url = f"{API}/admin/users/{self.runner.pk}/kyc/selfie/"
        shown = self.client.get(url)
        self.assertEqual((shown["Content-Type"], b"".join(shown.streaming_content)), ("image/jpeg", b"photo"))
        self.bucket.down = True
        self.assertEqual(self.client.get(url).data["error"]["code"], "files_unavailable")
        self.bucket.down = False
        self.bucket.files.clear()
        self.assertEqual(self.client.get(url).status_code, 404)


class WithoutABucketTests(DeletionTestCase):
    """ID photos are then on the disk of the machine that received them."""

    def setUp(self):
        super().setUp()
        disk = tempfile.TemporaryDirectory()
        self.addCleanup(disk.cleanup)
        self.disk = Path(disk.name)
        settings = override_settings(MEDIA_ROOT=self.disk)
        settings.enable()
        self.addCleanup(settings.disable)
        self.delete(self.runner)
        self.time_is_up(self.runner)

    def test_photos_on_this_machine_are_deleted(self):
        folder = self.disk / "kyc" / str(self.runner.pk)
        folder.mkdir(parents=True)
        for name in ("old.jpg", "id.jpg", "selfie.jpg"):
            (folder / name).write_bytes(b"photo")
        AgentProfile.objects.update(id_document=f"kyc/{self.runner.pk}/id.jpg", id_number="GHA-1")
        with patch("apps.User.deletion._empty", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            erase(self.runner.pk)
        self.assertEqual(list(folder.iterdir()), [])
        self.run_the_job()
        self.assertEqual((self.state(self.runner), AgentProfile.objects.get().id_number), ("deleted", ""))

    def test_photos_on_another_machine_stop_it(self):
        AgentProfile.objects.update(id_document=f"kyc/{self.runner.pk}/id.jpg", id_number="GHA-1")
        self.run_the_job()
        self.assertEqual((self.state(self.runner), AgentProfile.objects.get().id_number), ("leaving", "GHA-1"))
        AgentProfile.objects.update(id_document="")
        Message.objects.create(
            errand=self.errand("completed", agent=self.runner), sender=self.customer, recipient=self.runner,
            kind="photo", width=1, height=1,
        )
        self.run_the_job()
        self.assertEqual(self.state(self.runner), "leaving")


class RaceTests(TransactionTestCase):
    """Two things at the same moment. The second waits for the first and then sees what it did."""

    def setUp(self):
        self.customer = make_user("customer@example.test", balance_pesewas=5000)
        self.runner = make_user("runner@example.test", User.UserType.AGENT)

    def at_the_same_time(self, first, second):
        """Runs `second` while the transaction of `first` is still open. Returns what it raised."""
        raised = []

        def run():
            try:
                second()
            except Exception as exc:
                raised.append(exc)
            finally:
                connection.close()

        with transaction.atomic():
            first()
            other = Thread(target=run)
            other.start()
            waiting = 0
            while other.is_alive() and not waiting:
                time.sleep(0.01)
                with connection.cursor() as cursor:
                    cursor.execute(
                        "SELECT count(*) FROM pg_stat_activity"
                        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
                    )
                    waiting = cursor.fetchone()[0]
            self.assertTrue(waiting, "The second one didn't wait for the first.")
        other.join(10)
        return raised

    def post_errand(self):
        data = {"title": "Buy rice", "errand_type": "shopping", "price_pesewas": 5000}
        return errand_services.create_errand(self.customer, data)

    def leave(self, person, **money):
        return lambda: start_deletion(person, asked_by=person, **money)

    def test_an_errand_posted_while_the_account_closes(self):
        for money in ({"leave_money": True}, MOMO):
            [refused] = self.at_the_same_time(self.leave(self.customer, **money), self.post_errand)
            self.assertIn(refused.status_code, (402, 409))
            self.assertFalse(Errand.objects.exists())
            self.assertEqual(User.objects.get(pk=self.customer.pk).state, "leaving")
            assert_ledger_consistent(self)
            AccountDeletion.objects.all().delete()
            User.objects.update(is_active=True)

    def test_an_account_closed_while_an_errand_is_posted(self):
        [refused] = self.at_the_same_time(self.post_errand, self.leave(self.customer, leave_money=True))
        self.assertIsInstance(refused, Conflict)
        self.assertEqual((Errand.objects.get().status, AccountDeletion.objects.count()), ("open", 0))

    def test_an_errand_accepted_while_the_account_closes(self):
        errand, _ = self.post_errand()
        accept = lambda: errand_services.accept(errand.pk, self.runner)  # noqa: E731
        [refused] = self.at_the_same_time(self.leave(self.runner), accept)
        self.assertIsInstance(refused, PermissionDenied)
        self.assertIsNone(Errand.objects.get().agent)

    def test_an_account_closed_while_an_errand_is_accepted(self):
        errand, _ = self.post_errand()
        accept = lambda: errand_services.accept(errand.pk, self.runner)  # noqa: E731
        [refused] = self.at_the_same_time(accept, self.leave(self.runner))
        self.assertIsInstance(refused, Conflict)
        self.assertEqual(Errand.objects.get().agent, self.runner)

    def test_a_rating_written_while_the_runner_is_erased(self):
        done = Errand.objects.create(
            customer=self.customer, agent=self.runner, status="completed", title="Buy rice", errand_type="shopping",
            price_pesewas=1000, commission_bps=1500, commission_pesewas=150, agent_payout_pesewas=850,
        )
        self.leave(self.runner)()
        AccountDeletion.objects.update(due_at=timezone.now())
        rate = lambda: errand_services.rate(done.pk, self.customer, 5, "Kwadwo was quick")  # noqa: E731
        [refused] = self.at_the_same_time(lambda: erase(self.runner.pk), rate)
        self.assertIsInstance(refused, Conflict)
        self.assertFalse(Rating.objects.exists())

    def test_a_double_tap_pays_once(self):
        leave = self.leave(self.customer, **MOMO)
        self.assertEqual(self.at_the_same_time(leave, leave), [])
        self.assertEqual((AccountDeletion.objects.count(), Withdrawal.objects.count()), (1, 1))
        assert_ledger_consistent(self)

    def test_two_jobs_at_once(self):
        self.leave(self.customer, leave_money=True)()
        AccountDeletion.objects.update(due_at=timezone.now())
        job = lambda: erase(self.customer.pk)  # noqa: E731
        self.assertEqual(self.at_the_same_time(job, job), [])
        self.assertEqual(balance(kind=Wallet.Kind.PLATFORM), 5000)
        assert_ledger_consistent(self)
