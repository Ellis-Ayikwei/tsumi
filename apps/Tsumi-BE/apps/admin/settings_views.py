"""Admin API: who is signed in, announcements, staff and the platform's settings."""

import logging

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import generics, permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response

from apps.dispute.models import Dispute
from apps.errand.models import Errand
from apps.errand.services import needs_a_person
from apps.notification.models import Notification
from apps.notification.tasks import announce
from apps.rules.models import Rules, current_rules
from apps.User.access import IsOwner, can, lock_with_actor, set_access, staff_can
from apps.User.models import AgentProfile, User
from apps.wallet.models import Withdrawal
from apps.wallet.services import deposits_needing_a_person
from backend.api_exceptions import Conflict
from backend.files import files_enabled

from .models import StaffAction, record
from .serializers import (
    AnnouncementSerializer,
    RulesSerializer,
    StaffActionSerializer,
    StaffCreateSerializer,
    StaffSerializer,
    StaffWriteSerializer,
)

logger = logging.getLogger(__name__)

Action = StaffAction.Action


@api_view(["GET"])
@permission_classes([permissions.IsAdminUser])
def me(request):
    """The signed-in staff member, what they may do, how much is waiting for them, and what
    customers are told while no new errands are taken."""
    queues = {
        "errands": ("errands", Errand.objects.filter(needs_a_person())),
        "disputes": ("disputes", Dispute.objects.filter(status=Dispute.Status.OPEN)),
        "runners": (
            "runners", AgentProfile.objects.filter(kyc_status=AgentProfile.KycStatus.PENDING, user__deletion=None)
        ),
        "withdrawals": ("money", Withdrawal.objects.filter(status=Withdrawal.Status.PENDING)),
        "topups": ("money", deposits_needing_a_person()),
    }
    return Response(
        {
            **StaffSerializer(request.user).data,
            "waiting": {
                name: queue.count() for name, (area, queue) in queues.items() if can(request.user, "see", area)
            },
            "unread_notifications": Notification.objects.filter(user=request.user, read_at=None).count(),
            "errands_paused": current_rules().paused_message,
        }
    )


class AnnouncementView(generics.ListAPIView):
    """GET: past announcements. POST: write to every active customer or every active runner;
    answers with how many people that is."""

    serializer_class = StaffActionSerializer
    permission_classes = [staff_can("announcements")]
    actions = {User.UserType.CUSTOMER: Action.TOLD_CUSTOMERS, User.UserType.AGENT: Action.TOLD_RUNNERS}

    def get_queryset(self):
        rows = StaffAction.objects.filter(action__in=self.actions.values())
        return rows.select_related("staff", "user", "errand")

    def post(self, request):
        serializer = AnnouncementSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            with transaction.atomic():
                # Its own id, so sending the same announcement again adds no second line.
                record(
                    request.user, "announcements", self.actions[data["audience"]], id=data["id"],
                    text=f"{data['title']}\n{data['body']}",
                )
        except IntegrityError:
            logger.info("Announcement %s was sent before", data["id"])
        announce.delay(str(data["id"]), data["audience"], data["title"], data["body"])
        logger.info("Staff %s sent announcement %s to every %s", request.user.pk, data["id"], data["audience"])
        people = User.objects.filter(is_active=True, user_type=data["audience"]).count()
        return Response({"people": people}, status=status.HTTP_202_ACCEPTED)


# Staff -------------------------------------------------------------------------


def _access_text(data):
    if data["is_owner"]:
        return "Owner"
    return ", ".join(f"{area.replace('_', ' ')}: {level}" for area, level in data["access"].items()) or "No access"


def _sign_in_link(user):
    """What the admin app needs to build a link for choosing a password. It works once, for an hour."""
    return {"uid": urlsafe_base64_encode(force_bytes(user.pk)), "token": default_token_generator.make_token(user)}


@api_view(["GET", "POST"])
@permission_classes([IsOwner])
def staff_list(request):
    if request.method == "GET":
        staff = User.objects.filter(is_staff=True).prefetch_related("user_permissions__content_type")
        staff = staff.order_by("-is_superuser", "first_name", "email")
        return Response(StaffSerializer(staff, many=True).data)
    serializer = StaffCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    try:
        with transaction.atomic():
            user = User.objects.create_user(
                email=data["email"],
                first_name=data["first_name"],
                last_name=data["last_name"],
                user_type=User.UserType.ADMIN,
                is_staff=True,
                is_superuser=data["is_owner"],
            )
            set_access(user, data["access"])
            record(request.user, "owner", Action.STAFF_ADDED, user_id=user.pk, text=_access_text(data))
    except IntegrityError:
        raise Conflict("Someone just added an account with this email. Refresh and check the list.")
    logger.info(
        "Owner %s added staff %s owner=%s access=%s", request.user.pk, user.pk, data["is_owner"], data["access"]
    )
    return Response({"staff": StaffSerializer(user).data, "link": _sign_in_link(user)}, status=status.HTTP_201_CREATED)


@api_view(["PUT"])
@permission_classes([IsOwner])
def staff_detail(request, pk):
    """Replace what a staff member may do. Suspending them is users/<id>/suspend/."""
    serializer = StaffWriteSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    if pk == request.user.pk:
        raise PermissionDenied("Another owner has to change your access.")
    with transaction.atomic():
        actor, user = lock_with_actor(request.user, pk)
        if not user.is_staff:
            raise NotFound()
        if not (actor.is_active and actor.is_superuser):
            raise PermissionDenied(IsOwner.message)
        user.is_superuser = data["is_owner"]
        user.save(update_fields=["is_superuser"])
        set_access(user, data["access"])
        record(request.user, "owner", Action.STAFF_CHANGED, user_id=pk, text=_access_text(data))
    logger.info("Owner %s set staff %s owner=%s access=%s", request.user.pk, pk, data["is_owner"], data["access"])
    return Response(StaffSerializer(User.objects.get(pk=pk)).data)


@api_view(["POST"])
@permission_classes([IsOwner])
def staff_link(request, pk):
    """A new link for a staff member who lost theirs or forgot their password."""
    user = get_object_or_404(User, pk=pk, is_staff=True, is_active=True)
    record(request.user, "owner", Action.STAFF_LINK, user_id=pk)
    logger.info("Owner %s made a sign-in link for staff %s", request.user.pk, user.pk)
    return Response(_sign_in_link(user))


# Settings ------------------------------------------------------------------------


@api_view(["GET", "POST"])
@permission_classes([IsOwner])
def platform_settings(request):
    """GET: the fee and limits in force, the latest changes, and which services are set up.
    POST: every rule, plus the `version` the owner was looking at when they changed them."""
    current = current_rules()
    if request.method == "POST":
        serializer = RulesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        changed_meanwhile = Conflict("Someone else changed the settings since you opened them. Refresh and try again.")
        if request.data.get("version") != current.version:
            raise changed_meanwhile
        try:
            with transaction.atomic():
                before, current = current, serializer.save(version=current.version + 1, changed_by=request.user)
                record(
                    request.user, "owner", Action.SETTINGS_CHANGED,
                    text=", ".join(
                        f"{name.replace('_', ' ')}: {getattr(before, name)} to {value}"
                        for name, value in serializer.validated_data.items()
                        if value != getattr(before, name)
                    ),
                )
        except IntegrityError:
            raise changed_meanwhile
        cache.delete("stats:public")  # the public site shows the fee
        logger.info("Owner %s saved settings version %s", request.user.pk, current.version)
    return Response(
        {
            "rules": RulesSerializer(current).data,
            "history": RulesSerializer(Rules.objects.select_related("changed_by")[:20], many=True).data,
            "services": {
                "payments": bool(settings.PAYSTACK_SECRET_KEY),
                "email": all((settings.SCRUBIMAIL_API_KEY, settings.SCRUBIMAIL_DOMAIN_ID, settings.EMAIL_FROM_ADDRESS)),
                "calls": all((settings.CLOUDFLARE_TURN_KEY_ID, settings.CLOUDFLARE_TURN_API_TOKEN)),
                "files": files_enabled(),
            },
        },
        status=status.HTTP_201_CREATED if request.method == "POST" else status.HTTP_200_OK,
    )
