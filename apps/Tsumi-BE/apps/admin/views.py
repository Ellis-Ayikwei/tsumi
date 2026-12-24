"""Admin API: running the marketplace. Every view needs a staff account with access to its
area (apps/User/access.py). Staff, settings and announcements are in settings_views.py."""

import logging
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import BigIntegerField, Count, F, IntegerField, OuterRef, Q, Subquery, Sum
from django.db.models.functions import Coalesce
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.chat.models import Message
from apps.chat.realtime import disconnect
from apps.dispute import services as dispute_services
from apps.dispute.models import Dispute
from apps.dispute.serializers import DisputeResolveSerializer
from apps.errand import services as errand_services
from apps.errand.models import Errand, EscrowHold, Rating
from apps.errand.serializers import CancelSerializer
from apps.notification.services import notify, send_password_link
from apps.notification.tasks import email_address_changed
from apps.rules.models import current_rules
from apps.stats.services import platform_totals
from apps.trust.models import TrustBadge, UserBadge
from apps.trust.serializers import TrustBadgeSerializer
from apps.trust.services import agent_stats, evaluate_badges
from apps.User.access import can, lock_with_actor, staff_can
from apps.User.deletion import NotYet, require_settled, start_deletion, stop_deletion
from apps.User.models import ACCOUNT_STATES, AgentProfile, User
from apps.wallet import services as wallet_services
from apps.wallet.models import Deposit, LedgerEntry, Wallet, Withdrawal
from backend.api_exceptions import Conflict, EmailNotConfigured

from .lists import Downloadable, day_param, hundredths, id_param, in_days, matching_payouts, matching_people
from .models import StaffAction, record
from .serializers import (
    AdjustmentSerializer,
    AdminDepositSerializer,
    AdminDisputeSerializer,
    AdminErrandSerializer,
    AdminEventSerializer,
    AdminLedgerEntrySerializer,
    AdminMessageSerializer,
    AdminUserSerializer,
    AdminWithdrawalSerializer,
    AssignSerializer,
    DepositCheckSerializer,
    DisputeDetailSerializer,
    ErrandEditSerializer,
    EscrowHoldSerializer,
    KycDecisionSerializer,
    MessageToUserSerializer,
    NoteSerializer,
    NoteTextSerializer,
    ReviewSerializer,
    RunnerOptionSerializer,
    StaffActionSerializer,
    StaffDisputeSerializer,
    StaffErrandSerializer,
    UserEditSerializer,
    WithdrawalDecisionSerializer,
)

logger = logging.getLogger(__name__)

Action = StaffAction.Action

# How much of a disputed chat comes with the errand: the newest lines, so a flooded chat
# can't slow the page down.
CHAT_LINES = 500


def _add_note(request, area, **about):
    serializer = NoteTextSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    note = record(request.user, area, Action.NOTE, text=serializer.validated_data["text"], **about)
    return Response(StaffActionSerializer(note).data, status=status.HTTP_201_CREATED)


def _annotated_users():
    """Users with wallet balance, how many errands they have run and are running, and
    average rating (hundredths of a star) as subqueries, so list pages stay one query."""

    def errands_as_runner(*statuses):
        counted = (
            Errand.objects.filter(agent=OuterRef("pk"), status__in=statuses)
            .order_by()
            .values("agent")
            .annotate(n=Count("id"))
            .values("n")
        )
        return Coalesce(Subquery(counted, output_field=IntegerField()), 0)

    rating = (
        Rating.objects.filter(ratee=OuterRef("pk"))
        .values("ratee")
        .annotate(centi=Sum("stars") * 100 / Count("id"))
        .values("centi")
    )
    return User.objects.select_related("agent_profile", "wallet", "deletion").annotate(
        balance_pesewas=Coalesce("wallet__balance_pesewas", 0, output_field=BigIntegerField()),
        completed_errands=errands_as_runner(Errand.Status.COMPLETED),
        active_errands=errands_as_runner(*errand_services.ACTIVE_AGENT_STATUSES),
        avg_rating_centi=Subquery(rating, output_field=IntegerField()),
    )


# Dashboard ------------------------------------------------------------------


@api_view(["GET"])
@permission_classes([permissions.IsAdminUser])
def stats(request):
    """The overview page. A part is null for staff who can't open its area."""
    since = timezone.now() - timedelta(days=30)
    errands = money = people = None
    if can(request.user, "see", "errands"):
        errands = dict(Errand.objects.order_by().values_list("status").annotate(n=Count("id")))
    if can(request.user, "see", "money"):
        balances = dict(Wallet.objects.exclude(kind=Wallet.Kind.USER).values_list("kind", "balance_pesewas"))
        money = {
            "escrow_held_pesewas": balances.get(Wallet.Kind.ESCROW, 0),
            "platform_balance_pesewas": balances.get(Wallet.Kind.PLATFORM, 0),
            "payout_clearing_pesewas": balances.get(Wallet.Kind.PAYOUT_CLEARING, 0),
            "last_30_days": Errand.objects.filter(
                status=Errand.Status.COMPLETED, completed_at__gte=since
            ).aggregate(
                completed_errands=Count("id"),
                gmv_pesewas=Coalesce(Sum("price_pesewas"), 0, output_field=BigIntegerField()),
                commission_pesewas=Coalesce(Sum("commission_pesewas"), 0, output_field=BigIntegerField()),
            ),
            "all_time": platform_totals(),
        }
    if can(request.user, "see", "users"):
        people = User.objects.exclude(ACCOUNT_STATES["deleted"]).aggregate(
            customers=Count("id", filter=Q(user_type=User.UserType.CUSTOMER)),
            agents=Count("id", filter=Q(user_type=User.UserType.AGENT)),
            suspended=Count("id", filter=ACCOUNT_STATES["suspended"]),
            leaving=Count("id", filter=ACCOUNT_STATES["leaving"]),
            new_last_30d=Count("id", filter=Q(date_joined__gte=since)),
        )
    return Response({"errands_by_status": errands, "money": money, "people": people})


# Users and agents -------------------------------------------------------------


class UserListView(Downloadable, generics.ListAPIView):
    """GET /admin/users/?q=&user_type=&state=&kyc_status=&from=&to= - days are when they joined.
    Deleted accounts only show up with state=deleted."""

    serializer_class = AdminUserSerializer
    permission_classes = [staff_can("users")]
    area, download_name = "users", "users"
    columns = {
        "Joined": lambda u: u.date_joined,
        "Name": lambda u: u.get_full_name(),
        "Email": lambda u: u.email,
        "Phone": lambda u: u.phone_number,
        "Type": lambda u: "Runner" if u.is_agent else u.get_user_type_display(),
        "Account": lambda u: "Being deleted" if u.state == "leaving" else u.state.capitalize(),
        "Verification": lambda u: u.agent_profile.get_kyc_status_display() if u.is_agent else "",
        "Errands done": lambda u: u.completed_errands if u.is_agent else "",
        "Rating": lambda u: hundredths(u.avg_rating_centi),
        "Wallet (GHS)": lambda u: hundredths(u.balance_pesewas),
        "Last sign-in": lambda u: u.last_login,
    }

    def get_queryset(self):
        params = self.request.query_params
        qs = in_days(_annotated_users(), "date_joined", day_param(params, "from"), day_param(params, "to"))
        if q := params.get("q", "").strip():
            qs = qs.filter(matching_people(q))
        if user_type := params.get("user_type"):
            qs = qs.filter(user_type=user_type)
        if wanted := ACCOUNT_STATES.get(state := params.get("state")):
            qs = qs.filter(wanted)
            if state == "leaving":
                qs = qs.order_by("deletion__due_at")
        else:
            qs = qs.exclude(ACCOUNT_STATES["deleted"])
        if kyc_status := params.get("kyc_status"):
            qs = qs.filter(agent_profile__kyc_status=kyc_status)
            # Oldest submissions first so the review queue is first-come, first-served. Nobody
            # needs to check a runner who is leaving.
            if kyc_status == AgentProfile.KycStatus.PENDING:
                qs = qs.filter(deletion=None).order_by("agent_profile__kyc_submitted_at")
        return qs


class RunnerListView(UserListView):
    """GET /admin/runners/?kyc_status=&q=&working=1&sort=done|best|worst - runners, their identity
    checks and how they do."""

    permission_classes = [staff_can("runners")]
    area, download_name = "runners", "runners"
    # Whoever checks runners doesn't see their money.
    columns = {heading: value for heading, value in UserListView.columns.items() if heading != "Wallet (GHS)"}
    sorts = {
        "done": F("completed_errands").desc(),
        "best": F("avg_rating_centi").desc(nulls_last=True),
        "worst": F("avg_rating_centi").asc(nulls_last=True),
    }

    def get_queryset(self):
        params = self.request.query_params
        qs = super().get_queryset().filter(user_type=User.UserType.AGENT)
        if params.get("working"):
            qs = qs.filter(agent_profile__is_available=True, is_active=True)
        if sort := self.sorts.get(params.get("sort")):
            qs = qs.order_by(sort, "-date_joined")
        return qs


class UserDetailView(generics.RetrieveAPIView):
    """GET: one account. PATCH: correct their name, email, phone number or vehicle."""

    serializer_class = AdminUserSerializer
    permission_classes = [staff_can("users")]

    def get_queryset(self):
        return _annotated_users()

    def retrieve(self, request, *args, **kwargs):
        user = self.get_object()
        data = self.get_serializer(user).data
        data["badges"] = list(
            UserBadge.objects.filter(user=user).values_list("badge__code", flat=True)
        )
        if user.state == "leaving" and user.deletion.due_at <= timezone.now():
            try:
                require_settled(user, user.deletion, user.balance_pesewas)
            except NotYet as reason:
                data["deletion"]["held_up_by"] = str(reason)
        if user.is_agent:
            data["stats"] = agent_stats(user.id)
        data["as_customer"] = Errand.objects.filter(customer=user).aggregate(
            posted=Count("id"),
            completed=Count("id", filter=Q(status=Errand.Status.COMPLETED)),
            spent_pesewas=Coalesce(
                Sum("price_pesewas", filter=Q(status=Errand.Status.COMPLETED)), 0, output_field=BigIntegerField()
            ),
        )
        return Response(data)

    def patch(self, request, pk):
        try:
            with transaction.atomic():
                self._correct(request, pk)
        except IntegrityError:
            raise Conflict("Someone else just started using this email or phone number.")
        return _user_response(request, pk)

    def _correct(self, request, pk):
        actor, user = lock_with_actor(request.user, pk)
        if user.is_staff and not (actor.is_active and actor.is_superuser):
            raise PermissionDenied("Only an owner can change a staff member's details.")
        _require_not_deleted(user)
        profile = AgentProfile.objects.select_for_update().filter(user=user).first()
        serializer = UserEditSerializer(user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        old_email, changed = user.email, {}
        for field, value in serializer.validated_data.items():
            holder = profile if field == "vehicle_type" else user
            if holder is None:
                raise ValidationError({field: "Only runners have a vehicle."})
            old = getattr(holder, field)
            if (old or "") != (value or ""):
                setattr(holder, field, value)
                holder.save(update_fields=[field])
                changed[field.replace("_", " ")] = f"{old or 'none'} to {value or 'none'}"
        if not changed:
            return
        action = record(
            request.user, "users", Action.USER_EDITED, user_id=user.pk,
            text="\n".join(f"{name.capitalize()}: {change}" for name, change in changed.items()),
        )
        if not user.is_staff:
            notify(user.pk, "support_acted", "Tsumi support changed your details", f"Changed: {', '.join(changed)}.")
        if user.email != old_email:
            transaction.on_commit(
                lambda: email_address_changed.delay(str(user.pk), old_email, str(action.pk)), robust=True
            )


def _require_not_deleted(user):
    if user.state == "deleted":
        raise Conflict("This account was deleted, so there is nothing left to change.")


def _user_response(request, pk):
    return Response(AdminUserSerializer(_annotated_users().get(pk=pk), context={"request": request}).data)


@api_view(["POST"])
@permission_classes([staff_can("users")])
def set_user_active(request, pk, active):
    if pk == request.user.pk:
        raise PermissionDenied("You cannot suspend your own account.")
    with transaction.atomic():
        actor, user = lock_with_actor(request.user, pk)
        if user.is_staff and not (actor.is_active and actor.is_superuser):
            raise PermissionDenied("Only an owner can suspend another staff member.")
        _require_not_deleted(user)
        stopped = stop_deletion(user)
        user.is_active = active
        user.save(update_fields=["is_active"])
        record(
            request.user, "users", Action.USER_REACTIVATED if active else Action.USER_SUSPENDED, user_id=user.pk,
            text="It isn't being deleted anymore" if stopped else "",
        )
    logger.info("Staff %s set user %s active=%s", request.user.pk, user.pk, active)
    if not active:
        disconnect(user.pk)
    return _user_response(request, pk)


@api_view(["POST"])
@permission_classes([staff_can("users")])
def user_delete(request, pk):
    """Delete an account for someone who can't do it in the app. It is erased after the same
    number of days, and until then only staff can take it back."""
    with transaction.atomic():
        _, user = lock_with_actor(request.user, pk)
        _require_not_deleted(user)
        if user.state != "leaving":
            start_deletion(user, asked_by=request.user)
            record(request.user, "users", Action.DELETION_STARTED, user_id=user.pk)
    return _user_response(request, pk)


@api_view(["POST"])
@permission_classes([staff_can("users")])
def user_message(request, pk):
    """Write to one person, in their app and by email."""
    serializer = MessageToUserSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    title, body, errand = (serializer.validated_data[name] for name in ("title", "body", "errand"))
    user = get_object_or_404(User, pk=pk, is_active=True)
    if errand and user.pk not in (errand.customer_id, errand.agent_id):
        raise ValidationError({"errand": "This errand isn't theirs, so they can't open it."})
    with transaction.atomic():
        notify(user.id, "support_message", title, body, errand)
        record(
            request.user, "users", Action.USER_MESSAGED, user_id=user.pk, errand_id=errand and errand.pk,
            text=f"{title}\n{body}",
        )
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["POST"])
@permission_classes([staff_can("users")])
def user_note(request, pk):
    """A note for other staff. The person never sees it."""
    user = get_object_or_404(User, pk=pk)
    _require_not_deleted(user)
    return _add_note(request, "users", user_id=user.pk)


@api_view(["POST"])
@permission_classes([staff_can("users")])
def password_link(request, pk):
    """Email someone a link for choosing a new password. Staff never get to see the link."""
    user = get_object_or_404(User, pk=pk, is_staff=False)
    _require_not_deleted(user)
    if not user.can_get_in:
        raise Conflict("This account is suspended. Reactivate it first.")
    if not settings.SCRUBIMAIL_API_KEY:
        raise EmailNotConfigured()
    with transaction.atomic():
        record(request.user, "users", Action.PASSWORD_LINK_SENT, user_id=user.pk)
        if not send_password_link(user):
            raise Conflict("A link was sent less than a minute ago. Ask them to look in their spam folder too.")
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["POST"])
@permission_classes([staff_can("runners")])
def kyc_decision(request, pk):
    """Answer a runner who sent in their ID, or take back a verification that was given."""
    serializer = KycDecisionSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    decision = serializer.validated_data["decision"]
    approve, revoke = decision == "approve", decision == "revoke"
    needed = AgentProfile.KycStatus.APPROVED if revoke else AgentProfile.KycStatus.PENDING
    with transaction.atomic():
        profile = get_object_or_404(AgentProfile.objects.select_for_update(), user_id=pk)
        if profile.kyc_status != needed:
            raise ValidationError(
                {"decision": f"This runner's KYC is {profile.kyc_status}, not {needed}. Refresh to see it."}
            )
        profile.kyc_status = (
            AgentProfile.KycStatus.APPROVED if approve else AgentProfile.KycStatus.REJECTED
        )
        profile.kyc_rejection_reason = "" if approve else serializer.validated_data["reason"]
        profile.kyc_reviewed_at = timezone.now()
        profile.kyc_reviewed_by = request.user
        if revoke:
            profile.is_available = False
            UserBadge.objects.filter(user_id=pk, badge__requires_kyc=True).delete()
        profile.save()
        if approve:
            notify(pk, "kyc_approved", "You're verified", "You can now accept errands on Tsumi.")
        else:
            notify(
                pk, "kyc_rejected",
                "You need to verify your identity again" if revoke else "Verification needs another look",
                profile.kyc_rejection_reason,
            )
        action = {"approve": Action.KYC_APPROVED, "reject": Action.KYC_REJECTED, "revoke": Action.KYC_REVOKED}[decision]
        record(request.user, "runners", action, user_id=pk, text=profile.kyc_rejection_reason)
    if approve:
        evaluate_badges(profile.user)
    return _user_response(request, pk)


@api_view(["GET"])
@permission_classes([staff_can("runners")])
def kyc_document(request, pk, which):
    """Streams a KYC file to an admin. KYC files are never served from public media URLs."""
    if which not in ("id_document", "selfie"):
        raise NotFound()
    profile = get_object_or_404(AgentProfile, user_id=pk)
    document = getattr(profile, which)
    if not document:
        raise NotFound("No file uploaded.")
    try:
        return FileResponse(document.open("rb"))
    except FileNotFoundError:
        raise NotFound("This photo isn't in storage. Ask the runner to send it again.")


# Errands ---------------------------------------------------------------------


class ErrandListView(Downloadable, generics.ListAPIView):
    """GET /admin/errands/?status=&type=&q=&user=&from=&to=&attention=1 - days are when they were posted.
    POST: post one for a customer who contacted support, paid from their wallet."""

    serializer_class = AdminErrandSerializer
    permission_classes = [staff_can("errands")]
    area, download_name = "errands", "errands"
    columns = {
        "Posted": lambda e: e.created_at,
        "Errand": lambda e: e.title,
        "Type": lambda e: e.get_errand_type_display(),
        "Status": lambda e: e.get_status_display(),
        "Customer": lambda e: e.customer.get_full_name(),
        "Customer phone": lambda e: e.customer.phone_number,
        "Runner": lambda e: e.agent and e.agent.get_full_name(),
        "Runner phone": lambda e: e.agent and e.agent.phone_number,
        "Pickup": lambda e: e.pickup_address,
        "Drop-off": lambda e: e.dropoff_address,
        "Price (GHS)": lambda e: hundredths(e.price_pesewas),
        "Runner gets (GHS)": lambda e: hundredths(e.agent_payout_pesewas),
        "Fee (GHS)": lambda e: hundredths(e.commission_pesewas),
        "Accepted": lambda e: e.accepted_at,
        "Delivered": lambda e: e.delivered_at,
        "Completed": lambda e: e.completed_at,
        "Id": lambda e: str(e.pk),
    }

    def post(self, request):
        serializer = StaffErrandSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        customer = data.pop("customer")
        with transaction.atomic():
            errand, created = errand_services.create_errand(customer, data, staff=request.user)
            if created:
                record(
                    request.user, "errands", Action.ERRAND_POSTED, user_id=customer.pk, errand_id=errand.pk,
                    text=f"GHS {errand.price_pesewas / 100:.2f}",
                )
        response = _errand_response(request, errand.pk)
        response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
        return response

    def get_queryset(self):
        params = self.request.query_params
        qs = Errand.objects.select_related("customer", "agent", "escrow").prefetch_related("stops")
        qs = in_days(qs, "created_at", day_param(params, "from"), day_param(params, "to"))
        if params.get("attention"):
            qs = qs.filter(errand_services.needs_a_person()).order_by("created_at")
        if status_filter := params.get("status"):
            qs = qs.filter(status__in=status_filter.split(","))
        if errand_type := params.get("type"):
            qs = qs.filter(errand_type=errand_type)
        if user_id := id_param(params, "user"):
            qs = qs.filter(Q(customer_id=user_id) | Q(agent_id=user_id))
        if q := params.get("q", "").strip():
            qs = qs.filter(Q(title__icontains=q) | matching_people(q, "customer__") | matching_people(q, "agent__"))
        return qs


def _track_record(user):
    """What a person's earlier errands say about them, for whoever decides their dispute."""
    return Errand.objects.filter(Q(customer=user) | Q(agent=user)).aggregate(
        completed=Count("id", filter=Q(status=Errand.Status.COMPLETED)), disputes=Count("dispute")
    )


def _errand_response(request, pk):
    """One errand with its whole story. The dispute and its chat are for staff who handle disputes."""
    errand = get_object_or_404(
        Errand.objects.select_related("customer", "agent", "escrow", "rating").prefetch_related("stops"), pk=pk
    )
    dispute = Dispute.objects.select_related("opened_by", "resolved_by").filter(errand=errand).first()
    sees_dispute = dispute is not None and can(request.user, "see", "disputes")
    if not sees_dispute and not can(request.user, "see", "errands"):
        raise PermissionDenied(staff_can("errands").message)
    data = AdminErrandSerializer(errand).data
    data["description"] = errand.description
    data["events"] = AdminEventSerializer(errand.events.select_related("actor"), many=True).data
    hold = EscrowHold.objects.filter(errand=errand).first()
    data["escrow"] = EscrowHoldSerializer(hold).data if hold else None
    data["ledger"] = AdminLedgerEntrySerializer(
        LedgerEntry.objects.filter(errand=errand).select_related("wallet__user", "created_by"), many=True
    ).data
    data["dispute"] = data["chat"] = data["track_record"] = data["review"] = None
    if hasattr(errand, "rating") and can(request.user, "see", "users"):
        data["review"] = ReviewSerializer(errand.rating).data
    if sees_dispute:
        data["dispute"] = DisputeDetailSerializer(dispute).data
        chat = Message.objects.with_current_runner().filter(errand=errand).select_related("errand")[:CHAT_LINES]
        data["chat"] = AdminMessageSerializer(list(chat)[::-1], many=True).data
        data["track_record"] = {
            "customer": _track_record(errand.customer),
            "runner": {
                **_track_record(errand.agent), "avg_rating_centi": agent_stats(errand.agent_id)["avg_rating_centi"]
            },
        }
    return Response(data)


@api_view(["GET", "PATCH"])
@permission_classes([permissions.IsAdminUser])
def errand_detail(request, pk):
    """GET: one errand. PATCH: correct its title, notes, time, stops or price."""
    if request.method == "PATCH":
        if not can(request.user, "manage", "errands"):
            raise PermissionDenied(staff_can("errands").message)
        get_object_or_404(Errand, pk=pk)
        serializer = ErrandEditSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            errand, changed = errand_services.edit(pk, request.user, **serializer.validated_data)
            if changed:
                record(
                    request.user, "errands", Action.ERRAND_EDITED, user_id=errand.customer_id, errand_id=pk,
                    text="\n".join(changed)[:2000],
                )
    return _errand_response(request, pk)


@api_view(["POST"])
@permission_classes([staff_can("errands")])
def errand_note(request, pk):
    """A note for other staff. The customer and the runner never see it."""
    return _add_note(request, "errands", errand_id=get_object_or_404(Errand, pk=pk).pk)


class ErrandRunnersView(generics.ListAPIView):
    """GET /admin/errands/<id>/runners/?q= - who could take this errand, best choice first:
    working now, then the fewest errands in hand, then the most experience."""

    serializer_class = RunnerOptionSerializer
    permission_classes = [staff_can("errands", "manage")]

    def get_queryset(self):
        errand = get_object_or_404(Errand, pk=self.kwargs["pk"])
        qs = _annotated_users().filter(
            user_type=User.UserType.AGENT, is_active=True, agent_profile__kyc_status=AgentProfile.KycStatus.APPROVED
        )
        if errand.agent_id:
            qs = qs.exclude(pk=errand.agent_id)
        if q := self.request.query_params.get("q", "").strip():
            qs = qs.filter(matching_people(q))
        return qs.order_by("-agent_profile__is_available", "active_errands", "-completed_errands", "date_joined")

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        response.data["max_active_errands"] = current_rules().max_active_errands
        return response


@api_view(["POST"])
@permission_classes([staff_can("errands")])
def errand_assign(request, pk):
    """Give the errand to a runner, or move it from one runner to another."""
    serializer = AssignSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    get_object_or_404(Errand, pk=pk)
    runner = serializer.validated_data["runner"]
    with transaction.atomic():
        errand_services.assign(pk, runner, request.user, serializer.validated_data["instead_of"])
        record(request.user, "errands", Action.ERRAND_ASSIGNED, user_id=runner.pk, errand_id=pk)
    return _errand_response(request, pk)


STEP_ACTIONS = {
    "release": Action.ERRAND_RELEASED,
    "start": Action.ERRAND_STARTED,
    "deliver": Action.ERRAND_DELIVERED,
    "confirm": Action.ERRAND_CONFIRMED,
}


@api_view(["POST"])
@permission_classes([staff_can("errands")])
def errand_step(request, pk, step):
    """Take the next step for the runner (release, start, deliver) or the customer (confirm)."""
    serializer = NoteSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    note = serializer.validated_data["note"]
    if step == "confirm" and not note.strip():
        raise ValidationError({"note": "Say how you know it was done, e.g. 'Customer confirmed by phone'."})
    get_object_or_404(Errand, pk=pk)
    with transaction.atomic():
        getattr(errand_services, step)(pk, request.user, note)
        record(request.user, "errands", STEP_ACTIONS[step], errand_id=pk, text=note)
    return _errand_response(request, pk)


@api_view(["POST"])
@permission_classes([staff_can("errands")])
def errand_cancel(request, pk):
    serializer = CancelSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    reason = serializer.validated_data["reason"]
    if not reason.strip():
        raise ValidationError({"reason": "Give a reason; the customer and runner will see it."})
    get_object_or_404(Errand, pk=pk)
    with transaction.atomic():
        errand_services.cancel(pk, request.user, reason)
        record(request.user, "errands", Action.ERRAND_CANCELLED, errand_id=pk, text=reason)
    return _errand_response(request, pk)


# Disputes --------------------------------------------------------------------


@api_view(["POST"])
@permission_classes([staff_can("disputes")])
def errand_dispute(request, pk):
    """Open a dispute for a customer or runner who contacted support instead of using the app."""
    serializer = StaffDisputeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    errand = get_object_or_404(Errand.objects.select_related("customer", "agent"), pk=pk)
    opened_for = errand.customer if data["opened_for"] == "customer" else errand.agent
    if opened_for is None:
        raise ValidationError({"opened_for": "This errand has no runner."})
    with transaction.atomic():
        dispute_services.open_dispute(pk, opened_for, data["reason"], data["description"], staff=request.user)
        record(
            request.user, "disputes", Action.DISPUTE_OPENED, user_id=opened_for.pk, errand_id=pk,
            text=data["description"],
        )
    return _errand_response(request, pk)


class DisputeListView(generics.ListAPIView):
    """GET /admin/disputes/?status=open&user="""

    serializer_class = AdminDisputeSerializer
    permission_classes = [staff_can("disputes")]

    def get_queryset(self):
        qs = Dispute.objects.select_related(
            "errand__customer", "errand__agent", "errand__escrow", "opened_by", "resolved_by"
        ).prefetch_related("errand__stops")
        if user_id := id_param(self.request.query_params, "user"):
            qs = qs.filter(Q(errand__customer_id=user_id) | Q(errand__agent_id=user_id))
        if status_filter := self.request.query_params.get("status"):
            qs = qs.filter(status=status_filter)
        # Open disputes: oldest first. Resolved: newest first.
        return qs.order_by("created_at" if status_filter == Dispute.Status.OPEN else "-created_at")


@api_view(["POST"])
@permission_classes([staff_can("disputes")])
def dispute_resolve(request, pk):
    serializer = DisputeResolveSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    get_object_or_404(Dispute, pk=pk)
    data = serializer.validated_data
    with transaction.atomic():
        dispute = dispute_services.resolve_dispute(
            pk, request.user, data["resolution"], data["note"], data["refund_pesewas"]
        )
        outcome = dispute.get_resolution_display()
        if dispute.refund_pesewas:
            outcome = f"{outcome}, GHS {dispute.refund_pesewas / 100:.2f} back to the customer"
        record(
            request.user, "disputes", Action.DISPUTE_RESOLVED, errand_id=dispute.errand_id,
            text=f"{outcome}\n{data['note']}".strip(),
        )
    return _errand_response(request, dispute.errand_id)


# Money -----------------------------------------------------------------------


class DepositListView(Downloadable, generics.ListAPIView):
    """GET /admin/deposits/?attention=1&status=&q=&user=&from=&to= - top-ups."""

    serializer_class = AdminDepositSerializer
    permission_classes = [staff_can("money")]
    area, download_name = "money", "top-ups"
    columns = {
        "Started": lambda d: d.created_at,
        "Name": lambda d: d.wallet.user.get_full_name(),
        "Email": lambda d: d.wallet.user.email,
        "Phone": lambda d: d.wallet.user.phone_number,
        "Amount (GHS)": lambda d: hundredths(d.amount_pesewas),
        "Status": lambda d: d.get_status_display(),
        "Paid": lambda d: d.paid_at,
        "Paystack reference": lambda d: d.reference,
        "Why it failed": lambda d: d.failure_reason,
    }

    def get_queryset(self):
        params = self.request.query_params
        if params.get("attention"):
            qs = wallet_services.deposits_needing_a_person().order_by("created_at")
        else:
            qs = in_days(Deposit.objects.all(), "created_at", day_param(params, "from"), day_param(params, "to"))
        if status_filter := params.get("status"):
            qs = qs.filter(status=status_filter)
        if user_id := id_param(params, "user"):
            qs = qs.filter(wallet__user_id=user_id)
        if q := params.get("q", "").strip():
            qs = qs.filter(Q(reference__icontains=q) | matching_people(q, "wallet__user__"))
        return qs.select_related("wallet__user")


@api_view(["POST"])
@permission_classes([staff_can("money")])
def deposit_check(request, pk):
    """Ask Paystack about a top-up now. Credits it if it was paid as asked, or if it was paid
    with exactly the other amount this staff member agrees to."""
    serializer = DepositCheckSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    deposit = get_object_or_404(Deposit.objects.select_related("wallet"), pk=pk)
    agreed = serializer.validated_data["agreed_pesewas"]
    if agreed and deposit.wallet.user_id == request.user.id:
        raise PermissionDenied("This is your own top-up. Someone else has to agree to the amount.")
    deposit, answer = wallet_services.check_deposit(deposit, agreed_pesewas=agreed, staff=request.user)
    return Response(
        {
            "deposit": AdminDepositSerializer(deposit).data,
            "paystack": {key: answer.get(key) for key in ("status", "amount", "currency")},
        }
    )


class WithdrawalListView(Downloadable, generics.ListAPIView):
    """GET /admin/withdrawals/?status=pending&network=&q=&user=&from=&to="""

    serializer_class = AdminWithdrawalSerializer
    permission_classes = [staff_can("money")]
    area, download_name = "money", "withdrawals"
    columns = {
        "Asked": lambda w: w.created_at,
        "Name": lambda w: w.wallet.user.get_full_name(),
        "Phone": lambda w: w.wallet.user.phone_number,
        "Network": lambda w: w.get_network_display(),
        "MoMo number": lambda w: w.momo_number,
        "Amount (GHS)": lambda w: hundredths(w.amount_pesewas),
        "Status": lambda w: w.get_status_display(),
        "MoMo transaction ID": lambda w: w.payout_reference,
        "Why it was rejected": lambda w: w.rejection_reason,
        "Settled": lambda w: w.reviewed_at,
        "Settled by": lambda w: w.reviewed_by and w.reviewed_by.email,
    }

    def get_queryset(self):
        params = self.request.query_params
        lately = StaffAction.objects.filter(
            action=Action.USER_EDITED,
            user=OuterRef("wallet__user"),
            created_at__gte=timezone.now() - timedelta(days=7),
        )
        qs = Withdrawal.objects.select_related("wallet__user", "reviewed_by").annotate(
            details_changed_at=Subquery(lately.values("created_at")[:1])
        )
        qs = in_days(qs, "created_at", day_param(params, "from"), day_param(params, "to"))
        if status_filter := params.get("status"):
            qs = qs.filter(status=status_filter)
        if network := params.get("network"):
            qs = qs.filter(network=network)
        if user_id := id_param(params, "user"):
            qs = qs.filter(wallet__user_id=user_id)
        if q := params.get("q", "").strip():
            qs = qs.filter(matching_payouts(q) | matching_people(q, "wallet__user__"))
        return qs.order_by("created_at" if status_filter == Withdrawal.Status.PENDING else "-created_at")


@api_view(["POST"])
@permission_classes([staff_can("money")])
def withdrawal_decision(request, pk, approve):
    serializer = WithdrawalDecisionSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    if approve and not data["payout_reference"].strip():
        raise ValidationError({"payout_reference": "Enter the MoMo transaction ID you paid out with."})
    if not approve and not data["reason"].strip():
        raise ValidationError({"reason": "Tell the user why, e.g. 'MoMo name does not match account'."})
    get_object_or_404(Withdrawal, pk=pk)
    with transaction.atomic():
        withdrawal = wallet_services.settle_withdrawal(
            pk, request.user, approve=approve, payout_reference=data["payout_reference"], reason=data["reason"]
        )
        action, said = Action.WITHDRAWAL_REJECTED, data["reason"]
        if approve:
            action, said = Action.WITHDRAWAL_PAID, data["payout_reference"]
        record(
            request.user, "money", action, user_id=withdrawal.wallet.user_id,
            text=f"GHS {withdrawal.amount_pesewas / 100:.2f}, {said}",
        )
    return Response(
        AdminWithdrawalSerializer(
            Withdrawal.objects.select_related("wallet__user", "reviewed_by").get(pk=withdrawal.pk)
        ).data
    )


class LedgerListView(Downloadable, generics.ListAPIView):
    """GET /admin/ledger/?wallet_kind=&user=&errand=&entry_type=&from=&to="""

    serializer_class = AdminLedgerEntrySerializer
    permission_classes = [staff_can("money")]
    area, download_name = "money", "ledger lines"
    columns = {
        "When": lambda line: line.created_at,
        "Wallet": lambda line: line.wallet.user.email if line.wallet.user else line.wallet.get_kind_display(),
        "What": lambda line: line.get_entry_type_display(),
        "Amount (GHS)": lambda line: hundredths(line.amount_pesewas),
        "Balance after (GHS)": lambda line: hundredths(line.balance_after_pesewas),
        "Memo": lambda line: line.memo,
        "Errand": lambda line: line.errand_id and str(line.errand_id),
        "By": lambda line: line.created_by.email if line.created_by else "Tsumi",
        "Transfer": lambda line: str(line.transfer_id),
    }

    def get_queryset(self):
        params = self.request.query_params
        qs = LedgerEntry.objects.select_related("wallet__user", "created_by")
        qs = in_days(qs, "created_at", day_param(params, "from"), day_param(params, "to"))
        if kind := params.get("wallet_kind"):
            qs = qs.filter(wallet__kind=kind)
        if user_id := id_param(params, "user"):
            qs = qs.filter(wallet__user_id=user_id)
        if errand_id := id_param(params, "errand"):
            qs = qs.filter(errand_id=errand_id)
        if entry_type := params.get("entry_type"):
            qs = qs.filter(entry_type=entry_type)
        return qs


@api_view(["GET"])
@permission_classes([staff_can("money")])
def books_check(request):
    """Does the money add up? Reads the whole ledger, so it runs when someone asks for it.
    Each question is one query, so a payment made meanwhile can't look like a mistake."""

    def total(queryset, by):
        """Sum of amount_pesewas over rows matched to the outer wallet."""
        return Coalesce(
            Subquery(queryset.order_by().values(by).annotate(t=Sum("amount_pesewas")).values("t")),
            0,
            output_field=BigIntegerField(),
        )

    wrong = Wallet.objects.annotate(
        lines=total(LedgerEntry.objects.filter(wallet=OuterRef("pk")), "wallet")
    ).exclude(balance_pesewas=F("lines"))
    holding = {}
    for kind, owed in (
        (Wallet.Kind.ESCROW, EscrowHold.objects.filter(status=EscrowHold.Status.HELD)),
        (Wallet.Kind.PAYOUT_CLEARING, Withdrawal.objects.filter(status=Withdrawal.Status.PENDING)),
    ):
        row = Wallet.objects.filter(kind=kind).annotate(owed=total(owed, "status")).values("balance_pesewas", "owed")
        holding[kind] = row.first() or {"balance_pesewas": 0, "owed": 0}
    return Response(
        {
            "wallets_off": wrong.count(),
            "escrow": holding[Wallet.Kind.ESCROW],
            "payouts": holding[Wallet.Kind.PAYOUT_CLEARING],
        }
    )


@api_view(["POST"])
@permission_classes([staff_can("balances")])
def wallet_adjust(request, pk):
    """Credit (positive) or debit (negative) a user's wallet with an audit memo."""
    serializer = AdjustmentSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    if pk == request.user.pk:
        raise PermissionDenied("You cannot change your own balance.")
    amount, memo = serializer.validated_data["amount_pesewas"], serializer.validated_data["memo"]
    with transaction.atomic():
        # Locked, so no money lands on an account that is erased at the same moment.
        _, user = lock_with_actor(request.user, pk)
        _require_not_deleted(user)
        wallet = wallet_services.user_wallet(user.id)
        entry = wallet_services.post_external(
            wallet.id, amount, LedgerEntry.EntryType.ADJUSTMENT, memo=memo, actor=request.user
        )
        record(
            request.user, "balances", Action.WALLET_ADJUSTED, user_id=user.pk, text=f"GHS {amount / 100:.2f}: {memo}"
        )
    return Response(AdminLedgerEntrySerializer(entry).data, status=status.HTTP_201_CREATED)


# Trust badges ----------------------------------------------------------------


class BadgeListView(generics.ListAPIView):
    serializer_class = TrustBadgeSerializer
    permission_classes = [staff_can("users")]
    pagination_class = None
    queryset = TrustBadge.objects.all()


@api_view(["POST", "DELETE"])
@permission_classes([staff_can("users")])
def user_badge(request, pk, code):
    """POST awards a badge to a user; DELETE takes it away."""
    user = get_object_or_404(User, pk=pk)
    _require_not_deleted(user)
    badge = get_object_or_404(TrustBadge, code=code)
    with transaction.atomic():
        if request.method == "DELETE":
            changed, _ = UserBadge.objects.filter(user=user, badge=badge).delete()
        else:
            _, changed = UserBadge.objects.get_or_create(user=user, badge=badge, defaults={"awarded_by": request.user})
            if changed:
                notify(user.id, "badge_awarded", f"You earned the {badge.name} badge", badge.description)
        if changed:
            action = Action.BADGE_TAKEN if request.method == "DELETE" else Action.BADGE_GIVEN
            record(request.user, "users", action, user_id=user.pk, text=badge.name)
    return Response(status=status.HTTP_204_NO_CONTENT)
