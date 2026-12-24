import uuid
from unittest.mock import Mock, patch

import requests
from celery.exceptions import Retry
from django.db import transaction
from django.test import TestCase, override_settings
from rest_framework.test import APITestCase

from apps.errand.models import Errand
from apps.errand.tests import API, make_user
from apps.User.access import set_access
from apps.User.models import User

from .models import Notification
from .services import notify, notify_staff
from .tasks import announce, email_address_changed, email_notification

POST = "apps.notification.scrubimail.requests.post"
CONFIGURED = override_settings(
    SCRUBIMAIL_API_KEY="test-key",
    SCRUBIMAIL_DOMAIN_ID="domain-1",
    EMAIL_FROM_ADDRESS="hello@example.test",
    FRONTEND_URL="https://customer.example.test",
    AGENT_FRONTEND_URL="https://runner.example.test",
)


def reply(status, text=""):
    return Mock(status_code=status, ok=status < 400, text=text)


@CONFIGURED
class NotificationEmailTests(TestCase):
    def setUp(self):
        self.customer = make_user("customer@example.test")
        self.runner = make_user("runner@example.test", User.UserType.AGENT)

    def errand(self, title="Buy rice"):
        return Errand.objects.create(
            customer=self.customer, agent=self.runner, title=title, errand_type="shopping", price_pesewas=1000,
            commission_bps=1500, commission_pesewas=150, agent_payout_pesewas=850, status="accepted",
        )

    @patch(POST, return_value=reply(202))
    def test_sends_once_committed_to_the_right_app(self, post):
        errand = self.errand()
        with self.captureOnCommitCallbacks(execute=True):
            to_customer = notify(self.customer.id, "errand_accepted", "A runner accepted", errand.title, errand)
            to_runner = notify(self.runner.id, "errand_paid", "Payment released", "", errand)
            post.assert_not_called()
        first, second = post.call_args_list
        self.assertEqual(first.kwargs["json"]["to_email"], "customer@example.test")
        self.assertEqual(first.kwargs["json"]["from_email"], "hello@example.test")
        self.assertEqual(first.kwargs["headers"]["Idempotency-Key"], f"notification-{to_customer.id}")
        self.assertIsNotNone(first.kwargs["timeout"])
        self.assertIn(f"https://customer.example.test/errands/{errand.id}", first.kwargs["json"]["html_content"])
        self.assertIn("Hi Test,", first.kwargs["json"]["text_content"])
        self.assertEqual(second.kwargs["headers"]["Idempotency-Key"], f"notification-{to_runner.id}")
        self.assertIn(f"https://runner.example.test/jobs/{errand.id}", second.kwargs["json"]["text_content"])

    @patch(POST)
    def test_rolled_back_action_sends_nothing(self, post):
        with self.captureOnCommitCallbacks(execute=True):
            try:
                with transaction.atomic():
                    notify(self.customer.id, "deposit_succeeded", "Wallet topped up")
                    raise RuntimeError
            except RuntimeError:
                pass
        post.assert_not_called()
        self.assertFalse(Notification.objects.exists())

    @patch(POST)
    def test_progress_updates_stay_in_the_app(self, post):
        with self.captureOnCommitCallbacks(execute=True):
            notify(self.customer.id, "errand_started", "Your errand is in progress")
        post.assert_not_called()
        self.assertEqual(Notification.objects.count(), 1)

    @patch(POST, return_value=reply(202))
    def test_user_text_is_escaped_and_never_read_as_a_template(self, post):
        errand = self.errand("<b>Fish</b> {{unsubscribe_url}}")
        with self.captureOnCommitCallbacks(execute=True):
            notify(self.customer.id, "errand_cancelled", "Cancelled", errand.title, errand)
        sent = post.call_args.kwargs["json"]
        self.assertIn("&lt;b&gt;Fish&lt;/b&gt;", sent["html_content"])
        self.assertIn("<b>Fish</b>", sent["text_content"])
        self.assertNotIn("{{", sent["html_content"] + sent["text_content"])

    @patch("apps.notification.services.email_notification.delay", side_effect=ConnectionError)
    def test_queue_outage_does_not_fail_the_action(self, _):
        with self.captureOnCommitCallbacks(execute=True):
            notify(self.customer.id, "deposit_succeeded", "Wallet topped up")
        self.assertEqual(Notification.objects.count(), 1)

    def test_retries_outages_but_not_refusals(self):
        row = Notification.objects.create(user=self.customer, kind="deposit_succeeded", title="Wallet topped up")
        outages = [requests.ConnectionError(), requests.Timeout(), reply(429), reply(409), reply(503)]
        for outcome in outages:
            with patch(POST, side_effect=[outcome]), patch.object(email_notification, "retry", side_effect=Retry) as retry:
                with self.assertRaises(Retry):
                    email_notification.run(str(row.id))
                retry.assert_called_once()
        for refusal in (reply(400), reply(402), reply(422, '{"code": "idempotency_key_reused"}')):
            with patch(POST, return_value=refusal) as post:
                email_notification.run(str(row.id))
                post.assert_called_once()

    @patch(POST, return_value=reply(202))
    def test_a_changed_address_is_told_to_the_old_one(self, post):
        email_address_changed(str(self.customer.pk), "old@example.test", "change-1")
        self.assertIn("old@example.test", str(post.call_args))
        self.assertNotIn(self.customer.email, str(post.call_args))

    @patch(POST)
    def test_nothing_is_sent_to_suspended_users_or_without_a_key(self, post):
        row = Notification.objects.create(user=self.customer, kind="deposit_succeeded", title="Wallet topped up")
        with override_settings(SCRUBIMAIL_API_KEY=""):
            email_notification.run(str(row.id))
        User.objects.filter(pk=self.customer.pk).update(is_active=False)
        email_notification.run(str(row.id))
        post.assert_not_called()


class StaffAndEveryoneTests(APITestCase):
    def setUp(self):
        self.owner = make_user("owner@example.test", User.UserType.ADMIN, is_staff=True, is_superuser=True)
        self.customers = [make_user(f"customer{i}@example.test") for i in range(3)]
        self.runner = make_user("runner@example.test", User.UserType.AGENT)

    def told(self, kind):
        return set(Notification.objects.filter(kind=kind).values_list("user", flat=True))

    def test_only_staff_who_can_act_on_it_are_told(self):
        can_act = make_user("disputes@example.test", is_staff=True)
        set_access(can_act, {"disputes": "manage", "money": "manage"})
        set_access(make_user("looks@example.test", is_staff=True), {"disputes": "see"})
        set_access(make_user("other@example.test", is_staff=True), {"money": "manage"})
        set_access(make_user("gone@example.test", is_staff=True, is_active=False), {"disputes": "manage"})
        notify_staff("disputes", "staff_dispute", "New dispute")
        self.assertEqual(self.told("staff_dispute"), {self.owner.pk, can_act.pk})
        self.assertEqual(Notification.objects.count(), 2)

    def test_an_announcement_reaches_each_person_once(self):
        gone = self.customers.pop()
        gone.is_active = False
        gone.save()
        self.client.force_authenticate(self.owner)
        body = {"id": str(uuid.uuid4()), "audience": "customer", "title": "Closed on Friday", "body": "See you Saturday"}
        with patch("apps.admin.settings_views.announce.delay", side_effect=announce) as delay:
            for _ in range(2):
                response = self.client.post(f"{API}/admin/announcements/", body, format="json")
                self.assertEqual((response.status_code, response.data), (202, {"people": 2}))
        self.assertEqual(delay.call_count, 2)
        self.assertEqual(self.told("announcement"), {user.pk for user in self.customers})
        self.assertEqual(Notification.objects.count(), 2)

    def test_an_announcement_stopped_halfway_is_finished_without_repeats(self):
        announcement = str(uuid.uuid4())
        with patch("apps.notification.tasks.batched", side_effect=lambda people, n: [list(people)[:1]]):
            announce(announcement, "customer", "Hello", "")
        self.assertEqual(Notification.objects.count(), 1)
        announce(announcement, "customer", "Hello", "")
        self.assertEqual(Notification.objects.count(), 3)

    def test_a_message_to_one_person(self):
        self.client.force_authenticate(self.owner)
        url = f"{API}/admin/users/{self.runner.pk}/message/"
        self.assertEqual(self.client.post(url, {"title": "Your ID", "body": ""}, format="json").status_code, 400)
        body = {"title": "Your ID", "body": "Please send a clearer photo"}
        self.assertEqual(self.client.post(url, body, format="json").status_code, 204)
        self.assertEqual(self.told("support_message"), {self.runner.pk})
        self.runner.is_active = False
        self.runner.save()
        self.assertEqual(self.client.post(url, body, format="json").status_code, 404)
