import uuid
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.chat.models import Message
from apps.dispute import services as dispute_services
from apps.dispute.models import Dispute
from apps.errand import services as errand_services
from apps.errand.models import Errand, ErrandEvent, EscrowHold
from apps.errand.tests import API, assert_ledger_consistent, balance, make_user
from apps.notification.models import Notification
from apps.rules.models import Rules
from apps.trust.models import TrustBadge, UserBadge
from apps.User.access import AREAS, access_of, set_access
from apps.User.models import AgentProfile, User
from apps.wallet.models import Wallet

from .models import StaffAction
from .urls import urlpatterns

# Every admin endpoint: which area opens it, and the lowest level that does. "staff" is any
# staff member and "owner" is owners only.
WHO_GETS_IN = {
    "admin-me": {"get": "staff"},
    "admin-stats": {"get": "staff"},
    "admin-search": {"get": "staff"},
    "admin-activity": {"get": "staff"},
    # Shown to whoever can open at least one part of it, without the parts they can't.
    "admin-report": {"get": "any"},
    "admin-runners": {"get": ("runners", "see")},
    "admin-users": {"get": ("users", "see")},
    "admin-user-detail": {"get": ("users", "see"), "patch": ("users", "manage")},
    "admin-user-suspend": {"post": ("users", "manage")},
    "admin-user-reactivate": {"post": ("users", "manage")},
    "admin-user-delete": {"post": ("users", "manage")},
    "admin-user-message": {"post": ("users", "manage")},
    "admin-user-note": {"post": ("users", "manage")},
    "admin-user-password-link": {"post": ("users", "manage")},
    "admin-reviews": {"get": ("users", "see")},
    "admin-review-remove": {"post": ("users", "manage")},
    "admin-review-restore": {"post": ("users", "manage")},
    "admin-kyc-decision": {"post": ("runners", "manage")},
    "admin-kyc-document": {"get": ("runners", "see")},
    "admin-wallet-adjust": {"post": ("balances", "manage")},
    "admin-user-badge": {"post": ("users", "manage"), "delete": ("users", "manage")},
    "admin-errands": {"get": ("errands", "see"), "post": ("errands", "manage")},
    "admin-errand-detail": {"get": ("errands", "see"), "patch": ("errands", "manage")},
    "admin-errand-note": {"post": ("errands", "manage")},
    "admin-errand-runners": {"get": ("errands", "manage")},
    "admin-errand-assign": {"post": ("errands", "manage")},
    "admin-errand-release": {"post": ("errands", "manage")},
    "admin-errand-start": {"post": ("errands", "manage")},
    "admin-errand-deliver": {"post": ("errands", "manage")},
    "admin-errand-confirm": {"post": ("errands", "manage")},
    "admin-errand-cancel": {"post": ("errands", "manage")},
    "admin-errand-dispute": {"post": ("disputes", "manage")},
    "admin-disputes": {"get": ("disputes", "see")},
    "admin-dispute-resolve": {"post": ("disputes", "manage")},
    "admin-deposits": {"get": ("money", "see")},
    "admin-deposit-check": {"post": ("money", "manage")},
    "admin-withdrawals": {"get": ("money", "see")},
    "admin-withdrawal-approve": {"post": ("money", "manage")},
    "admin-withdrawal-reject": {"post": ("money", "manage")},
    "admin-ledger": {"get": ("money", "see")},
    "admin-books-check": {"get": ("money", "see")},
    "admin-badges": {"get": ("users", "see")},
    "admin-service-areas": {"get": ("service_areas", "see"), "post": ("service_areas", "manage")},
    "admin-service-area-import": {"post": ("service_areas", "manage")},
    "admin-service-area-check": {"get": ("service_areas", "see")},
    "admin-service-area-detail": {"patch": ("service_areas", "manage"), "delete": ("service_areas", "manage")},
    "admin-announcements": {"get": ("announcements", "see"), "post": ("announcements", "manage")},
    "admin-staff": {"get": "owner", "post": "owner"},
    "admin-staff-detail": {"put": "owner"},
    "admin-staff-link": {"post": "owner"},
    "admin-settings": {"get": "owner", "post": "owner"},
}


def make_staff(email, **access):
    """make_staff("a@example.test", errands="manage", money="see")"""
    user = make_user(email, User.UserType.ADMIN, is_staff=True)
    set_access(user, access)
    return User.objects.get(pk=user.pk)


class WhoGetsInTests(APITestCase):
    def setUp(self):
        self.errand = make_errand(make_user("customer@example.test"))

    def request(self, user, pattern, method):
        kwargs = {}
        if "<uuid:pk>" in str(pattern.pattern):
            kwargs["pk"] = self.errand.pk if pattern.name.startswith("admin-errand") else uuid.uuid4()
        if "which" in str(pattern.pattern):
            kwargs["which"] = "selfie"
        if "code" in str(pattern.pattern):
            kwargs["code"] = "x"
        self.client.force_authenticate(user)
        return self.client.generic(method.upper(), f"{reverse(pattern.name, kwargs=kwargs)}?q=kofi").status_code

    def test_every_endpoint_lets_in_only_who_it_should(self):
        self.assertEqual({p.name for p in urlpatterns}, set(WHO_GETS_IN), "Say above who may use a new endpoint.")
        customer = make_user("plain@example.test")
        nobody = make_staff("nothing@example.test")
        everything = make_staff("everything@example.test", **dict.fromkeys(AREAS, "manage"))
        owner = make_user("owner@example.test", is_staff=True, is_superuser=True)
        only, without = {}, {}
        for area in AREAS:
            without[area] = make_staff(f"no-{area}@example.test", **dict.fromkeys(set(AREAS) - {area}, "manage"))
            for level in ("see", "manage"):
                only[area, level] = make_staff(f"{level}-{area}@example.test", **{area: level})
        for pattern in urlpatterns:
            for method, needs in WHO_GETS_IN[pattern.name].items():
                with self.subTest(pattern.name, method=method):
                    self.assertEqual(self.request(None, pattern, method), 401)
                    self.assertEqual(self.request(customer, pattern, method), 403)
                    self.assertNotIn(self.request(owner, pattern, method), (401, 403, 405, 500))
                    if needs == "staff":
                        self.assertEqual(self.request(nobody, pattern, method), 200)
                        continue
                    self.assertEqual(self.request(nobody, pattern, method), 403)
                    if needs == "any":
                        self.assertEqual(self.request(only["errands", "see"], pattern, method), 200)
                        self.assertEqual(self.request(only["service_areas", "manage"], pattern, method), 403)
                        continue
                    if needs == "owner":
                        self.assertEqual(self.request(everything, pattern, method), 403)
                        continue
                    area, level = needs
                    self.assertEqual(self.request(without[area], pattern, method), 403)
                    self.assertNotEqual(self.request(only[area, "manage"], pattern, method), 403)
                    seeing = self.request(only[area, "see"], pattern, method)
                    (self.assertNotEqual if level == "see" else self.assertEqual)(seeing, 403)

    def test_staff_get_no_more_from_the_app_endpoints(self):
        """The same access counts when a staff account calls the customers' and runners' API."""
        Errand.objects.filter(pk=self.errand.pk).update(status="in_progress")
        url = f"{API}/errands/{self.errand.pk}"
        for person, sees, delivers in (
            (make_staff("nothing@example.test", money="manage"), 404, 404),
            (make_staff("see@example.test", errands="see"), 200, 403),
        ):
            self.client.force_authenticate(person)
            self.assertEqual(self.client.get(f"{url}/").status_code, sees)
            self.assertEqual(self.client.post(f"{url}/deliver/").status_code, delivers)

    def test_a_suspended_staff_member_is_out(self):
        person = make_staff("gone@example.test", errands="manage")
        person.is_active = False
        person.save()
        login = self.client.post(
            f"{API}/auth/login/", {"email": person.email, "password": "Str0ng-pass!"}, format="json"
        )
        self.assertEqual(login.status_code, 401)

    def test_me_and_overview_show_only_what_the_person_may_see(self):
        self.client.force_authenticate(make_staff("money@example.test", money="see"))
        me = self.client.get(f"{API}/admin/me/").data
        self.assertEqual((me["access"], me["is_owner"]), ({"money": "see"}, False))
        self.assertEqual(set(me["waiting"]), {"withdrawals", "topups"})
        stats = self.client.get(f"{API}/admin/stats/").data
        self.assertIsNotNone(stats["money"])
        self.assertIsNone(stats["errands_by_status"])
        self.assertIsNone(stats["people"])

    def test_balances_and_id_numbers_need_their_own_access(self):
        runner = make_user("runner@example.test", User.UserType.AGENT, balance_pesewas=700)
        AgentProfile.objects.filter(user=runner).update(id_number="GHA-000000000-0")
        shown = {}
        for area, path in (("users", f"users/{runner.pk}/"), ("runners", "runners/")):
            self.client.force_authenticate(make_staff(f"{area}@example.test", **{area: "see"}))
            data = self.client.get(f"{API}/admin/{path}").data
            person = data["results"][0] if "results" in data else data
            shown[area] = (person["balance_pesewas"], person["agent_profile"]["id_number"])
        self.assertEqual(shown, {"users": (700, ""), "runners": (None, "GHA-000000000-0")})


class StaffTests(APITestCase):
    def setUp(self):
        self.owner = make_user("owner@example.test", is_staff=True, is_superuser=True)
        self.client.force_authenticate(self.owner)

    def add(self, email="new@example.test", is_owner=False, **access):
        return self.client.post(
            f"{API}/admin/staff/",
            {"email": email, "first_name": "Esi", "last_name": "Boateng", "is_owner": is_owner, "access": access},
            format="json",
        )

    def put(self, user, is_owner=False, **access):
        body = {"is_owner": is_owner, "access": access}
        return self.client.put(f"{API}/admin/staff/{user.pk}/", body, format="json")

    def test_new_staff_choose_a_password_once_and_get_their_access(self):
        response = self.add("New@Example.test", errands="manage", money="see")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["staff"]["access"], {"errands": "manage", "money": "see"})
        self.assertFalse(response.data["staff"]["has_joined"])
        self.client.force_authenticate(None)
        body = {**response.data["link"], "new_password": "An0ther-pass!"}
        url = f"{API}/auth/password-reset/confirm/"
        self.assertEqual(self.client.post(url, body, format="json").status_code, 204)
        self.assertEqual(self.client.post(url, body, format="json").status_code, 400)
        login = self.client.post(
            f"{API}/auth/login/", {"email": "new@example.test", "password": "An0ther-pass!"}, format="json"
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.data['access']}")
        self.assertTrue(self.client.get(f"{API}/admin/me/").data["has_joined"])
        self.assertEqual(self.client.get(f"{API}/admin/errands/").status_code, 200)
        self.assertEqual(self.client.get(f"{API}/admin/users/").status_code, 403)

    def test_emails_in_use_are_refused(self):
        make_user("customer@example.test")
        for email, says in (("customer@example.test", "customer or runner"), ("OWNER@example.test", "already on")):
            response = self.add(email)
            self.assertEqual(response.status_code, 400)
            self.assertIn(says, response.data["error"]["details"][0]["issue"])
        self.assertFalse(User.objects.get(email="customer@example.test").is_staff)

    def test_two_owners_adding_the_same_person(self):
        with mock.patch("apps.admin.serializers.StaffCreateSerializer.validate_email", lambda self, value: value):
            self.assertEqual(self.add().status_code, 201)
            self.assertEqual(self.add().status_code, 409)

    def test_changing_access_replaces_it(self):
        person = make_staff("person@example.test", errands="manage", users="manage")
        self.assertEqual(self.put(person, money="see").data["access"], {"money": "see"})
        self.assertEqual(access_of(User.objects.get(pk=person.pk)), {"money": "see"})
        self.assertEqual(self.put(person, is_owner=True).data["access"], dict.fromkeys(AREAS, "manage"))
        self.assertEqual(self.put(person).data["access"], {})
        self.assertEqual(self.put(person, nonsense="see").status_code, 400)
        self.assertEqual(self.put(person, money="own").status_code, 400)

    def test_nobody_changes_their_own_access_or_makes_a_customer_staff(self):
        self.assertEqual(self.put(self.owner).status_code, 403)
        customer = make_user("customer@example.test")
        self.assertEqual(self.put(customer, is_owner=True).status_code, 404)
        self.assertEqual(self.client.post(f"{API}/admin/staff/{customer.pk}/link/").status_code, 404)
        customer.refresh_from_db()
        self.assertFalse(customer.is_superuser)

    def test_an_owner_removed_meanwhile_can_do_nothing_more(self):
        """The request was let in while they were an owner, and another owner was faster."""
        other = make_user("other@example.test", is_staff=True, is_superuser=True)
        for change in ({"is_superuser": False}, {"is_active": False}):
            User.objects.filter(pk=self.owner.pk).update(**change)
            self.assertEqual(self.put(other).status_code, 403)
            self.assertEqual(self.client.post(f"{API}/admin/users/{other.pk}/suspend/").status_code, 403)
            User.objects.filter(pk=self.owner.pk).update(is_superuser=True, is_active=True)
        other.refresh_from_db()
        self.assertTrue(other.is_superuser and other.is_active)

    def test_staff_who_manage_users_cannot_suspend_staff(self):
        person = make_staff("person@example.test")
        self.client.force_authenticate(make_staff("support@example.test", users="manage"))
        self.assertEqual(self.client.post(f"{API}/admin/users/{person.pk}/suspend/").status_code, 403)
        customer = make_user("customer@example.test")
        self.assertEqual(self.client.post(f"{API}/admin/users/{customer.pk}/suspend/").status_code, 200)


def make_errand(customer, status="open", agent=None, **extra):
    """An errand without its money, for tests about who sees what."""
    return Errand.objects.create(
        customer=customer, agent=agent, status=status, title="Buy rice", errand_type="shopping",
        dropoff_address="Osu", price_pesewas=1000, commission_bps=1500, commission_pesewas=150,
        agent_payout_pesewas=850, **extra,
    )


class ActingOnErrandsTests(APITestCase):
    def setUp(self):
        self.customer = make_user("customer@example.test", balance_pesewas=10000)
        self.runner = make_user("runner@example.test", User.UserType.AGENT, phone_number="+233241000001")
        self.other = make_user("other@example.test", User.UserType.AGENT, phone_number="+233241000002")
        self.staff = make_staff("ops@example.test", errands="manage")
        self.errand_id = self.post_errand()
        self.client.force_authenticate(self.staff)

    def post_errand(self):
        self.client.force_authenticate(self.customer)
        body = {
            "title": "Buy rice", "errand_type": "shopping", "dropoff_address": "Osu", "price_pesewas": 5000,
        }
        response = self.client.post(f"{API}/errands/", body, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response.data["id"]

    def act(self, step, errand_id=None, **body):
        return self.client.post(f"{API}/admin/errands/{errand_id or self.errand_id}/{step}/", body, format="json")

    def assign(self, runner, instead_of=None, **kwargs):
        return self.act("assign", runner=str(runner.pk), instead_of=instead_of and str(instead_of.pk), **kwargs)

    def told(self, user):
        return list(Notification.objects.filter(user=user).order_by("created_at").values_list("kind", flat=True))

    def test_the_whole_errand_on_behalf_of_both(self):
        self.assertEqual(self.assign(self.runner).data["agent"]["id"], str(self.runner.pk))
        self.assertEqual(self.act("start").status_code, 200)
        self.assertEqual(self.act("deliver", note="Runner's phone is off").status_code, 200)
        self.assertEqual(self.act("confirm").status_code, 400)  # needs a reason
        done = self.act("confirm", note="Customer confirmed by phone")
        self.assertEqual((done.status_code, done.data["status"]), (200, "completed"))
        self.assertEqual(self.act("confirm", note="again").status_code, 409)
        self.assertEqual((balance(self.runner), balance(self.customer)), (4250, 5000))
        self.assertEqual(balance(kind=Wallet.Kind.ESCROW), 0)
        assert_ledger_consistent(self)
        events = ErrandEvent.objects.filter(errand_id=self.errand_id).exclude(from_status="")
        self.assertEqual(set(events.values_list("actor", flat=True)), {self.staff.pk})
        self.assertEqual(
            self.told(self.runner), ["errand_assigned", "support_acted", "support_acted", "errand_paid"]
        )
        self.assertEqual(self.told(self.customer)[-1], "support_acted")

    def test_giving_it_to_someone_else(self):
        self.assign(self.runner)
        self.act("start")
        moved = self.assign(self.other, instead_of=self.runner)
        self.assertEqual((moved.status_code, moved.data["status"]), (200, "accepted"))
        self.assertEqual(moved.data["agent"]["id"], str(self.other.pk))
        errand = Errand.objects.get(pk=self.errand_id)
        self.assertIsNone(errand.started_at)
        self.assertEqual(self.told(self.runner)[-1], "support_acted")
        self.assertEqual(self.told(self.other), ["errand_assigned"])

    def test_the_second_of_two_staff_is_told_and_changes_nothing(self):
        self.assertEqual(self.assign(self.runner).status_code, 200)
        self.assertEqual(self.assign(self.other).status_code, 409)
        self.assertEqual(self.assign(self.runner, instead_of=self.runner).status_code, 409)
        self.assertEqual(Errand.objects.get(pk=self.errand_id).agent_id, self.runner.pk)
        self.assertEqual(self.told(self.other), [])

    def test_only_a_free_verified_runner_can_be_given_an_errand(self):
        pending = make_user("pending@example.test", User.UserType.AGENT, kyc=AgentProfile.KycStatus.PENDING)
        suspended = make_user("suspended@example.test", User.UserType.AGENT, is_active=False)
        self.assertEqual(self.assign(pending).status_code, 403)
        self.assertEqual(self.assign(suspended).status_code, 400)
        self.assertEqual(self.assign(self.customer).status_code, 400)
        with self.settings(TSUMI_MAX_ACTIVE_ERRANDS_PER_AGENT=1):
            self.assertEqual(self.assign(self.runner).status_code, 200)
            second = self.post_errand()
            self.client.force_authenticate(self.staff)
            full = self.assign(self.runner, errand_id=second)
            self.assertEqual(full.status_code, 409)
            self.assertIn("Choose another runner", full.data["error"]["message"])
        self.assertEqual(Errand.objects.get(pk=second).status, "open")

    def test_only_staff_take_back_an_errand_that_has_started(self):
        self.assign(self.runner)
        self.act("start")
        self.client.force_authenticate(self.runner)
        url = f"{API}/errands/{self.errand_id}/release/"
        self.assertEqual(self.client.post(url).status_code, 409)
        self.client.force_authenticate(self.staff)
        released = self.act("release", note="Motorbike broke down")
        self.assertEqual((released.data["status"], released.data["agent"]), ("open", None))
        self.assertEqual(balance(kind=Wallet.Kind.ESCROW), 5000)
        self.assertEqual(self.act("release").status_code, 409)

    def test_runners_to_choose_from_best_first(self):
        busy = make_user("busy@example.test", User.UserType.AGENT)
        make_errand(self.customer, "accepted", busy)
        away = make_user("away@example.test", User.UserType.AGENT)
        AgentProfile.objects.filter(user__in=[self.runner, self.other, busy]).update(is_available=True)
        AgentProfile.objects.filter(user=away).update(is_available=False)
        make_errand(self.customer, "completed", self.other)
        make_user("pending@example.test", User.UserType.AGENT, kyc=AgentProfile.KycStatus.PENDING)
        make_user("suspended@example.test", User.UserType.AGENT, is_active=False)
        url = f"{API}/admin/errands/{self.errand_id}/runners/"
        data = self.client.get(url).data
        self.assertEqual([r["email"].split("@")[0] for r in data["results"]], ["other", "runner", "busy", "away"])
        self.assertEqual(data["max_active_errands"], 3)
        self.assertEqual([r["email"] for r in self.client.get(f"{url}?q=1000001").data["results"]], [self.runner.email])
        self.assign(self.other)
        self.assertNotIn(self.other.email, [r["email"] for r in self.client.get(url).data["results"]])

    def test_errands_that_need_a_person(self):
        now = timezone.now()
        long_ago = {"created_at": now - timedelta(days=2)}
        for title, status, changes, stuck in (
            ("new", "open", {}, False),
            ("nobody took it", "open", {"created_at": now - timedelta(hours=2)}, True),
            ("wanted tomorrow", "open", {**long_ago, "scheduled_for": now + timedelta(days=1)}, False),
            ("wanted now", "open", {**long_ago, "scheduled_for": now}, True),
            ("just taken", "accepted", {**long_ago, "accepted_at": now}, False),
            ("taken, never started", "accepted", {**long_ago, "accepted_at": now - timedelta(days=2)}, True),
            (
                "taken for tomorrow",
                "accepted",
                {**long_ago, "accepted_at": now - timedelta(days=2), "scheduled_for": now + timedelta(days=1)},
                False,
            ),
            ("just started", "in_progress", {**long_ago, "started_at": now}, False),
            ("started days ago", "in_progress", {**long_ago, "started_at": now - timedelta(days=2)}, True),
            ("just delivered", "delivered", {**long_ago, "delivered_at": now}, False),
            ("never confirmed", "delivered", {**long_ago, "delivered_at": now - timedelta(days=2)}, True),
            ("finished", "completed", long_ago, False),
        ):
            errand = make_errand(self.customer, status)
            Errand.objects.filter(pk=errand.pk).update(title=title, **changes)
            found = [e["title"] for e in self.client.get(f"{API}/admin/errands/?attention=1").data["results"]]
            self.assertEqual(title in found, stuck, title)
        self.assertEqual(self.client.get(f"{API}/admin/me/").data["waiting"], {"errands": 5})


class DisputeCaseTests(APITestCase):
    def setUp(self):
        self.customer = make_user("customer@example.test", balance_pesewas=5000)
        self.runner = make_user("runner@example.test", User.UserType.AGENT)
        self.errand = make_errand(self.customer, "in_progress", self.runner)
        Message.objects.create(errand=self.errand, sender=self.customer, recipient=self.runner, body="Where are you?")
        Message.objects.create(errand=self.errand, sender=self.runner, recipient=self.customer, body="At the shop")
        self.on_disputes = make_staff("disputes@example.test", disputes="manage")
        self.url = f"{API}/admin/errands/{self.errand.pk}"

    def get(self, user):
        self.client.force_authenticate(user)
        return self.client.get(f"{self.url}/")

    def open_dispute(self, opened_for="customer"):
        self.client.force_authenticate(self.on_disputes)
        body = {"opened_for": opened_for, "reason": "not_delivered", "description": "Called us: nothing arrived"}
        return self.client.post(f"{self.url}/dispute/", body, format="json")

    def test_the_chat_is_only_for_disputes(self):
        on_errands = make_staff("errands@example.test", errands="manage")
        self.assertIsNone(self.get(on_errands).data["chat"])
        self.assertEqual(self.get(self.on_disputes).status_code, 403)
        both = make_staff("both@example.test", errands="see", disputes="see")
        self.assertIsNone(self.get(both).data["chat"])
        case = self.open_dispute().data
        self.assertEqual(
            [(m["from_runner"], m["body"]) for m in case["chat"]], [(False, "Where are you?"), (True, "At the shop")]
        )
        self.assertEqual(case["dispute"]["reason"], "not_delivered")
        self.assertEqual(case["track_record"]["runner"], {"completed": 0, "disputes": 1, "avg_rating_centi": 0})
        seen = self.get(on_errands).data
        self.assertEqual((seen["chat"], seen["dispute"], seen["track_record"]), (None, None, None))

    @override_settings(R2_ENDPOINT_URL="https://r2.test", R2_BUCKET="b", R2_ACCESS_KEY_ID="id", R2_SECRET_ACCESS_KEY="s")
    def test_photos_and_voice_notes_are_part_of_the_evidence(self):
        people = {"errand": self.errand, "sender": self.runner, "recipient": self.customer}
        Message.objects.create(**people, kind="photo", width=900, height=1600)
        Message.objects.create(**people, kind="voice", duration_ms=7400, levels="0389741")
        self.open_dispute()
        text, _, photo, voice = self.get(make_staff("both@example.test", errands="see", disputes="see")).data["chat"]
        self.assertIsNone(text["file_url"])
        self.assertEqual((photo["kind"], photo["width"], photo["height"]), ("photo", 900, 1600))
        self.assertEqual((voice["kind"], voice["duration_ms"]), ("voice", 7400))
        for line in (photo, voice):
            self.assertTrue(line["file_url"].startswith(f"https://r2.test/b/chat/{self.runner.pk}/{line['id']}?"))

    def test_opened_for_the_person_who_called(self):
        response = self.open_dispute("runner")
        self.assertEqual((response.status_code, response.data["status"]), (200, "disputed"))
        dispute = Dispute.objects.get()
        self.assertEqual(dispute.opened_by, self.runner)
        self.assertEqual(self.errand.events.get().actor, self.on_disputes)
        told = Notification.objects.filter(kind="dispute_opened").values_list("user", flat=True)
        self.assertEqual(set(told), {self.customer.pk, self.runner.pk})
        self.assertEqual(self.open_dispute().status_code, 409)

    def test_a_dispute_needs_a_runner(self):
        open_errand = make_errand(self.customer)
        self.client.force_authenticate(self.on_disputes)
        for opened_for, status in (("customer", 409), ("runner", 400)):
            body = {"opened_for": opened_for, "reason": "other", "description": "x"}
            response = self.client.post(f"{API}/admin/errands/{open_errand.pk}/dispute/", body, format="json")
            self.assertEqual(response.status_code, status)


def assert_escrow_matches(test):
    """The money held is exactly the price of the errands that are still running."""
    running = Errand.objects.exclude(status__in=("completed", "cancelled", "refunded"))
    held = EscrowHold.objects.filter(status="held")
    prices = {errand.pk: errand.price_pesewas for errand in running}
    test.assertEqual({hold.errand_id: hold.amount_pesewas for hold in held}, prices)
    test.assertEqual(balance(kind=Wallet.Kind.ESCROW), sum(prices.values()))
    assert_ledger_consistent(test)


class PhonedInErrandTests(APITestCase):
    """Staff post an errand for a customer who contacted support."""

    def setUp(self):
        self.customer = make_user("customer@example.test", balance_pesewas=10000)
        self.staff = make_staff("ops@example.test", errands="manage")
        self.client.force_authenticate(self.staff)
        self.request_id = str(uuid.uuid4())

    def post(self, **changes):
        body = {
            "customer": str(self.customer.pk), "client_request_id": self.request_id, "title": "Buy rice",
            "errand_type": "shopping", "stops": [{"kind": "dropoff", "address": "Osu"}], "price_pesewas": 5000,
            **changes,
        }
        return self.client.post(f"{API}/admin/errands/", body, format="json")

    def test_it_is_the_customers_errand_and_money(self):
        posted = self.post()
        self.assertEqual(posted.status_code, 201, posted.data)
        self.assertEqual(posted.data["customer"]["id"], str(self.customer.pk))
        self.assertEqual(balance(self.customer), 5000)
        self.assertEqual(ErrandEvent.objects.get().actor, self.staff)
        self.assertIn("GHS 50.00", Notification.objects.get(user=self.customer).body)
        assert_escrow_matches(self)
        # A double click.
        again = self.post()
        self.assertEqual((again.status_code, again.data["id"]), (200, posted.data["id"]))
        self.assertEqual((balance(self.customer), Errand.objects.count()), (5000, 1))
        line = StaffAction.objects.get()
        self.assertEqual((line.staff, line.action, line.user, line.text), (
            self.staff, "errand_posted", self.customer, "GHS 50.00"
        ))

    def test_a_short_wallet_leaves_nothing_behind(self):
        response = self.post(price_pesewas=10001)
        self.assertEqual(response.status_code, 402)
        self.assertFalse(Errand.objects.exists() or StaffAction.objects.exists() or Notification.objects.exists())
        self.assertEqual(balance(self.customer), 10000)

    def test_only_for_an_active_customer(self):
        gone = make_user("gone@example.test", balance_pesewas=10000, is_active=False)
        runner = make_user("runner@example.test", User.UserType.AGENT, balance_pesewas=10000)
        for person in (gone, runner, self.staff):
            response = self.post(customer=str(person.pk))
            self.assertEqual(response.data["error"]["details"][0]["field"], "customer")
        self.assertFalse(Errand.objects.exists())


class CorrectingErrandsTests(APITestCase):
    def setUp(self):
        self.customer = make_user("customer@example.test", balance_pesewas=10000)
        self.runner = make_user("runner@example.test", User.UserType.AGENT)
        self.staff = make_staff("ops@example.test", errands="manage", disputes="manage")
        data = {
            "title": "Buy rice", "description": "", "errand_type": "shopping", "price_pesewas": 5000,
            "pickup_address": "Makola", "dropoff_address": "Osu", "dropoff_lat": Decimal("5.556"),
            "dropoff_lng": Decimal("-0.182"), "stops": [
                {"kind": "pickup", "address": "Makola", "lat": None, "lng": None, "note": ""},
                {"kind": "dropoff", "address": "Osu", "lat": Decimal("5.556"), "lng": Decimal("-0.182"), "note": ""},
            ],
        }
        self.errand, _ = errand_services.create_errand(self.customer, data)
        self.client.force_authenticate(self.staff)
        self.url = f"{API}/admin/errands/{self.errand.pk}"

    def edit(self, seen_at=None, **changes):
        seen_at = seen_at or self.client.get(f"{self.url}/").data["updated_at"]
        return self.client.patch(f"{self.url}/", {"seen_at": seen_at, **changes}, format="json")

    def test_words_and_time(self):
        response = self.edit(title="Buy brown rice", description="5 kg", scheduled_for="2026-12-24T09:30:00Z")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data["title"], response.data["description"]), ("Buy brown rice", "5 kg"))
        says = "Title: Buy brown rice\nNotes: 5 kg\nTime: 24 Dec 2026, 09:30"
        self.assertEqual(StaffAction.objects.get().text, says)
        self.assertEqual(Notification.objects.get(user=self.customer).body, says)
        # The same again changes nothing, so nobody is told twice.
        self.assertEqual(self.edit(title="Buy brown rice").status_code, 200)
        self.assertEqual((StaffAction.objects.count(), Notification.objects.count()), (1, 1))

    def test_the_second_of_two_staff_is_asked_to_refresh(self):
        opened = self.client.get(f"{self.url}/").data["updated_at"]
        self.assertEqual(self.edit(seen_at=opened, title="Buy beans").status_code, 200)
        late = self.edit(seen_at=opened, title="Buy yam", price_pesewas=6000)
        self.assertEqual(late.status_code, 409)
        self.assertEqual(self.client.patch(f"{self.url}/", {"title": "Buy yam"}, format="json").status_code, 400)
        self.errand.refresh_from_db()
        self.assertEqual((self.errand.title, self.errand.price_pesewas), ("Buy beans", 5000))
        assert_escrow_matches(self)

    def test_a_new_price_moves_the_difference(self):
        self.assertEqual(self.edit(price_pesewas=8001).status_code, 200)
        self.errand.refresh_from_db()
        # 15% of 8001 is 1200.15, and the fraction stays with the runner.
        self.assertEqual((self.errand.commission_pesewas, self.errand.agent_payout_pesewas), (1200, 6801))
        self.assertEqual(balance(self.customer), 1999)
        assert_escrow_matches(self)
        self.assertEqual(self.edit(price_pesewas=4000).status_code, 200)
        self.assertEqual(balance(self.customer), 6000)
        assert_escrow_matches(self)
        self.assertEqual(self.edit(price_pesewas=100).status_code, 400)  # below the smallest price

    def test_the_fee_stays_the_one_it_was_posted_with(self):
        with mock.patch("apps.errand.services.current_rules", return_value=mock.Mock(commission_bps=5000)):
            self.edit(price_pesewas=6000)
        self.errand.refresh_from_db()
        self.assertEqual(self.errand.commission_pesewas, 900)

    def test_a_runner_never_ends_up_with_less(self):
        errand_services.accept(self.errand.pk, self.runner)
        self.assertEqual(self.edit(price_pesewas=4999).status_code, 409)
        self.assertEqual(self.edit(price_pesewas=6000).status_code, 200)
        told = Notification.objects.filter(user=self.runner).latest("created_at").body
        self.assertEqual(told, "Price: GHS 50.00 to GHS 60.00, the runner gets GHS 51.00")
        assert_escrow_matches(self)
        for step in ("start", "deliver", "confirm"):
            self.client.post(f"{self.url}/{step}/", {"note": "x"}, format="json")
        self.assertEqual((balance(self.runner), balance(self.customer)), (5100, 4000))
        self.assertEqual(balance(kind=Wallet.Kind.PLATFORM), 900)
        assert_escrow_matches(self)

    def test_a_runner_accepts_only_what_they_were_shown(self):
        url = f"{API}/errands/{self.errand.pk}/accept/"
        shown = {"agent_payout_pesewas": self.errand.agent_payout_pesewas}
        self.edit(price_pesewas=4000)
        self.client.force_authenticate(self.runner)
        less = self.client.post(url, shown, format="json")
        self.assertEqual(less.status_code, 409)
        self.assertEqual(less.data["error"]["message"], "This errand pays GHS 34.00 now. Open it again to accept it.")
        self.client.force_authenticate(self.staff)
        self.edit(price_pesewas=6000)
        self.client.force_authenticate(self.runner)
        self.assertEqual(self.client.post(url, shown, format="json").status_code, 200)

    def test_a_short_wallet_changes_nothing_at_all(self):
        response = self.edit(title="Buy a cow", price_pesewas=10001)
        self.assertEqual(response.status_code, 402)
        self.errand.refresh_from_db()
        self.assertEqual((self.errand.title, self.errand.price_pesewas), ("Buy rice", 5000))
        self.assertFalse(StaffAction.objects.exists() or Notification.objects.exists())
        assert_escrow_matches(self)

    def test_a_new_address_leaves_the_old_pin_behind(self):
        response = self.edit(stops=[{"kind": "pickup", "address": "Makola"}, {"kind": "dropoff", "address": "Labone"}])
        self.assertEqual(response.status_code, 200, response.data)
        stops = [(stop["address"], stop["lat"]) for stop in response.data["stops"]]
        self.assertEqual(stops, [("Makola", None), ("Labone", None)])
        self.errand.refresh_from_db()
        self.assertEqual((self.errand.dropoff_address, self.errand.dropoff_lat), ("Labone", None))
        self.assertEqual(StaffAction.objects.get().text, "Stops: Makola, then Labone")
        same = self.edit(stops=[{"kind": "pickup", "address": "Makola"}, {"kind": "dropoff", "address": "Labone"}])
        self.assertEqual((same.status_code, StaffAction.objects.count()), (200, 1))
        self.assertEqual(self.edit(stops=[]).status_code, 400)

    def test_nothing_changes_once_it_is_delivered(self):
        for status in ("delivered", "completed", "disputed", "cancelled", "refunded"):
            Errand.objects.filter(pk=self.errand.pk).update(status=status)
            self.assertEqual(self.edit(title="Too late", price_pesewas=6000).status_code, 409, status)
        self.assertEqual(balance(self.customer), 5000)

    def resolve(self, **body):
        errand_services.accept(self.errand.pk, self.runner)
        errand_services.start(self.errand.pk, self.runner)
        dispute = dispute_services.open_dispute(self.errand.pk, self.customer, "damaged", "Half of it is wet")
        return dispute, self.client.post(f"{API}/admin/disputes/{dispute.pk}/resolve/", body, format="json")

    def test_a_split_shares_out_the_whole_price(self):
        dispute, response = self.resolve(resolution="split", refund_pesewas=1999, note="Half was fine")
        self.assertEqual((response.status_code, response.data["status"]), (200, "completed"), response.data)
        # The runner is paid for GHS 30.01, and the fee is taken on that part only.
        paid = balance(self.runner), balance(kind=Wallet.Kind.PLATFORM), balance(self.customer) - 5000
        self.assertEqual(paid, (2551, 450, 1999))
        self.assertEqual(sum(paid), 5000)
        assert_escrow_matches(self)
        self.assertEqual(response.data["dispute"]["refund_pesewas"], 1999)
        for person in (self.customer, self.runner):
            told = Notification.objects.filter(user=person, kind="dispute_resolved").get().body
            self.assertIn("GHS 19.99 went back to the customer and the runner was paid GHS 25.51", told)
        again = self.client.post(
            f"{API}/admin/disputes/{dispute.pk}/resolve/", {"resolution": "split", "refund_pesewas": 1}, format="json"
        )
        self.assertEqual((again.status_code, balance(self.runner)), (409, 2551))

    def test_a_split_leaves_something_for_both(self):
        dispute, whole = self.resolve(resolution="split", refund_pesewas=5000)
        url = f"{API}/admin/disputes/{dispute.pk}/resolve/"
        none = self.client.post(url, {"resolution": "split"}, format="json")
        zero = self.client.post(url, {"resolution": "split", "refund_pesewas": 0}, format="json")
        odd = self.client.post(url, {"resolution": "refund_customer", "refund_pesewas": 100}, format="json")
        self.assertEqual({r.status_code for r in (whole, none, zero, odd)}, {400})
        self.assertEqual({r.data["error"]["details"][0]["field"] for r in (whole, none, zero, odd)}, {"refund_pesewas"})
        dispute.refresh_from_db()
        self.assertEqual((dispute.status, balance(self.runner)), ("open", 0))
        assert_escrow_matches(self)


class PauseTests(APITestCase):
    def test_no_new_errands_while_the_ones_posted_carry_on(self):
        customer = make_user("customer@example.test", balance_pesewas=20000)
        runner = make_user("runner@example.test", User.UserType.AGENT)
        owner = make_user("owner@example.test", is_staff=True, is_superuser=True)
        body = {
            "title": "Buy rice", "errand_type": "shopping", "dropoff_address": "Osu", "price_pesewas": 5000,
            "client_request_id": str(uuid.uuid4()),
        }
        self.client.force_authenticate(customer)
        posted = self.client.post(f"{API}/errands/", body, format="json").data
        self.assertIsNone(self.client.get(f"{API}/wallet/").data["errands_paused"])

        self.client.force_authenticate(owner)
        self.assertIsNone(self.client.get(f"{API}/admin/me/").data["errands_paused"])
        rules = self.client.get(f"{API}/admin/settings/").data["rules"]
        paused = {**rules, "accepting_errands": False, "pause_note": "We are back at 6 am."}
        self.assertEqual(self.client.post(f"{API}/admin/settings/", paused, format="json").status_code, 201)
        says = "Tsumi isn't taking new errands right now. We are back at 6 am."
        self.assertEqual(self.client.get(f"{API}/admin/me/").data["errands_paused"], says)
        for_them = self.client.post(
            f"{API}/admin/errands/", {**body, "customer": str(customer.pk), "client_request_id": str(uuid.uuid4())},
            format="json",
        )
        self.assertEqual((for_them.status_code, for_them.data["error"]["message"]), (409, says))

        self.client.force_authenticate(customer)
        self.assertEqual(self.client.get(f"{API}/wallet/").data["errands_paused"], says)
        new = self.client.post(f"{API}/errands/", {**body, "client_request_id": str(uuid.uuid4())}, format="json")
        self.assertEqual((new.status_code, new.data["error"]["message"]), (409, says))
        # The answer to the first request was lost and the phone asks again.
        retry = self.client.post(f"{API}/errands/", body, format="json")
        self.assertEqual((retry.status_code, retry.data["id"]), (200, posted["id"]))
        self.assertEqual(balance(customer), 15000)
        self.client.force_authenticate(runner)
        self.assertEqual(self.client.post(f"{API}/errands/{posted['id']}/accept/").status_code, 200)

        self.client.force_authenticate(owner)
        forgot = {key: value for key, value in paused.items() if key != "accepting_errands"}
        self.assertEqual(
            self.client.post(f"{API}/admin/settings/", {**forgot, "version": 1}, format="json").status_code, 400
        )


class SettingsTests(APITestCase):
    def setUp(self):
        self.owner = make_user("owner@example.test", is_staff=True, is_superuser=True)
        self.customer = make_user("customer@example.test", balance_pesewas=100000)
        self.client.force_authenticate(self.owner)

    def save(self, **changes):
        body = {**self.client.get(f"{API}/admin/settings/").data["rules"], **changes}
        return self.client.post(f"{API}/admin/settings/", body, format="json")

    def post_errand(self, price):
        self.client.force_authenticate(self.customer)
        body = {"title": "Buy rice", "errand_type": "shopping", "dropoff_address": "Osu", "price_pesewas": price}
        response = self.client.post(f"{API}/errands/", body, format="json")
        self.client.force_authenticate(self.owner)
        return response

    def test_a_new_fee_counts_from_the_next_errand(self):
        before = self.post_errand(10000).data
        self.assertEqual(self.client.get(f"{API}/stats/").data["commission_bps"], 1500)
        saved = self.save(commission_bps=1000)
        self.assertEqual(saved.status_code, 201, saved.data)
        self.assertEqual(self.client.get(f"{API}/stats/").data["commission_bps"], 1000)
        after = self.post_errand(10000).data
        self.assertEqual((before["commission_pesewas"], after["commission_pesewas"]), (1500, 1000))
        self.assertEqual(self.client.get(f"{API}/admin/errands/{before['id']}/").data["commission_pesewas"], 1500)

    def test_limits_are_the_ones_the_api_enforces_and_shows(self):
        self.save(
            min_errand_price_pesewas=2000, max_errand_price_pesewas=3000, min_deposit_pesewas=700,
            max_deposit_pesewas=800, min_withdrawal_pesewas=900,
        )
        self.assertEqual([self.post_errand(price).status_code for price in (1999, 2000, 3000, 3001)], [400, 201, 201, 400])
        self.client.force_authenticate(self.customer)
        wallet = self.client.get(f"{API}/wallet/").data
        self.assertEqual(
            (wallet["min_deposit_pesewas"], wallet["max_deposit_pesewas"], wallet["min_withdrawal_pesewas"]),
            (700, 800, 900),
        )
        for amount in (699, 801):
            response = self.client.post(f"{API}/wallet/deposits/", {"amount_pesewas": amount}, format="json")
            self.assertEqual(response.status_code, 400)
            # The apps show this line as it is.
            self.assertEqual(response.data["error"]["message"], "Amount: Top up between GHS 7.00 and GHS 8.00.")
        body = {"amount_pesewas": 899, "network": "mtn", "momo_number": "0241234567"}
        response = self.client.post(f"{API}/wallet/withdrawals/", body, format="json")
        self.assertIn("GHS 9.00", response.data["error"]["details"][0]["issue"])

    def test_changes_are_kept_with_who_made_them(self):
        self.save(commission_bps=1000)
        self.save(commission_bps=1200)
        data = self.client.get(f"{API}/admin/settings/").data
        self.assertEqual([(r["version"], r["commission_bps"]) for r in data["history"]], [(2, 1200), (1, 1000)])
        self.assertEqual(data["rules"]["changed_by_email"], self.owner.email)
        self.assertEqual(set(data["services"]), {"payments", "email", "calls", "files"})
        self.assertTrue(all(type(value) is bool for value in data["services"].values()))

    def test_the_second_of_two_owners_is_asked_to_refresh(self):
        opened = self.client.get(f"{API}/admin/settings/").data["rules"]
        self.assertEqual(self.save(commission_bps=1000).status_code, 201)
        stale = self.client.post(f"{API}/admin/settings/", {**opened, "commission_bps": 2000}, format="json")
        self.assertEqual(stale.status_code, 409)
        # Both read version 0 before either had written version 1.
        with mock.patch("apps.admin.settings_views.current_rules", return_value=Rules(version=0)):
            late = self.client.post(f"{API}/admin/settings/", {**opened, "commission_bps": 2000}, format="json")
        self.assertEqual(late.status_code, 409)
        self.assertEqual(list(Rules.objects.values_list("commission_bps", flat=True)), [1000])

    def test_nonsense_is_refused(self):
        for changes, field in (
            ({"commission_bps": 5001}, "commission_bps"),
            ({"commission_bps": -1}, "commission_bps"),
            ({"min_errand_price_pesewas": 0}, "min_errand_price_pesewas"),
            ({"min_errand_price_pesewas": 10, "max_errand_price_pesewas": 9}, "min_errand_price_pesewas"),
            ({"min_deposit_pesewas": 10, "max_deposit_pesewas": 9}, "min_deposit_pesewas"),
            ({"max_active_errands": 0}, "max_active_errands"),
            ({"commission_bps": ""}, "commission_bps"),
        ):
            response = self.save(**changes)
            self.assertEqual(response.status_code, 400, changes)
            self.assertEqual(response.data["error"]["details"][0]["field"], field)
        self.assertEqual(self.client.post(f"{API}/admin/settings/", [1], format="json").status_code, 400)
        self.assertFalse(Rules.objects.exists())


class AdminKycAndSuspensionTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin@example.test", is_staff=True, is_superuser=True)
        self.agent = make_user("runner@example.test", User.UserType.AGENT, kyc=AgentProfile.KycStatus.PENDING)
        TrustBadge.objects.create(code="verified-id", name="Verified ID", description="x", requires_kyc=True)
        self.client.force_authenticate(self.admin)

    def test_reject_requires_reason(self):
        response = self.client.post(f"{API}/admin/users/{self.agent.id}/kyc/", {"decision": "reject"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error"]["details"][0]["field"], "reason")

    def test_approve_awards_verified_badge_and_only_once(self):
        url = f"{API}/admin/users/{self.agent.id}/kyc/"
        response = self.client.post(url, {"decision": "approve"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["agent_profile"]["kyc_status"], "approved")
        self.assertTrue(UserBadge.objects.filter(user=self.agent, badge__code="verified-id").exists())
        self.assertEqual(self.client.post(url, {"decision": "approve"}, format="json").status_code, 400)

    def test_a_badge_is_given_and_taken_back(self):
        url = f"{API}/admin/users/{self.agent.id}/badges/verified-id/"
        for call, has_it in ((self.client.post, True), (self.client.delete, False)):
            # The admin app reads a body from every answer that isn't a 204.
            self.assertEqual(call(url).status_code, 204)
            self.assertEqual(UserBadge.objects.filter(user=self.agent).exists(), has_it)

    def test_suspended_user_cannot_log_in(self):
        self.assertEqual(self.client.post(f"{API}/admin/users/{self.agent.id}/suspend/").status_code, 200)
        self.client.force_authenticate(None)
        response = self.client.post(
            f"{API}/auth/login/", {"email": "runner@example.test", "password": "Str0ng-pass!"}, format="json"
        )
        self.assertEqual(response.status_code, 401)
        self.assertIn("suspended", response.data["error"]["message"])

    def test_admin_cannot_suspend_self(self):
        self.assertEqual(self.client.post(f"{API}/admin/users/{self.admin.id}/suspend/").status_code, 403)

    def test_waiting_ids_are_counted(self):
        self.assertEqual(self.client.get(f"{API}/admin/me/").data["waiting"]["runners"], 1)


class AuthTests(APITestCase):
    def test_register_login_and_me(self):
        response = self.client.post(
            f"{API}/auth/register/",
            {
                "email": "New@Example.test",
                "password": "Str0ng-pass!",
                "first_name": "Ama",
                "last_name": "Mensah",
                "phone_number": "0241234567",
                "user_type": "agent",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["user"]["email"], "new@example.test")
        self.assertEqual(response.data["user"]["phone_number"], "+233241234567")
        self.assertEqual(response.data["user"]["agent_profile"]["kyc_status"], "not_submitted")
        login = self.client.post(
            f"{API}/auth/login/", {"email": "new@example.test", "password": "Str0ng-pass!"}, format="json"
        )
        self.assertEqual(login.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.data['access']}")
        self.assertEqual(self.client.get(f"{API}/auth/user/").data["first_name"], "Ama")

    def test_duplicate_email_rejected(self):
        make_user("taken@example.test")
        response = self.client.post(
            f"{API}/auth/register/",
            {"email": "taken@example.test", "password": "Str0ng-pass!", "first_name": "A", "last_name": "B"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error"]["details"][0]["field"], "email")

    def test_wrong_password(self):
        make_user("who@example.test")
        response = self.client.post(
            f"{API}/auth/login/", {"email": "who@example.test", "password": "nope"}, format="json"
        )
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data["error"]["code"], "invalid_credentials")
