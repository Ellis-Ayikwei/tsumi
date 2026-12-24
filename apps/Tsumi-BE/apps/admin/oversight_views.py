"""Admin API: looking across the whole marketplace. Search, reports, reviews, and what staff did."""

import uuid
from datetime import timedelta

from django.db import transaction
from django.db.models import Aggregate, Avg, Case, Count, DateField, DurationField, F, IntegerField, Q, Sum, When
from django.db.models.functions import Trunc
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.errand.models import Errand, Rating
from apps.errand.services import ACTIVE_AGENT_STATUSES
from apps.trust.services import evaluate_badges
from apps.User.access import access_of, can, staff_can
from apps.User.models import ACCOUNT_STATES, User
from apps.wallet.models import Deposit, Withdrawal

from .lists import Downloadable, day_param, id_param, in_days, matching_payouts, matching_people
from .models import StaffAction, record
from .serializers import (
    AdminDepositSerializer,
    AdminErrandSerializer,
    AdminUserRefSerializer,
    AdminWithdrawalSerializer,
    ReasonSerializer,
    ReviewSerializer,
    StaffActionSerializer,
)

Action = StaffAction.Action
S = Errand.Status


# Search ------------------------------------------------------------------------

# Of each kind. Whoever needs more searches the list itself.
FOUND_AT_MOST = 5


@api_view(["GET"])
@permission_classes([permissions.IsAdminUser])
def search(request):
    """GET /admin/search/?q= - whatever a caller gives: a name, a phone number, an email, an
    errand's title or a payment reference. A part is null for staff who can't open its area."""
    q = request.query_params.get("q", "").strip()
    if len(q) < 2:
        raise ValidationError({"q": "Type at least 2 characters."})
    people = errands = topups = withdrawals = None
    if can(request.user, "see", "users"):
        people = User.objects.filter(matching_people(q)).exclude(ACCOUNT_STATES["deleted"])
        people = people.order_by("-is_active", "first_name", "last_name")
    if can(request.user, "see", "errands"):
        wanted = Q(title__icontains=q) | matching_people(q, "customer__") | matching_people(q, "agent__")
        try:
            wanted |= Q(pk=uuid.UUID(q))
        except ValueError:
            pass
        running = Case(When(status__in=(S.OPEN, S.DISPUTED, *ACTIVE_AGENT_STATUSES), then=0), default=1)
        errands = (
            Errand.objects.filter(wanted)
            .select_related("customer", "agent", "escrow")
            .prefetch_related("stops")
            .order_by(running, "-created_at")
        )
    if can(request.user, "see", "money"):
        topups = Deposit.objects.filter(reference__icontains=q).select_related("wallet__user")
        withdrawals = Withdrawal.objects.filter(matching_payouts(q)).select_related("wallet__user", "reviewed_by")
    return Response(
        {
            name: None if rows is None else serializer(rows[:FOUND_AT_MOST], many=True).data
            for name, rows, serializer in (
                ("people", people, AdminUserRefSerializer),
                ("errands", errands, AdminErrandSerializer),
                ("topups", topups, AdminDepositSerializer),
                ("withdrawals", withdrawals, AdminWithdrawalSerializer),
            )
        }
    )


# What staff did ------------------------------------------------------------------


class StaffActionListView(generics.ListAPIView):
    """GET /admin/activity/?staff=&user=&errand=&area= - owners read everything, other staff
    what was done in the areas they can open."""

    serializer_class = StaffActionSerializer
    permission_classes = [permissions.IsAdminUser]

    def get_queryset(self):
        rows = StaffAction.objects.select_related("staff", "user", "errand")
        if not self.request.user.is_superuser:
            rows = rows.filter(area__in=access_of(self.request.user))
        params = self.request.query_params
        for name in ("staff", "user", "errand"):
            if value := id_param(params, name):
                rows = rows.filter(**{name: value})
        if area := params.get("area"):
            rows = rows.filter(area=area)
        return rows


# Reviews -------------------------------------------------------------------------


class ReviewListView(Downloadable, generics.ListAPIView):
    """GET /admin/reviews/?q=&stars=1,2&user=&removed=1 - `user` is whoever wrote or got it."""

    serializer_class = ReviewSerializer
    permission_classes = [staff_can("users")]
    area, download_name = "users", "reviews"
    columns = {
        "Given": lambda r: r.created_at,
        "Stars": lambda r: r.stars,
        "Comment": lambda r: r.comment,
        "Runner": lambda r: r.ratee.get_full_name(),
        "Customer": lambda r: r.rater.get_full_name(),
        "Errand": lambda r: r.errand.title,
    }

    def get_queryset(self):
        params = self.request.query_params
        rows = Rating.everything.filter(removed_at__isnull=not params.get("removed"))
        if stars := params.get("stars"):
            rows = rows.filter(stars__in=[n for n in stars.split(",") if n.isdigit()])
        if user_id := id_param(params, "user"):
            rows = rows.filter(Q(ratee_id=user_id) | Q(rater_id=user_id))
        if q := params.get("q", "").strip():
            rows = rows.filter(
                Q(comment__icontains=q) | matching_people(q, "ratee__") | matching_people(q, "rater__")
            )
        return rows.select_related("rater", "ratee", "errand").order_by("-created_at")


@api_view(["POST"])
@permission_classes([staff_can("users")])
def review_act(request, pk, remove):
    """Take an abusive review out, or put it back. A removed one no longer counts in the runner's rating."""
    serializer = ReasonSerializer(data=request.data)
    if remove:
        serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        review = get_object_or_404(Rating.everything.select_for_update(of=("self",)).select_related("ratee"), pk=pk)
        if (review.removed_at is None) == remove:
            review.removed_at = timezone.now() if remove else None
            review.save(update_fields=["removed_at", "updated_at"])
            record(
                request.user, "users", Action.REVIEW_REMOVED if remove else Action.REVIEW_RESTORED,
                user_id=review.ratee_id, errand_id=review.errand_id,
                text=serializer.validated_data["reason"] if remove else "",
            )
            evaluate_badges(review.ratee)
    return Response(ReviewSerializer(review).data)


# Reports -------------------------------------------------------------------------


class Median(Aggregate):
    function = "percentile_cont"
    template = "%(function)s(0.5) WITHIN GROUP (ORDER BY %(expressions)s)"


def _figures(viewer):
    """What a report counts: name -> (rows, the moment that puts a row on a day, what to add up)."""
    done = Errand.objects.filter(status=S.COMPLETED)
    count = Count("pk")
    by_area = {
        "errands": {
            "posted": (Errand.objects.all(), "created_at", count),
            "completed": (done, "completed_at", count),
            # Cancelled, or refunded after a dispute.
            "cancelled": (Errand.objects.filter(status__in=(S.CANCELLED, S.REFUNDED)), "cancelled_at", count),
        },
        "money": {
            "sales_pesewas": (done, "completed_at", Sum("price_pesewas")),
            "fees_pesewas": (done, "completed_at", Sum("commission_pesewas")),
            "topups_pesewas": (
                Deposit.objects.filter(status=Deposit.Status.SUCCEEDED), "paid_at", Sum("amount_pesewas")
            ),
            "withdrawals_pesewas": (
                Withdrawal.objects.filter(status=Withdrawal.Status.PAID), "reviewed_at", Sum("amount_pesewas")
            ),
        },
        "users": {
            "new_customers": (User.objects.filter(user_type=User.UserType.CUSTOMER), "date_joined", count),
            "new_runners": (User.objects.filter(user_type=User.UserType.AGENT), "date_joined", count),
        },
    }
    seen = [figures for area, figures in by_area.items() if can(viewer, "see", area)]
    return {name: figure for figures in seen for name, figure in figures.items()}


def _steps(first, last, step):
    """The first day of every day, week or month between two days."""
    day = {
        "day": first,
        "week": first - timedelta(days=first.weekday()),
        "month": first.replace(day=1),
    }[step]
    while day <= last:
        yield day
        day += timedelta(days={"day": 1, "week": 7, "month": 32}[step])
        if step == "month":
            day = day.replace(day=1)


@api_view(["GET"])
@permission_classes([permissions.IsAdminUser])
def report(request):
    """GET /admin/report/?from=2026-12-01&to=2026-12-31 - each figure day by day (by week or
    month when the period is long), its total, and the total of the same number of days before.
    Without dates it is the last 30 days. Figures the viewer can't open are left out."""
    last = day_param(request.query_params, "to") or timezone.now().date()
    first = day_param(request.query_params, "from") or last - timedelta(days=29)
    days = (last - first).days + 1
    if not 1 <= days <= 731:
        raise ValidationError({"from": "Choose a first day before the last one, at most two years apart."})
    figures = _figures(request.user)
    if not figures:
        raise PermissionDenied(staff_can("errands").message)

    step = "day" if days <= 31 else "week" if days <= 186 else "month"
    steps = list(_steps(first, last, step))
    data = {}
    for name, (rows, moment, total) in figures.items():
        by_step = dict(
            in_days(rows, moment, first, last)
            .order_by()
            .values(at=Trunc(moment, step, output_field=DateField()))
            .annotate(n=total)
            .values_list("at", "n")
        )
        series = [by_step.get(at, 0) for at in steps]
        before = in_days(rows, moment, first - timedelta(days=days), first - timedelta(days=1)).aggregate(n=total)["n"]
        data[name] = {"series": series, "total": sum(series), "before": before or 0}

    answer = {"from": first, "to": last, "step": step, "steps": steps, "figures": data}
    done = in_days(Errand.objects.filter(status=S.COMPLETED), "completed_at", first, last)
    if can(request.user, "see", "errands"):
        waited = Median(F("accepted_at") - F("created_at"), output_field=DurationField())
        worked = Median(F("delivered_at") - F("accepted_at"), output_field=DurationField())
        # Those wanted at a later time say nothing about how fast a runner is found.
        speed = done.filter(scheduled_for=None).aggregate(waited=waited, worked=worked)
        answer["minutes"] = {
            name: None if span is None else round(span.total_seconds() / 60) for name, span in speed.items()
        }
        posted = in_days(Errand.objects.order_by(), "created_at", first, last)
        answer["by_type"] = dict(posted.values_list("errand_type").annotate(n=Count("pk")))
        ratings = in_days(Rating.objects.order_by(), "created_at", first, last)
        answer["reviews"] = ratings.aggregate(
            count=Count("pk"), avg_centi=Avg(F("stars") * 100, output_field=IntegerField())
        )
    if can(request.user, "see", "money") and can(request.user, "see", "users"):
        for name, who, amount in (
            ("top_runners", "agent", "agent_payout_pesewas"), ("top_customers", "customer", "price_pesewas")
        ):
            rows = done.order_by().values(who).annotate(errands=Count("pk"), amount_pesewas=Sum(amount))
            rows = list(rows.order_by("-amount_pesewas", who)[:10])
            people = User.objects.in_bulk([row[who] for row in rows])
            answer[name] = [
                {"user": AdminUserRefSerializer(people[row[who]]).data, "errands": row["errands"],
                 "amount_pesewas": row["amount_pesewas"]}
                for row in rows
            ]
    return Response(answer)
