import hashlib
import hmac
import json
from datetime import timedelta
from unittest import mock

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.errand.tests import API, assert_ledger_consistent, balance, make_user
from apps.notification.models import Notification
from apps.wallet.models import Deposit, LedgerEntry, Wallet, Withdrawal
from apps.wallet.services import user_wallet
from backend.api_exceptions import PaymentProviderError


def signed(body, secret="sk_test_dummy"):
    raw = json.dumps(body).encode()
    return raw, hmac.new(secret.encode(), raw, hashlib.sha512).hexdigest()


class DepositTests(APITestCase):
    def setUp(self):
        self.user = make_user("payer@example.test")
        self.deposit = Deposit.objects.create(
            wallet=user_wallet(self.user.id), amount_pesewas=5000, reference="TSD-TEST1"
        )

    def post_webhook(self, body, signature=None):
        raw, good_signature = signed(body)
        return self.client.generic(
            "POST", f"{API}/wallet/paystack/webhook/", raw,
            content_type="application/json",
            HTTP_X_PAYSTACK_SIGNATURE=signature if signature is not None else good_signature,
        )

    def charge(self, amount=5000, currency="GHS", reference="TSD-TEST1"):
        return {"event": "charge.success", "data": {"reference": reference, "amount": amount, "currency": currency}}

    def test_bad_signature_rejected(self):
        self.assertEqual(self.post_webhook(self.charge(), signature="bad").status_code, 401)
        self.assertEqual(balance(self.user), 0)

    def test_success_credits_once_even_when_replayed(self):
        self.assertEqual(self.post_webhook(self.charge()).status_code, 200)
        self.assertEqual(self.post_webhook(self.charge()).status_code, 200)
        self.assertEqual(balance(self.user), 5000)
        self.deposit.refresh_from_db()
        self.assertEqual(self.deposit.status, Deposit.Status.SUCCEEDED)
        assert_ledger_consistent(self)

    def test_amount_mismatch_not_credited(self):
        self.post_webhook(self.charge(amount=500000))
        self.assertEqual(balance(self.user), 0)
        self.deposit.refresh_from_db()
        self.assertEqual(self.deposit.status, Deposit.Status.FAILED)

    def test_unknown_reference_ignored(self):
        self.assertEqual(self.post_webhook(self.charge(reference="nope")).status_code, 200)

    def test_start_deposit_provider_down_marks_failed(self):
        self.client.force_authenticate(self.user)
        with mock.patch(
            "apps.wallet.services.paystack.initialize_transaction", side_effect=PaymentProviderError()
        ):
            response = self.client.post(f"{API}/wallet/deposits/", {"amount_pesewas": 2000}, format="json")
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.data["error"]["code"], "payment_provider_error")
        self.assertEqual(Deposit.objects.filter(status=Deposit.Status.FAILED).count(), 1)
        self.assertEqual(balance(self.user), 0)


class TopUpProblemTests(APITestCase):
    """Staff asking Paystack about a top-up that did not arrive."""

    def setUp(self):
        self.user = make_user("payer@example.test")
        self.admin = make_user("ops@example.test", is_staff=True, is_superuser=True)
        self.deposit = self.make_deposit(self.user)
        self.client.force_authenticate(self.admin)

    def make_deposit(self, user, amount=5000, hours_old=3, **extra):
        deposit = Deposit.objects.create(
            wallet=user_wallet(user.id), amount_pesewas=amount, reference=f"TSD-{Deposit.objects.count()}", **extra
        )
        Deposit.objects.filter(pk=deposit.pk).update(created_at=timezone.now() - timedelta(hours=hours_old))
        return deposit

    def check(self, answer, deposit=None, **body):
        """`answer` is what Paystack says, or the error it fails with."""
        with mock.patch("apps.wallet.services.paystack.verify_transaction") as verify:
            if isinstance(answer, dict):
                verify.return_value = answer
            else:
                verify.side_effect = answer
            url = f"{API}/admin/deposits/{(deposit or self.deposit).pk}/check/"
            return self.client.post(url, body, format="json")

    def attention(self):
        return self.client.get(f"{API}/admin/deposits/?attention=1").data["count"]

    def test_paid_is_credited_once(self):
        self.assertEqual(self.attention(), 1)
        for _ in range(2):
            response = self.check({"status": "success", "amount": 5000, "currency": "GHS"})
            self.assertEqual((response.status_code, response.data["deposit"]["status"]), (200, "succeeded"))
        self.assertEqual((balance(self.user), self.attention()), (5000, 0))
        self.assertEqual(LedgerEntry.objects.get().created_by, self.admin)
        assert_ledger_consistent(self)

    def test_paystack_down_changes_nothing(self):
        response = self.check(PaymentProviderError())
        self.assertEqual(response.status_code, 502)
        self.deposit.refresh_from_db()
        self.assertEqual((self.deposit.status, balance(self.user)), (Deposit.Status.PENDING, 0))

    def test_a_different_amount_needs_someone_to_agree_to_it(self):
        paid = {"status": "success", "amount": 3000, "currency": "GHS"}
        for _ in range(2):
            response = self.check(paid)
            self.assertEqual(response.data["deposit"]["failure_reason"], "amount_or_currency_mismatch")
            self.assertEqual(response.data["paystack"], paid)
        self.assertEqual(Notification.objects.filter(user=self.admin, kind="staff_topup").count(), 1)
        self.assertEqual((balance(self.user), self.attention()), (0, 1))
        # Neither the amount asked for nor a made-up one, only what Paystack confirms.
        for amount in (5000, 9999):
            self.check(paid, agreed_pesewas=amount)
            self.assertEqual(balance(self.user), 0)
        response = self.check(paid, agreed_pesewas=3000)
        self.assertEqual((response.data["deposit"]["status"], response.data["deposit"]["amount_pesewas"]), ("succeeded", 3000))
        self.check(paid, agreed_pesewas=3000)
        self.assertEqual((balance(self.user), self.attention()), (3000, 0))
        self.assertIn("asked for GHS 50.00", LedgerEntry.objects.get().memo)
        assert_ledger_consistent(self)

    def test_another_currency_is_never_credited(self):
        self.check({"status": "success", "amount": 5000, "currency": "NGN"}, agreed_pesewas=5000)
        self.assertEqual(balance(self.user), 0)

    def test_not_paid(self):
        for status in ("failed", "abandoned", "reversed"):
            deposit = self.make_deposit(self.user)
            self.assertEqual(self.check({"status": status}, deposit).data["deposit"]["status"], "failed")
        self.assertEqual(self.check({"status": "ongoing"}).data["deposit"]["status"], "pending")
        still_open = self.make_deposit(self.user, hours_old=0)
        self.assertEqual(self.check({"status": "abandoned"}, still_open).data["deposit"]["status"], "pending")

    def test_nobody_agrees_to_their_own_top_up(self):
        own = self.make_deposit(self.admin)
        paid = {"status": "success", "amount": 3000, "currency": "GHS"}
        self.assertEqual(self.check(paid, own, agreed_pesewas=3000).status_code, 403)
        self.assertEqual(balance(self.admin), 0)


class BooksTests(APITestCase):
    def check(self):
        self.client.force_authenticate(self.admin)
        return self.client.get(f"{API}/admin/ledger/check/").data

    def test_money_that_does_not_add_up_is_found(self):
        self.admin = make_user("ops@example.test", is_staff=True, is_superuser=True)
        nothing = {"balance_pesewas": 0, "owed": 0}
        self.assertEqual(self.check(), {"wallets_off": 0, "escrow": nothing, "payouts": nothing})
        runner = make_user("runner@example.test", balance_pesewas=8000)
        for path, body in (
            ("errands/", {"title": "Buy rice", "errand_type": "shopping", "dropoff_address": "Osu", "price_pesewas": 2000}),
            ("wallet/withdrawals/", {"amount_pesewas": 5000, "network": "mtn", "momo_number": "0241234567"}),
        ):
            self.client.force_authenticate(runner)
            self.assertEqual(self.client.post(f"{API}/{path}", body, format="json").status_code, 201)
        books = {
            "wallets_off": 0,
            "escrow": {"balance_pesewas": 2000, "owed": 2000},
            "payouts": {"balance_pesewas": 5000, "owed": 5000},
        }
        self.assertEqual(self.check(), books)
        Wallet.objects.filter(kind=Wallet.Kind.ESCROW).update(balance_pesewas=1999)
        books["wallets_off"], books["escrow"]["balance_pesewas"] = 1, 1999
        self.assertEqual(self.check(), books)


class WithdrawalTests(APITestCase):
    def setUp(self):
        self.agent = make_user("earner@example.test", balance_pesewas=8000)
        self.admin = make_user("ops@example.test", is_staff=True, is_superuser=True)

    def request_withdrawal(self, amount):
        self.client.force_authenticate(self.agent)
        return self.client.post(
            f"{API}/wallet/withdrawals/",
            {"amount_pesewas": amount, "network": "mtn", "momo_number": "024 123 4567"},
            format="json",
        )

    def test_request_moves_money_to_clearing(self):
        response = self.request_withdrawal(5000)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["momo_number"], "+233241234567")
        self.assertEqual(balance(self.agent), 3000)
        self.assertEqual(balance(kind=Wallet.Kind.PAYOUT_CLEARING), 5000)

    def test_more_than_balance_is_402(self):
        response = self.request_withdrawal(9000)
        self.assertEqual(response.status_code, 402)
        self.assertEqual(Withdrawal.objects.count(), 0)
        self.assertEqual(balance(self.agent), 8000)

    def test_reject_returns_money_and_cannot_settle_twice(self):
        withdrawal_id = self.request_withdrawal(5000).data["id"]
        self.client.force_authenticate(self.admin)
        url = f"{API}/admin/withdrawals/{withdrawal_id}"
        self.assertEqual(self.client.post(f"{url}/reject/", {}, format="json").status_code, 400)
        self.assertEqual(
            self.client.post(f"{url}/reject/", {"reason": "Name mismatch"}, format="json").status_code, 200
        )
        self.assertEqual(balance(self.agent), 8000)
        self.assertEqual(
            self.client.post(f"{url}/approve/", {"payout_reference": "MP123"}, format="json").status_code, 409
        )
        assert_ledger_consistent(self)

    def test_approve_pays_out_of_clearing(self):
        withdrawal_id = self.request_withdrawal(5000).data["id"]
        self.client.force_authenticate(self.admin)
        response = self.client.post(
            f"{API}/admin/withdrawals/{withdrawal_id}/approve/", {"payout_reference": "MP123"}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(balance(kind=Wallet.Kind.PAYOUT_CLEARING), 0)
        self.assertEqual(balance(self.agent), 3000)
        assert_ledger_consistent(self)

    def test_staff_are_told_and_nobody_settles_their_own(self):
        self.request_withdrawal(5000)
        self.assertEqual(Notification.objects.get(kind="staff_withdrawal").user, self.admin)
        self.agent.is_staff = self.agent.is_superuser = True
        self.agent.save()
        url = f"{API}/admin/withdrawals/{Withdrawal.objects.get().pk}"
        for path, body in (("approve", {"payout_reference": "MP1"}), ("reject", {"reason": "x"})):
            self.assertEqual(self.client.post(f"{url}/{path}/", body, format="json").status_code, 403)
        self.assertEqual(Withdrawal.objects.get().status, Withdrawal.Status.PENDING)

    def test_nobody_changes_their_own_balance(self):
        self.client.force_authenticate(self.admin)
        body = {"amount_pesewas": 100, "memo": "x"}
        own, other = [f"{API}/admin/users/{user.pk}/wallet/adjust/" for user in (self.admin, self.agent)]
        self.assertEqual(self.client.post(own, body, format="json").status_code, 403)
        self.assertEqual(self.client.post(other, body, format="json").status_code, 201)
        self.assertEqual((balance(self.admin), balance(self.agent)), (0, 8100))
