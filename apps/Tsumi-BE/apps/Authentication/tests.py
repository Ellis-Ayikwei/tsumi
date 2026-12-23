import re
from unittest.mock import patch

from django.core.cache import cache
from rest_framework.test import APITestCase

from apps.errand.tests import API, make_user
from apps.notification.tests import CONFIGURED, POST, reply
from apps.User.models import User

NEW = "a-Fresh-pass-91"


@CONFIGURED
class PasswordResetTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.user = make_user("ama@example.test")
        self.user.set_password("the-Old-pass-17")
        self.user.save()

    def ask(self, email="ama@example.test"):
        with patch(POST, return_value=reply(202)) as post:
            response = self.client.post(f"{API}/auth/password-reset/", {"email": email})
        return response, post

    def link(self):
        _, post = self.ask()
        text = post.call_args.kwargs["json"]["text_content"]
        return re.search(r"(https://\S+)/reset-password#uid=(\S+)&token=(\S+)", text).groups()

    def confirm(self, uid, token, password=NEW):
        return self.client.post(
            f"{API}/auth/password-reset/confirm/", {"uid": uid, "token": token, "new_password": password}
        )

    def sign_in(self, password):
        return self.client.post(f"{API}/auth/login/", {"email": "ama@example.test", "password": password})

    def test_reset_changes_the_password_once_and_ends_other_sessions(self):
        origin, uid, token = self.link()
        session = self.sign_in("the-Old-pass-17").data["refresh"]
        self.assertEqual(origin, "https://customer.example.test")
        self.assertEqual(self.confirm(uid, token).status_code, 204)
        self.assertEqual(self.client.post(f"{API}/auth/refresh_token/", {"refresh": session}).status_code, 401)
        self.assertEqual(self.sign_in("the-Old-pass-17").status_code, 401)
        self.assertEqual(self.sign_in(NEW).status_code, 200)
        again = self.confirm(uid, token, "another-Pass-55")
        self.assertEqual(again.status_code, 400)
        self.assertIn("expired or was already used", again.data["error"]["details"][0]["issue"])

    def test_runner_link_opens_the_runner_app(self):
        User.objects.filter(pk=self.user.pk).update(user_type=User.UserType.AGENT)
        self.assertEqual(self.link()[0], "https://runner.example.test")

    def test_unknown_and_suspended_accounts_look_the_same(self):
        known, sent = self.ask()
        sent.assert_called_once()
        cache.clear()
        User.objects.filter(pk=self.user.pk).update(is_active=False)
        for email in ("nobody@example.test", "ama@example.test"):
            response, sent = self.ask(email)
            self.assertEqual((response.status_code, response.data), (known.status_code, known.data))
            sent.assert_not_called()

    def test_one_email_a_minute_per_account(self):
        self.ask()
        response, sent = self.ask()
        self.assertEqual(response.status_code, 204)
        sent.assert_not_called()

    def test_bad_links_and_weak_passwords_change_nothing(self):
        _, uid, token = self.link()
        for bad in ((uid, "x-y"), ("!!", token), ("AAAA", token), (uid[:-2], token)):
            self.assertEqual(self.confirm(*bad).status_code, 400)
        self.assertEqual(self.confirm(uid, token, "12345678").status_code, 400)
        self.assertEqual(self.confirm(uid, token).status_code, 204)

    def test_link_expires(self):
        _, uid, token = self.link()
        with self.settings(PASSWORD_RESET_TIMEOUT=-1):
            self.assertEqual(self.confirm(uid, token).status_code, 400)
