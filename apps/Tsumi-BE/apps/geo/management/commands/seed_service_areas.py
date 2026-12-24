import json
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.geo.models import ServiceArea
from apps.geo.services import import_features

# Where the shapes come from and how they were made: data/README.md
AREAS = Path(__file__).resolve().parents[2] / "data" / "ghana_areas.geojson"


class Command(BaseCommand):
    help = (
        "Add Ghana's 16 regions and main towns as service areas. New areas start inactive, and an "
        "area that already exists is left exactly as it is. Safe to run repeatedly."
    )

    @transaction.atomic
    def handle(self, *args, **options):
        features = json.loads(AREAS.read_text(encoding="utf-8"))["features"]
        for kind in (ServiceArea.Kind.REGION, ServiceArea.Kind.CITY):
            ours = [f for f in features if f["properties"]["kind"] == kind]
            taken = set(ServiceArea.objects.filter(kind=kind).values_list("name", flat=True))
            missing = [f for f in ours if f["properties"]["name"] not in taken]
            if missing:
                import_features({"type": "FeatureCollection", "features": missing}, kind)
            self.stdout.write(f"{kind.label}: {len(missing)} added, {len(ours) - len(missing)} already there")
        self.stdout.write("New areas are inactive. Switch them on in the admin, under Service areas.")
