"""Looking after people and looking across the marketplace: details, reviews, search, the staff
record, downloads and reports."""

import csv
import io
import uuid
from datetime import UTC, date, datetime, timedelta
from unittest import mock

from django.core.cache import cache
from django.db.models import Q
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.errand.models import Errand, Rating
from apps.errand.tests import API, make_user
from apps.notification.models import Notification
from apps.stats.services import platform_totals
from apps.trust.models import TrustBadge, UserBadge
from apps.trust.services import agent_stats
from apps.User.deletion import erase, start_deletion
from apps.User.models import AccountDeletion, AgentProfile, User
from apps.wallet.models import Deposit, Withdrawal
from apps.wallet.services import user_wallet

from .lists import hundredths, matching_people
from .models import StaffAction
from .oversight_views import _steps
from .tests import make_errand, make_staff


def make_withdrawal(user, pesewas=1000, **extra):
    fields = {"network": "mtn", "momo_number": "+233241234567", **extra}
    return Withdrawal.objects.create(wallet=user_wallet(user.pk), amount_pesewas=pesewas, **fields)


class CorrectingPeopleTests(APITestCase):
    def setUp(self):
        self.staff = make_staff("support@example.test", users="manage", money="see")
        self.customer = make_user("customer@example.test", phone_number="+233241000001")
        self.runner = make_user("runner@example.test", User.UserType.AGENT, phone_number="+233241000002")
        self.client.force_authenticate(self.staff)

    def edit(self, user, **changes):
        return self.client.patch(f"{API}/admin/users/{user.pk}/", changes, format="json")

    def test_name_and_phone(self):
        response = self.edit(self.customer, first_name="Kofi", phone_number="024 100 0003")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data["first_name"], response.data["phone_number"]), ("Kofi", "+233241000003"))
        self.assertEqual(
            StaffAction.objects.get().text, "First name: Test to Kofi\nPhone number: +233241000001 to +233241000003"
        )
        self.assertEqual(Notification.objects.get(user=self.customer).body, "Changed: first name, phone number.")
        self.assertEqual(self.edit(self.customer, first_name="Kofi").status_code, 200)
        self.assertEqual(StaffAction.objects.count(), 1)

    def test_a_new_email_is_the_new_sign_in_and_the_old_address_hears_of_it(self):
        with (
            mock.patch("apps.admin.views.email_address_changed.delay") as told,
            self.captureOnCommitCallbacks(execute=True),
        ):
            self.assertEqual(self.edit(self.customer, email="New@Example.test").status_code, 200)
        action = StaffAction.objects.get()
        told.assert_called_once_with(str(self.customer.pk), "customer@example.test", str(action.pk))
        self.assertEqual(action.text, "Email: customer@example.test to new@example.test")
        self.client.force_authenticate(None)
        for email, status in (("new@example.test", 200), ("customer@example.test", 401)):
            body = {"email": email, "password": "Str0ng-pass!"}
            self.assertEqual(self.client.post(f"{API}/auth/login/", body, format="json").status_code, status)

    def test_what_someone_else_has_is_refused(self):
        for changes, field in (
            ({"email": "RUNNER@example.test"}, "email"),
            ({"phone_number": "0241000002"}, "phone_number"),
            ({"phone_number": "12"}, "phone_number"),
            ({"first_name": " "}, "first_name"),
            ({"vehicle_type": "car"}, "vehicle_type"),
        ):
            response = self.edit(self.customer, **changes)
            self.assertEqual(response.status_code, 400, changes)
            self.assertEqual(response.data["error"]["details"][0]["field"], field)
        self.assertEqual(self.edit(self.runner, vehicle_type="car").data["agent_profile"]["vehicle_type"], "car")
        # Both checks passed before either had saved.
        with mock.patch("apps.admin.serializers.UserEditSerializer.validate_email", lambda self, value: value):
            self.assertEqual(self.edit(self.customer, email="runner@example.test").status_code, 409)

    def test_only_an_owner_changes_a_staff_member(self):
        other = make_staff("money@example.test", money="manage")
        self.assertEqual(self.edit(other, email="mine@example.test").status_code, 403)
        self.client.force_authenticate(make_user("owner@example.test", is_staff=True, is_superuser=True))
        self.assertEqual(self.edit(other, last_name="Boateng").status_code, 200)

    def test_whoever_pays_a_withdrawal_sees_that_staff_changed_the_details(self):
        for person in (self.customer, self.runner):
            make_withdrawal(person)
        self.edit(self.customer, first_name="Kofi")

        def changed():
            rows = self.client.get(f"{API}/admin/withdrawals/").data["results"]
            return {row["user"]["first_name"]: row["details_changed_at"] is not None for row in rows}

        self.assertEqual(changed(), {"Kofi": True, "Test": False})
        StaffAction.objects.update(created_at=timezone.now() - timedelta(days=8))
        self.assertEqual(changed(), {"Kofi": False, "Test": False})

    def test_a_password_link_goes_to_them_only(self):
        url = f"{API}/admin/users/{self.customer.pk}/password-link/"
        cache.clear()
        response = self.client.post(url)
        self.assertEqual((response.status_code, response.data["error"]["code"]), (503, "email_not_configured"))
        with (
            override_settings(SCRUBIMAIL_API_KEY="x"),
            mock.patch("apps.notification.services.email_password_reset.delay") as sent,
        ):
            first = self.client.post(url)
            self.assertEqual((first.status_code, first.data), (204, None))
            self.assertEqual(self.client.post(url).status_code, 409)
            self.assertEqual(sent.call_count, 1)
            self.assertEqual(StaffAction.objects.filter(action="password_link_sent").count(), 1)
            User.objects.filter(pk=self.runner.pk).update(is_active=False)
            self.assertEqual(self.client.post(f"{API}/admin/users/{self.runner.pk}/password-link/").status_code, 409)
            self.assertEqual(self.client.post(f"{API}/admin/users/{self.staff.pk}/password-link/").status_code, 404)

    def test_verification_is_taken_back(self):
        badge = TrustBadge.objects.create(code="verified-id", name="Verified ID", description="x", requires_kyc=True)
        UserBadge.objects.create(user=self.runner, badge=badge)
        AgentProfile.objects.filter(user=self.runner).update(is_available=True)
        errand = make_errand(self.customer)
        self.client.force_authenticate(make_staff("ids@example.test", runners="manage"))
        url = f"{API}/admin/users/{self.runner.pk}/kyc/"
        self.assertEqual(self.client.post(url, {"decision": "revoke"}, format="json").status_code, 400)
        body = {"decision": "revoke", "reason": "The card has expired"}
        self.assertEqual(self.client.post(url, body, format="json").status_code, 200)
        self.assertEqual(self.client.post(url, body, format="json").status_code, 400)
        profile = AgentProfile.objects.get(user=self.runner)
        self.assertEqual((profile.kyc_status, profile.is_available), ("rejected", False))
        self.assertFalse(UserBadge.objects.exists())
        self.assertEqual(Notification.objects.get(user=self.runner).body, "The card has expired")
        self.client.force_authenticate(self.runner)
        # To someone who isn't verified, open errands don't exist.
        self.assertEqual(self.client.post(f"{API}/errands/{errand.pk}/accept/").status_code, 404)

    def test_what_they_did_as_a_customer(self):
        make_errand(self.customer, "completed", self.runner)
        make_errand(self.customer, "cancelled")
        data = self.client.get(f"{API}/admin/users/{self.customer.pk}/").data
        self.assertEqual(data["as_customer"], {"posted": 2, "completed": 1, "spent_pesewas": 1000})


class DeletingAccountsTests(APITestCase):
    def setUp(self):
        self.staff = make_staff("support@example.test", users="manage", balances="manage", runners="see")
        self.customer = make_user("customer@example.test", phone_number="+233241000001")
        self.client.force_authenticate(self.staff)

    def post(self, step, user=None, **body):
        return self.client.post(f"{API}/admin/users/{(user or self.customer).pk}/{step}/", body, format="json")

    def erase(self, user):
        start_deletion(user, asked_by=user)
        AccountDeletion.objects.filter(user=user).update(due_at=timezone.now())
        erase(user.pk)

    def recorded(self):
        return list(StaffAction.objects.order_by("created_at").values_list("action", "text"))

    def test_staff_do_it_for_someone_and_take_it_back(self):
        first, again = self.post("delete"), self.post("delete")
        self.assertEqual((first.status_code, first.data["state"]), (200, "leaving"))
        self.assertTrue(first.data["deletion"]["by_staff"])
        self.assertEqual(first.data["deletion"], again.data["deletion"])
        told = Notification.objects.get(user=self.customer)
        self.assertIn("write to support@tsumi.app before", told.body)
        kept = self.post("reactivate")
        self.assertEqual((kept.data["state"], kept.data["deletion"]), ("active", None))
        self.assertFalse(Notification.objects.filter(user=self.customer).exists())
        self.assertEqual(
            self.recorded(), [("deletion_started", ""), ("user_reactivated", "It isn't being deleted anymore")]
        )

    def test_suspending_stops_it_so_they_cannot_undo_that_by_signing_in(self):
        start_deletion(self.customer, asked_by=self.customer)
        suspended = self.post("suspend")
        self.assertEqual((suspended.data["state"], suspended.data["deletion"]), ("suspended", None))
        self.assertEqual(self.recorded(), [("user_suspended", "It isn't being deleted anymore")])
        self.client.force_authenticate(None)
        body = {"email": self.customer.email, "password": "Str0ng-pass!", "restore": True}
        self.assertEqual(self.client.post(f"{API}/auth/login/", body, format="json").status_code, 401)

    def test_what_has_to_be_settled_first(self):
        rich = make_user("rich@example.test", balance_pesewas=1234)
        busy = make_user("busy@example.test")
        make_errand(busy)
        for person, status, says in (
            (rich, 409, "GHS 12.34"), (busy, 409, "still running"), (self.staff, 403, "staff account")
        ):
            refused = self.post("delete", person)
            self.assertEqual(refused.status_code, status)
            self.assertIn(says, refused.data["error"]["message"])
            self.assertTrue(User.objects.get(pk=person.pk).is_active)
        self.assertEqual(self.recorded(), [])

    def test_each_state_has_its_list(self):
        suspended, later, sooner, gone = (make_user(f"{n}@example.test") for n in ("sus", "later", "sooner", "gone"))
        self.post("suspend", suspended)
        self.erase(gone)
        for person, days in ((later, 9), (sooner, 2)):
            start_deletion(person, asked_by=person)
            AccountDeletion.objects.filter(user=person).update(due_at=timezone.now() + timedelta(days=days))

        def listed(**query):
            rows = self.client.get(f"{API}/admin/users/", {"user_type": "customer", **query}).data["results"]
            return [row["id"] for row in rows]

        for state, people in (
            ("active", [self.customer]), ("suspended", [suspended]), ("leaving", [sooner, later]), ("deleted", [gone])
        ):
            self.assertEqual(listed(state=state), [str(person.pk) for person in people], state)
        self.assertEqual(len(listed()), 4)
        self.assertNotIn(str(gone.pk), listed())
        people = self.client.get(f"{API}/admin/stats/").data["people"]
        self.assertEqual((people["customers"], people["suspended"], people["leaving"]), (4, 1, 2))
        self.assertEqual(self.client.get(f"{API}/admin/search/?q=deleted").data["people"], [])
        self.assertEqual(len(self.client.get(f"{API}/admin/search/?q=example").data["people"]), 5)
        response = self.client.get(f"{API}/admin/users/?download=1&state=leaving")
        text = b"".join(response.streaming_content).decode("utf-8-sig")
        self.assertEqual({row["Account"] for row in csv.DictReader(io.StringIO(text))}, {"Being deleted"})

    def test_nothing_changes_on_a_deleted_account(self):
        self.erase(self.customer)
        TrustBadge.objects.create(code="kind", name="Kind", description="x")
        shown = self.client.get(f"{API}/admin/users/{self.customer.pk}/").data
        self.assertEqual((shown["state"], shown["email"]), ("deleted", f"{self.customer.pk}@deleted.invalid"))
        self.assertIsNotNone(shown["deletion"]["done_at"])
        change = self.client.patch(f"{API}/admin/users/{self.customer.pk}/", {"first_name": "Ama"}, format="json")
        tries = [change] + [
            self.post(step, **body)
            for step, body in (
                ("suspend", {}), ("reactivate", {}), ("delete", {}), ("password-link", {}), ("badges/kind", {}),
                ("notes", {"text": "Ama called"}), ("wallet/adjust", {"amount_pesewas": 100, "memo": "Sorry"}),
            )
        ]
        for refused in tries:
            self.assertEqual(refused.status_code, 409, refused.data)
            self.assertIn("was deleted", refused.data["error"]["message"])
        self.assertEqual(self.post("message", title="Hello", body="Ama").status_code, 404)
        self.assertEqual((self.recorded(), User.objects.get(pk=self.customer.pk).state), ([], "deleted"))

    def test_nobody_has_to_check_the_id_of_someone_who_is_leaving(self):
        runners = [make_user(f"{n}@example.test", User.UserType.AGENT, kyc="pending") for n in ("stays", "leaves")]
        start_deletion(runners[1], asked_by=runners[1])
        rows = self.client.get(f"{API}/admin/users/?kyc_status=pending").data["results"]
        self.assertEqual([row["id"] for row in rows], [str(runners[0].pk)])
        self.assertEqual(self.client.get(f"{API}/admin/me/").data["waiting"]["runners"], 1)


class ReviewTests(APITestCase):
    def setUp(self):
        self.customer = make_user("ama@example.test")
        self.runner = make_user("kojo@example.test", User.UserType.AGENT)
        self.reviews = [
            Rating.objects.create(
                errand=make_errand(self.customer, "completed", self.runner), rater=self.customer, ratee=self.runner,
                stars=stars, comment=comment,
            )
            for stars, comment in ((5, "Fast"), (1, "Something abusive"))
        ]
        self.staff = make_staff("support@example.test", users="manage")
        self.client.force_authenticate(self.staff)

    def act(self, review, step, **body):
        return self.client.post(f"{API}/admin/reviews/{review.pk}/{step}/", body, format="json")

    def listed(self, query=""):
        return [r["comment"] for r in self.client.get(f"{API}/admin/reviews/?{query}").data["results"]]

    def test_a_removed_review_stops_counting_and_can_come_back(self):
        bad = self.reviews[1]
        self.assertEqual(self.act(bad, "remove").status_code, 400)
        self.assertEqual(self.act(bad, "remove", reason="Insults").status_code, 200)
        self.assertEqual(self.act(bad, "remove", reason="Insults").status_code, 200)
        self.assertEqual(agent_stats(self.runner.pk)["avg_rating_centi"], 500)
        self.assertEqual(platform_totals()["ratings_count"], 1)
        row = self.client.get(f"{API}/admin/users/?q=kojo").data["results"][0]
        self.assertEqual(row["avg_rating_centi"], 500)
        self.assertEqual((self.listed(), self.listed("removed=1")), (["Fast"], ["Something abusive"]))
        # The errand still counts as reviewed, so they can't write it again.
        self.client.force_authenticate(self.customer)
        again = self.client.post(f"{API}/errands/{bad.errand_id}/rate/", {"stars": 1}, format="json")
        self.assertEqual(again.status_code, 409)
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.act(bad, "restore").status_code, 200)
        self.assertEqual(agent_stats(self.runner.pk)["avg_rating_centi"], 300)
        lines = StaffAction.objects.order_by("created_at").values_list("action", "text")
        self.assertEqual(list(lines), [("review_removed", "Insults"), ("review_restored", "")])

    def test_finding_reviews(self):
        self.assertEqual(self.listed("stars=1,2"), ["Something abusive"])
        self.assertEqual(self.listed("q=abusive"), ["Something abusive"])
        self.assertEqual(self.listed("stars=5&q=kojo"), ["Fast"])
        self.assertEqual(len(self.listed(f"user={self.customer.pk}")), 2)
        self.assertEqual(self.listed(f"user={self.staff.pk}"), [])

    def test_an_errand_shows_its_review(self):
        url = f"{API}/admin/errands/{self.reviews[0].errand_id}/"
        for access, sees in (({"errands": "see", "users": "see"}, 5), ({"errands": "see"}, None)):
            self.client.force_authenticate(make_staff(f"{len(access)}@example.test", **access))
            review = self.client.get(url).data["review"]
            self.assertEqual(review and review["stars"], sees)


class SearchTests(APITestCase):
    def setUp(self):
        self.ama = make_user("ama@example.test", phone_number="+233241234567")
        User.objects.filter(pk=self.ama.pk).update(first_name="Ama", last_name="Owusu Mensah")
        self.errand = make_errand(self.ama)
        self.topup = Deposit.objects.create(wallet=user_wallet(self.ama.pk), amount_pesewas=2000, reference="TSU-77")
        self.withdrawal = make_withdrawal(self.ama, momo_number="+233201112223")
        self.owner = make_user("owner@example.test", is_staff=True, is_superuser=True)
        self.client.force_authenticate(self.owner)

    def found(self, q):
        response = self.client.get(f"{API}/admin/search/", {"q": q})
        return {name: [row["id"] for row in rows] for name, rows in response.data.items() if rows}

    def test_whatever_the_caller_gives(self):
        person, errand = str(self.ama.pk), str(self.errand.pk)
        for q in ("024 123 4567", "0241234567", "+233 24 123 4567", "4567", "mensah ama", "AMA@example"):
            self.assertEqual(self.found(q), {"people": [person], "errands": [errand]}, q)
        for q in ("buy ri", errand):
            self.assertEqual(self.found(q), {"errands": [errand]}, q)
        self.assertEqual(self.found("tsu-77"), {"topups": [str(self.topup.pk)]})
        self.assertEqual(self.found("020 111 2223"), {"withdrawals": [str(self.withdrawal.pk)]})
        self.assertEqual(self.found("nobody"), {})
        self.assertEqual(self.client.get(f"{API}/admin/search/?q=a").status_code, 400)

    def test_only_what_the_person_may_see(self):
        self.client.force_authenticate(make_staff("errands@example.test", errands="see"))
        data = self.client.get(f"{API}/admin/search/?q=ama").data
        self.assertEqual({name for name, rows in data.items() if rows is not None}, {"errands"})
        self.client.force_authenticate(make_staff("nothing@example.test"))
        self.assertEqual(set(self.client.get(f"{API}/admin/search/?q=ama").data.values()), {None})


class StaffRecordTests(APITestCase):
    def setUp(self):
        self.owner = make_user("owner@example.test", is_staff=True, is_superuser=True)
        self.staff = make_staff("support@example.test", users="manage", errands="manage")
        self.customer = make_user("customer@example.test", balance_pesewas=5000)
        self.errand = make_errand(self.customer)

    def activity(self, person, query=""):
        self.client.force_authenticate(person)
        return self.client.get(f"{API}/admin/activity/?{query}").data["results"]

    def test_notes_are_for_staff_with_access_only(self):
        self.client.force_authenticate(self.staff)
        for path in (f"users/{self.customer.pk}", f"errands/{self.errand.pk}"):
            url = f"{API}/admin/{path}/notes/"
            self.assertEqual(self.client.post(url, {"text": "Calls back at 5"}, format="json").status_code, 201)
            self.assertEqual(self.client.post(url, {"text": " "}, format="json").status_code, 400)
        self.assertFalse(Notification.objects.exists())
        on_errands = make_staff("errands@example.test", errands="see")
        self.assertEqual([row["errand_title"] for row in self.activity(on_errands)], ["Buy rice"])
        self.assertEqual(len(self.activity(on_errands, f"errand={self.errand.pk}")), 1)
        self.assertEqual(self.activity(on_errands, f"user={self.customer.pk}"), [])
        self.assertEqual(self.activity(make_staff("nothing@example.test")), [])
        self.assertEqual(self.activity(self.owner, f"user={self.customer.pk}")[0]["text"], "Calls back at 5")
        self.assertEqual([row["errand_title"] for row in self.activity(self.owner, "area=errands")], ["Buy rice"])
        self.assertEqual(self.client.get(f"{API}/admin/activity/?user=x").status_code, 400)

    def test_what_owners_do_is_for_owners(self):
        self.client.force_authenticate(self.owner)
        self.client.put(
            f"{API}/admin/staff/{self.staff.pk}/", {"is_owner": False, "access": {"users": "see"}}, format="json"
        )
        rules = self.client.get(f"{API}/admin/settings/").data["rules"]
        self.client.post(f"{API}/admin/settings/", {**rules, "commission_bps": 1000}, format="json")
        said = [(row["label"], row["text"]) for row in self.activity(self.owner)]
        self.assertEqual(said, [
            ("Changed the platform settings", "commission bps: 1500 to 1000"),
            ("Changed what a staff member can do", "users: see"),
        ])
        self.assertEqual(self.activity(User.objects.get(pk=self.staff.pk)), [])

    def test_a_line_for_each_thing_staff_do(self):
        runner = make_user("runner@example.test", User.UserType.AGENT)
        self.client.force_authenticate(self.owner)

        def post(path, status=200, **body):
            response = self.client.post(f"{API}/admin/{path}/", body, format="json")
            self.assertEqual(response.status_code, status, (path, response.data))
            return response

        body = {"title": "Buy rice", "errand_type": "shopping", "dropoff_address": "Osu", "price_pesewas": 1000}
        first, second = (
            post("errands", 201, customer=str(self.customer.pk), **body).data["id"] for _ in range(2)
        )
        post(f"errands/{first}/assign", runner=str(runner.pk))
        post(f"errands/{first}/release", note="Bike broke down")
        post(f"errands/{first}/assign", runner=str(runner.pk))
        post(f"errands/{first}/start")
        case = post(f"errands/{first}/dispute", opened_for="customer", reason="other", description="Wrong rice")
        post(f"disputes/{case.data['dispute']['id']}/resolve", resolution="split", refund_pesewas=400, note="Fair")
        post(f"errands/{second}/cancel", reason="Changed their mind")
        post(f"users/{runner.pk}/wallet/adjust", 201, amount_pesewas=500, memo="Fuel")
        post(f"users/{runner.pk}/message", 204, title="Hello", body="Thanks", errand=first)
        post(f"users/{runner.pk}/message", 400, title="Hello", body="Thanks", errand=str(self.errand.pk))
        for step in ("suspend", "reactivate"):
            post(f"users/{runner.pk}/{step}")
        one, two = make_withdrawal(runner), make_withdrawal(runner)
        with mock.patch("apps.wallet.services.transfer"), mock.patch("apps.wallet.services.post_external"):
            post(f"withdrawals/{one.pk}/approve", payout_reference="MP1")
            post(f"withdrawals/{one.pk}/approve", 409, payout_reference="MP1")
            post(f"withdrawals/{two.pk}/reject", reason="Wrong number")
        lines = StaffAction.objects.order_by("created_at").values_list("action", "text")
        self.assertEqual(list(lines), [
            ("errand_posted", "GHS 10.00"),
            ("errand_posted", "GHS 10.00"),
            ("errand_assigned", ""),
            ("errand_released", "Bike broke down"),
            ("errand_assigned", ""),
            ("errand_started", ""),
            ("dispute_opened", "Wrong rice"),
            ("dispute_resolved", "Split it, GHS 4.00 back to the customer\nFair"),
            ("errand_cancelled", "Changed their mind"),
            ("wallet_adjusted", "GHS 5.00: Fuel"),
            ("user_messaged", "Hello\nThanks"),
            ("user_suspended", ""),
            ("user_reactivated", ""),
            ("withdrawal_paid", "GHS 10.00, MP1"),
            ("withdrawal_rejected", "GHS 10.00, Wrong number"),
        ])

    def test_past_announcements(self):
        self.client.force_authenticate(make_staff("news@example.test", announcements="manage"))
        body = {"id": str(uuid.uuid4()), "audience": "agent", "title": "Rain", "body": "Take care"}
        for _ in range(2):
            self.assertEqual(self.client.post(f"{API}/admin/announcements/", body, format="json").status_code, 202)
        rows = self.client.get(f"{API}/admin/announcements/").data["results"]
        self.assertEqual([(r["label"], r["text"]) for r in rows], [("Wrote to every runner", "Rain\nTake care")])


class DownloadTests(APITestCase):
    def download(self, path, **access):
        staff = make_staff(f"{uuid.uuid4()}@example.test", **access)
        self.client.force_authenticate(staff)
        response = self.client.get(f"{API}/admin/{path}")
        self.assertEqual(response.status_code, 200)
        text = b"".join(response.streaming_content).decode("utf-8-sig")
        return response, list(csv.DictReader(io.StringIO(text)))

    def test_every_matching_row_and_who_took_them(self):
        person = make_user("customer@example.test", phone_number="+233241000001")
        for i in range(25):  # more than one page
            make_errand(person)
        evil = make_errand(person, "cancelled")
        Errand.objects.filter(pk=evil.pk).update(
            title='=HYPERLINK("http://x.test")', price_pesewas=1005, agent_payout_pesewas=855
        )
        response, rows = self.download("errands/?download=1&status=open", errands="see")
        self.assertEqual(len(rows), 25)
        self.assertIn("tsumi-errands-", response["Content-Disposition"])
        self.assertEqual(StaffAction.objects.get().text, "25 errands")
        _, rows = self.download("errands/?download=1&status=cancelled", errands="see")
        self.assertEqual(rows[0]["Errand"], '\'=HYPERLINK("http://x.test")')
        self.assertEqual((rows[0]["Price (GHS)"], rows[0]["Customer phone"]), ("10.05", "+233241000001"))

    def test_too_much_for_one_file(self):
        for _ in range(3):
            make_user(f"{uuid.uuid4()}@example.test")
        self.client.force_authenticate(make_staff("support@example.test", users="see"))
        with mock.patch("apps.admin.lists.DOWNLOAD_AT_MOST", 2):
            response = self.client.get(f"{API}/admin/users/?download=1&user_type=customer")
        self.assertEqual(response.status_code, 400)
        self.assertIn("That is 3 users, and a file holds up to 2.", response.data["error"]["message"])
        self.assertFalse(StaffAction.objects.exists())

    def test_no_more_than_the_list_shows(self):
        make_user("runner@example.test", User.UserType.AGENT, balance_pesewas=700)
        _, people = self.download("users/?download=1&user_type=agent", users="see")
        self.assertEqual(people[0]["Wallet (GHS)"], "7.00")
        _, runners = self.download("runners/?download=1", runners="see")
        self.assertNotIn("Wallet (GHS)", runners[0])
        self.client.force_authenticate(make_staff("money@example.test", money="manage"))
        self.assertEqual(self.client.get(f"{API}/admin/users/?download=1").status_code, 403)

    def test_every_list_has_one(self):
        runner = make_user("runner@example.test", User.UserType.AGENT, balance_pesewas=5000)
        customer = make_user("customer@example.test")
        errand = make_errand(customer, "completed", runner)
        Rating.objects.create(errand=errand, rater=customer, ratee=runner, stars=4)
        Deposit.objects.create(wallet=user_wallet(runner.pk), amount_pesewas=2000, reference="TSU-1")
        make_withdrawal(runner, 1234)
        for path, heading, value in (
            ("reviews", "Stars", "4"),
            ("deposits", "Amount (GHS)", "20.00"),
            ("withdrawals", "Amount (GHS)", "12.34"),
            ("ledger", "Balance after (GHS)", "50.00"),
        ):
            _, rows = self.download(f"{path}/?download=1", users="see", money="see")
            self.assertEqual(rows[0][heading], value, path)


class ListRulesTests(SimpleTestCase):
    def test_a_phone_number_however_it_is_said(self):
        for q in ("024 123 4567", "+233 (24) 123-4567", "233241234567", "241234567"):
            self.assertEqual(matching_people(q), Q(phone_number__contains="241234567"), q)
        self.assertEqual(matching_people("0"), Q(phone_number__contains="0"))

    def test_hundredths_are_exact(self):
        self.assertEqual([str(hundredths(n)) for n in (0, 5, 1005, -250)], ["0.00", "0.05", "10.05", "-2.50"])

    def test_steps_of_a_report(self):
        days = list(_steps(date(2026, 12, 30), date(2027, 1, 1), "day"))
        self.assertEqual(days, [date(2026, 12, 30), date(2026, 12, 31), date(2027, 1, 1)])
        weeks = list(_steps(date(2026, 12, 23), date(2027, 1, 4), "week"))
        self.assertEqual(weeks, [date(2026, 12, 21), date(2026, 12, 28), date(2027, 1, 4)])
        months = list(_steps(date(2026, 11, 30), date(2027, 1, 1), "month"))
        self.assertEqual(months, [date(2026, 11, 1), date(2026, 12, 1), date(2027, 1, 1)])


class ReportTests(APITestCase):
    def setUp(self):
        self.customer = make_user("customer@example.test")
        self.runner = make_user("runner@example.test", User.UserType.AGENT)
        User.objects.update(date_joined=datetime(2026, 1, 1, tzinfo=UTC))
        for posted, done in ((1, 3), (3, 3), (4, 10), (9, None)):
            errand = make_errand(self.customer, "completed" if done else "cancelled", self.runner if done else None)
            at = datetime(2026, 3, posted, 23, 59, tzinfo=UTC)
            times = {"created_at": at, "accepted_at": at + timedelta(minutes=posted * 10)}
            if done:
                times["delivered_at"] = at + timedelta(hours=2)
                times["completed_at"] = datetime(2026, 3, done, 0, 0, tzinfo=UTC)
            else:
                times["cancelled_at"] = at
            Errand.objects.filter(pk=errand.pk).update(**times)

    def report(self, first="2026-03-03", last="2026-03-09", **access):
        self.client.force_authenticate(make_staff(f"{uuid.uuid4()}@example.test", **access))
        return self.client.get(f"{API}/admin/report/?from={first}&to={last}")

    def test_whole_days_with_the_empty_ones_and_the_week_before(self):
        data = self.report(errands="see", money="see", users="see").data
        self.assertEqual((data["step"], len(data["steps"])), ("day", 7))
        figures = data["figures"]
        self.assertEqual(figures["posted"], {"series": [1, 1, 0, 0, 0, 0, 1], "total": 3, "before": 1})
        self.assertEqual(figures["completed"], {"series": [2, 0, 0, 0, 0, 0, 0], "total": 2, "before": 0})
        self.assertEqual(figures["cancelled"]["series"], [0, 0, 0, 0, 0, 0, 1])
        self.assertEqual((figures["sales_pesewas"]["total"], figures["fees_pesewas"]["total"]), (2000, 300))
        self.assertEqual(figures["topups_pesewas"], {"series": [0] * 7, "total": 0, "before": 0})
        self.assertEqual(figures["new_runners"]["total"], 0)
        self.assertEqual(data["minutes"], {"waited": 20, "worked": 100})  # the middle of 10 and 30
        self.assertEqual(data["by_type"], {"shopping": 3})
        top = data["top_runners"][0]
        self.assertEqual((top["user"]["id"], top["errands"], top["amount_pesewas"]), (str(self.runner.pk), 2, 1700))
        self.assertEqual(data["top_customers"][0]["amount_pesewas"], 2000)

    def test_longer_periods_by_week_and_month(self):
        weekly = self.report("2026-02-01", "2026-03-31", errands="see").data
        self.assertEqual((weekly["step"], sum(weekly["figures"]["posted"]["series"])), ("week", 4))
        monthly = self.report("2025-04-01", "2026-03-31", users="see").data
        self.assertEqual((monthly["step"], len(monthly["steps"])), ("month", 12))
        self.assertEqual(monthly["figures"]["new_customers"]["series"][9], 1)

    def test_only_what_the_person_may_see(self):
        data = self.report(errands="see").data
        self.assertEqual(set(data["figures"]), {"posted", "completed", "cancelled"})
        self.assertNotIn("top_runners", data)
        self.assertEqual(self.report(announcements="manage").status_code, 403)

    def test_dates_that_make_no_sense(self):
        for first, last in (("2026-03-09", "2026-03-03"), ("2020-01-01", "2026-01-01"), ("yesterday", "2026-01-01")):
            self.assertEqual(self.report(first, last, errands="see").status_code, 400)
