from datetime import timedelta
from unittest.mock import patch

from django.contrib.gis.geos import MultiPolygon, Polygon
from django.core.cache import cache
from django.test import SimpleTestCase
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.errand.models import Errand, Rating
from apps.errand.pricing import split_commission
from apps.errand.tests import API, make_user
from apps.geo.models import ServiceArea
from apps.stats.services import PUBLIC_MINIMUMS, platform_totals, public_figure
from apps.User.models import AgentProfile, User


class PublicFigureTests(SimpleTestCase):
    def test_rounds_down_to_two_leading_digits(self):
        for value, shown in ((100, 100), (109, 100), (199, 190), (1287, 1200), (10_999, 10_000), (999_999, 990_000)):
            self.assertEqual(public_figure(value, 1), shown)
            self.assertLessEqual(public_figure(value, 1), value)

    def test_small_values(self):
        self.assertIsNone(public_figure(0, 20))
        self.assertIsNone(public_figure(19, 20))
        self.assertEqual(public_figure(20, 20), 20)
        self.assertEqual(public_figure(7, 1), 7)


class StatsTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.customer = make_user("customer@example.test")
        self.runner = make_user("runner@example.test", User.UserType.AGENT)

    def errand(self, status, price=999, completed_at=None, runner=None):
        commission, payout = split_commission(price, 1500)
        return Errand.objects.create(
            customer=self.customer, agent=runner or self.runner, title="t", errand_type="delivery",
            price_pesewas=price, commission_bps=1500, commission_pesewas=commission,
            agent_payout_pesewas=payout, status=status, completed_at=completed_at,
        )

    def test_empty_platform(self):
        response = self.client.get(f"{API}/stats/")
        self.assertEqual(response.status_code, 200)
        as_of = response.data.pop("as_of")
        self.assertLess(timezone.now() - as_of, timedelta(minutes=1))
        self.assertEqual(
            response.data,
            {
                "completed_errands": None,
                "active_runners": None,
                "earned_by_runners_pesewas": None,
                "avg_rating_centi": None,
                "cities": [],
                "commission_bps": 1500,
            },
        )

    def test_totals_count_only_completed_errands_and_runner_payouts(self):
        now = timezone.now()
        other = make_user("other@example.test", User.UserType.AGENT, kyc=AgentProfile.KycStatus.PENDING)
        done = [
            self.errand("completed", completed_at=now),
            self.errand("completed", completed_at=now),
            self.errand("completed", completed_at=now - timedelta(days=31), runner=other),
        ]
        for status in ("open", "accepted", "in_progress", "delivered", "disputed", "cancelled", "refunded"):
            self.errand(status)
        for errand, stars in zip(done, (5, 5, 4)):
            Rating.objects.create(errand=errand, rater=self.customer, ratee=errand.agent, stars=stars)
        with self.assertNumQueries(3):
            totals = platform_totals()
        self.assertEqual(
            totals,
            {
                "completed_errands": 3,
                "earned_by_runners_pesewas": 3 * 850,
                "active_runners": 1,
                "verified_runners": 1,
                "avg_rating_centi": 466,
                "ratings_count": 3,
            },
        )

    def test_public_figures_are_rounded_and_need_no_sign_in(self):
        exact = {
            "completed_errands": 1287,
            "earned_by_runners_pesewas": 5_349_999,
            "active_runners": PUBLIC_MINIMUMS["active_runners"] - 1,
            "verified_runners": 40,
            "avg_rating_centi": 487,
            "ratings_count": 50,
        }
        square = MultiPolygon(Polygon(((0, 5), (0, 6), (1, 6), (1, 5), (0, 5))))
        for name, kind, status in (
            ("Accra", "city", "active"), ("Tema", "city", "inactive"),
            ("Osu", "zone", "active"), ("Wa", "city", "no_service"),
        ):
            ServiceArea.objects.create(name=name, kind=kind, status=status, boundary=square)
        with patch("apps.stats.services.platform_totals", return_value=exact) as totals:
            first = self.client.get(f"{API}/stats/", HTTP_AUTHORIZATION="Bearer expired")
            self.client.get(f"{API}/stats/")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.data["completed_errands"], 1200)
        self.assertEqual(first.data["earned_by_runners_pesewas"], 5_300_000)
        self.assertIsNone(first.data["active_runners"])
        self.assertEqual(first.data["avg_rating_centi"], 480)
        self.assertEqual(first.data["cities"], ["Accra"])
        self.assertNotIn("verified_runners", first.data)
        totals.assert_called_once()  # the second visitor is served from the cache

    def test_admin_sees_exact_totals(self):
        self.errand("completed", completed_at=timezone.now())
        self.client.force_authenticate(make_user("admin@example.test", is_staff=True, is_superuser=True))
        all_time = self.client.get(f"{API}/admin/stats/").data["money"]["all_time"]
        self.assertEqual(all_time["completed_errands"], 1)
        self.assertEqual(all_time["earned_by_runners_pesewas"], 850)
        self.assertIsNone(all_time["avg_rating_centi"])

    def test_read_only(self):
        self.assertEqual(self.client.post(f"{API}/stats/").status_code, 405)
