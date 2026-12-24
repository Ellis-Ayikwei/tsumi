"""Service area tests. Need PostGIS (see backend/test_settings.py)."""

from io import StringIO
from unittest.mock import patch

from django.contrib.gis.geos import Point
from django.core.management import call_command
from django.db import IntegrityError
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APITestCase

from apps.admin.models import StaffAction
from apps.errand.models import Errand
from apps.errand.tests import API, balance, make_user
from apps.geo.models import ServiceArea
from apps.geo.services import boundary_from_geojson, coverage, import_features, is_served

S = ServiceArea.Status


def square(west, south, east, north):
    return {"type": "Polygon", "coordinates": [[[west, south], [east, south], [east, north], [west, north], [west, south]]]}


ACCRA = square(-0.30, 5.50, -0.05, 5.70)
OSU = (5.556, -0.182)  # inside ACCRA
KUMASI = (6.688, -1.624)  # outside ACCRA


class CoverageRuleTests(SimpleTestCase):
    def test_truth_table(self):
        self.assertTrue(is_served(set(), any_active_area=False))  # nothing configured yet: open
        self.assertFalse(is_served(set(), any_active_area=True))  # outside every active area
        self.assertTrue(is_served({S.ACTIVE}, any_active_area=True))
        self.assertFalse(is_served({S.ACTIVE, S.NO_SERVICE}, any_active_area=True))  # carve-out wins
        self.assertFalse(is_served({S.NO_SERVICE}, any_active_area=False))


class ServiceAreaAdminTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin@example.test", is_staff=True, is_superuser=True)
        self.client.force_authenticate(self.admin)

    def create(self, **body):
        return self.client.post(f"{API}/admin/service-areas/", body, format="json")

    def check(self, point):
        return self.client.get(f"{API}/admin/service-areas/check/", {"lat": point[0], "lng": point[1]}).data

    def test_changes_are_on_the_staff_record(self):
        area = self.create(name="Greater Accra", kind="region", status="active", boundary=ACCRA).data
        self.assertEqual(self.create(name="Greater Accra", kind="region", boundary=ACCRA).status_code, 409)
        features = [{"type": "Feature", "properties": {"name": "Ashanti"}, "geometry": ACCRA}]
        body = {"kind": "region", "features": {"type": "FeatureCollection", "features": features}}
        self.assertEqual(
            self.client.post(f"{API}/admin/service-areas/import/", body, format="json").status_code, 200
        )
        self.client.delete(f"{API}/admin/service-areas/{area['id']}/")
        self.assertEqual(
            list(StaffAction.objects.order_by("created_at").values_list("action", "text")),
            [
                ("area_saved", "Greater Accra, active"),
                ("areas_imported", "1 new, 0 already there"),
                ("area_removed", "Greater Accra"),
            ],
        )

    def test_non_staff_forbidden(self):
        self.client.force_authenticate(make_user("plain@example.test"))
        self.assertEqual(self.client.get(f"{API}/admin/service-areas/").status_code, 403)

    def test_geojson_area_returns_geometry_and_governs_coverage(self):
        response = self.create(name="Greater Accra", kind="region", status="active", boundary=ACCRA)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["geometry"]["type"], "MultiPolygon")
        self.assertTrue(self.check(OSU)["served"])
        outside = self.check(KUMASI)
        self.assertFalse(outside["served"])
        self.assertIn("doesn't serve this spot", outside["message"])

    def test_no_service_zone_carves_out_of_active_area_with_its_note(self):
        self.create(name="Greater Accra", kind="region", status="active", boundary=ACCRA)
        response = self.create(
            name="Osu", kind="zone", status="no_service", note="Roads closed for the festival.",
            circle={"lat": OSU[0], "lng": OSU[1], "radius_km": 1},
        )
        self.assertEqual(response.status_code, 201, response.data)
        result = self.check(OSU)
        self.assertFalse(result["served"])
        self.assertEqual(result["message"], "Tsumi isn't running errands in Osu right now. Roads closed for the festival.")

    def test_inactive_areas_change_nothing(self):
        self.create(name="Greater Accra", kind="region", status="inactive", boundary=ACCRA)
        self.assertTrue(self.check(KUMASI)["served"])

    def test_bad_shapes_rejected_with_the_reason(self):
        swapped = square(5.50, -0.30, 5.70, 200)  # latitude out of range
        self.assertEqual(self.create(name="A", kind="zone", boundary=swapped).data["error"]["details"][0]["field"], "boundary")
        bowtie = {"type": "Polygon", "coordinates": [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]]}
        response = self.create(name="B", kind="zone", boundary=bowtie)
        self.assertEqual(response.status_code, 400)
        self.assertIn("isn't valid", response.data["error"]["message"])
        self.assertEqual(self.create(name="C", kind="zone").status_code, 400)  # no shape at all
        self.assertEqual(ServiceArea.objects.count(), 0)

    def test_duplicate_name_is_conflict(self):
        self.create(name="Tema", kind="city", boundary=ACCRA)
        self.assertEqual(self.create(name="Tema", kind="city", boundary=ACCRA).status_code, 409)
        self.assertEqual(self.create(name="Tema", kind="zone", boundary=ACCRA).status_code, 201)

    def test_patch_status_and_delete(self):
        area_id = self.create(name="Tema", kind="city", boundary=ACCRA).data["id"]
        url = f"{API}/admin/service-areas/{area_id}/"
        response = self.client.patch(url, {"status": "no_service"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["status"], "no_service")
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertFalse(ServiceArea.objects.exists())

    def test_import_creates_inactive_and_reimport_keeps_status(self):
        collection = {
            "type": "FeatureCollection",
            "features": [
                {"type": "Feature", "properties": {"shapeName": "Greater Accra"}, "geometry": ACCRA},
                {"type": "Feature", "properties": {"ADM1_EN": "Ashanti"}, "geometry": square(-2.2, 6.0, -1.0, 7.5)},
            ],
        }
        url = f"{API}/admin/service-areas/import/"
        response = self.client.post(url, {"kind": "region", "features": collection}, format="json")
        self.assertEqual(response.data, {"created": 2, "updated": 0})
        self.assertEqual(set(ServiceArea.objects.values_list("status", flat=True)), {S.INACTIVE})
        ServiceArea.objects.filter(name="Ashanti").update(status=S.ACTIVE)
        response = self.client.post(url, {"kind": "region", "features": collection}, format="json")
        self.assertEqual(response.data, {"created": 0, "updated": 2})
        self.assertEqual(ServiceArea.objects.get(name="Ashanti").status, S.ACTIVE)

    def test_import_is_all_or_nothing(self):
        collection = {
            "type": "FeatureCollection",
            "features": [
                {"type": "Feature", "properties": {"name": "Good"}, "geometry": ACCRA},
                {"type": "Feature", "properties": {}, "geometry": ACCRA},
            ],
        }
        response = self.client.post(f"{API}/admin/service-areas/import/", {"kind": "region", "features": collection}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("Feature 2 has no name", response.data["error"]["message"])
        self.assertFalse(ServiceArea.objects.exists())


class ErrandCoverageTests(APITestCase):
    def setUp(self):
        self.customer = make_user("customer@example.test", balance_pesewas=10000)
        ServiceArea.objects.create(
            name="Greater Accra", kind="region", status=S.ACTIVE,
            boundary=boundary_from_geojson(ACCRA),
        )
        self.client.force_authenticate(self.customer)

    def post(self, **extra):
        body = {"title": "Buy medicine", "errand_type": "shopping", "price_pesewas": 3000, "dropoff_address": "Somewhere", **extra}
        return self.client.post(f"{API}/errands/", body, format="json")

    def test_pin_inside_active_area_posts(self):
        response = self.post(dropoff_lat=f"{OSU[0]:.6f}", dropoff_lng=f"{OSU[1]:.6f}")
        self.assertEqual(response.status_code, 201, response.data)

    def test_pin_outside_is_refused_and_nothing_charged(self):
        response = self.post(pickup_address="Kejetia", pickup_lat=f"{KUMASI[0]:.6f}", pickup_lng=f"{KUMASI[1]:.6f}")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error"]["details"][0]["field"], "pickup_lat")
        self.assertEqual(Errand.objects.count(), 0)
        self.assertEqual(balance(self.customer), 10000)

    def test_one_out_of_area_stop_refuses_the_whole_errand(self):
        body = {
            "title": "Two drops", "errand_type": "delivery", "price_pesewas": 3000,
            "stops": [
                {"kind": "pickup", "address": "Osu", "lat": f"{OSU[0]:.6f}", "lng": f"{OSU[1]:.6f}"},
                {"kind": "dropoff", "address": "Kejetia", "lat": f"{KUMASI[0]:.6f}", "lng": f"{KUMASI[1]:.6f}"},
            ],
        }
        response = self.client.post(f"{API}/errands/", body, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error"]["details"][0]["field"], "stops.1.lat")
        self.assertEqual(Errand.objects.count(), 0)
        self.assertEqual(balance(self.customer), 10000)

    def test_typed_address_without_pin_still_posts(self):
        self.assertEqual(self.post().status_code, 201)


class SeedTests(TestCase):
    def seed(self):
        out = StringIO()
        call_command("seed_service_areas", stdout=out)
        return out.getvalue().splitlines()[:2]

    def areas_at(self, lat, lng):
        return list(ServiceArea.objects.filter(boundary__intersects=Point(lng, lat, srid=4326)).values_list("name", flat=True))

    def test_everything_starts_switched_off_and_a_second_run_adds_nothing(self):
        self.assertEqual(self.seed(), ["Region: 16 added, 0 already there", "City or town: 41 added, 0 already there"])
        self.assertEqual(set(ServiceArea.objects.values_list("status", flat=True)), {S.INACTIVE})
        # Errands are still taken everywhere, as before.
        self.assertEqual(coverage(*KUMASI), (True, None))
        self.assertEqual(self.seed(), ["Region: 0 added, 16 already there", "City or town: 0 added, 41 already there"])
        self.assertEqual(ServiceArea.objects.count(), 57)

    def test_an_area_that_was_there_is_left_alone(self):
        mine = ServiceArea.objects.create(
            name="Accra", kind="city", status=S.ACTIVE, note="Back on Monday.", boundary=boundary_from_geojson(ACCRA)
        )
        self.assertEqual(self.seed()[1], "City or town: 40 added, 1 already there")
        after = ServiceArea.objects.get(name="Accra", kind="city")
        self.assertEqual(
            (after.pk, after.status, after.note, after.updated_at, after.boundary.equals(mine.boundary)),
            (mine.pk, S.ACTIVE, "Back on Monday.", mine.updated_at, True),
        )

    def test_known_places_are_in_the_right_areas(self):
        self.seed()
        for lat, lng, areas in (
            (*OSU, ["Accra", "Greater Accra"]),
            (5.5588, -0.1455, ["Accra", "Greater Accra"]),  # Labadi beach
            (5.6260, 0.0170, ["Tema", "Greater Accra"]),  # Tema harbour
            (*KUMASI, ["Kumasi", "Ashanti"]),
            (5.1036, -1.2413, ["Cape Coast", "Central"]),  # Cape Coast castle
            (9.4008, -0.8393, ["Tamale", "Northern"]),
            (9.0830, -1.8188, ["Damongo", "Savannah"]),
            (7.0600, -0.1100, ["Eastern"]),  # Donkorkrom, in no town's area
            (6.1300, 1.2300, []),  # Lome, in Togo
        ):
            self.assertEqual(self.areas_at(lat, lng), areas, (lat, lng))

    def test_switching_one_on_serves_that_area_only(self):
        self.seed()
        ServiceArea.objects.filter(name="Kumasi").update(status=S.ACTIVE)
        self.assertTrue(coverage(*KUMASI)[0])
        self.assertFalse(coverage(*OSU)[0])

    def test_all_or_nothing(self):
        def regions_only(features, kind):
            if kind == "city":
                raise IntegrityError("someone added the same town at this moment")
            return import_features(features, kind)

        with (
            patch("apps.geo.management.commands.seed_service_areas.import_features", regions_only),
            self.assertRaises(IntegrityError),
        ):
            self.seed()
        self.assertFalse(ServiceArea.objects.exists())
