"""Platform totals: exact for staff, rounded for the public site."""

from datetime import timedelta

from django.db.models import BigIntegerField, Count, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.errand.models import Errand, Rating
from apps.geo.models import ServiceArea
from apps.rules.models import current_rules
from apps.User.models import AgentProfile

# Below these, a figure says little and gives away exact volumes, so the public gets null.
PUBLIC_MINIMUMS = {
    "completed_errands": 100,
    "active_runners": 20,
    "earned_by_runners_pesewas": 1_000_000,  # GHS 10,000
}
PUBLIC_MIN_RATINGS = 50


def platform_totals():
    """Exact all-time totals. Only completed errands count, so refunds never do."""
    since = timezone.now() - timedelta(days=30)
    errands = Errand.objects.filter(status=Errand.Status.COMPLETED).aggregate(
        completed=Count("id"),
        earned=Coalesce(Sum("agent_payout_pesewas"), 0, output_field=BigIntegerField()),
        runners=Count("agent", distinct=True, filter=Q(completed_at__gte=since)),
    )
    ratings = Rating.objects.aggregate(stars=Sum("stars"), n=Count("id"))
    return {
        "completed_errands": errands["completed"],
        "earned_by_runners_pesewas": errands["earned"],
        # Completed at least one errand in the last 30 days.
        "active_runners": errands["runners"],
        "verified_runners": AgentProfile.objects.filter(
            kyc_status=AgentProfile.KycStatus.APPROVED, user__is_active=True
        ).count(),
        # Hundredths of a star, floored: 487 means 4.87.
        "avg_rating_centi": ratings["stars"] * 100 // ratings["n"] if ratings["n"] else None,
        "ratings_count": ratings["n"],
    }


def public_figure(value: int, minimum: int) -> int | None:
    """Round down to two leading digits (1,287 becomes 1,200), or None below the minimum.

    Always down, so "1,200+" is true whenever it is shown.
    """
    if value < minimum:
        return None
    step = 10 ** max(0, len(str(value)) - 2)
    return value // step * step


def public_stats():
    totals = platform_totals()
    rated = totals["ratings_count"] >= PUBLIC_MIN_RATINGS
    return {
        **{key: public_figure(totals[key], minimum) for key, minimum in PUBLIC_MINIMUMS.items()},
        # Floored to a tenth of a star: 487 becomes 480, shown as 4.8.
        "avg_rating_centi": totals["avg_rating_centi"] // 10 * 10 if rated else None,
        "cities": list(
            ServiceArea.objects.filter(kind=ServiceArea.Kind.CITY, status=ServiceArea.Status.ACTIVE).values_list(
                "name", flat=True
            )
        ),
        "commission_bps": current_rules().commission_bps,
        "as_of": timezone.now(),
    }
