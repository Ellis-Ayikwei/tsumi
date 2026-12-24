"""What each staff member may see and do.

Owners (superusers) may do everything. Other staff have a level in each area: "see"
opens its pages, "manage" also lets them act there. Levels are kept as Django's own
user permissions.
"""

from django.contrib.auth.models import Permission
from django.db.models import prefetch_related_objects
from rest_framework.exceptions import NotFound
from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import User

AREAS = {
    "errands": {"see": "errand.view_errand", "manage": "errand.change_errand"},
    # Includes the chat of the errand in dispute.
    "disputes": {"see": "dispute.view_dispute", "manage": "dispute.change_dispute"},
    # Runners' identity documents.
    "runners": {"see": "User.view_agentprofile", "manage": "User.change_agentprofile"},
    "users": {"see": "User.view_user", "manage": "User.change_user"},
    # Top-ups, withdrawals and the ledger.
    "money": {"see": "wallet.view_ledgerentry", "manage": "wallet.change_withdrawal"},
    # Adding money to a wallet, or taking it out, by hand.
    "balances": {"see": "wallet.view_wallet", "manage": "wallet.change_wallet"},
    "service_areas": {"see": "geo.view_servicearea", "manage": "geo.change_servicearea"},
    # Writing to every customer or every runner.
    "announcements": {"see": "notification.view_notification", "manage": "notification.add_notification"},
}


def access_of(user):
    """For example {"errands": "manage", "money": "see"}. Areas they cannot open are left out."""
    if not user.is_staff:
        return {}
    if user.is_superuser:
        return dict.fromkeys(AREAS, "manage")
    # Kept on the user object, so asking again in the same request costs nothing.
    prefetch_related_objects([user], "user_permissions__content_type")
    held = {f"{p.content_type.app_label}.{p.codename}" for p in user.user_permissions.all()}
    return {
        area: "manage" if names["manage"] in held else "see"
        for area, names in AREAS.items()
        if names["see"] in held
    }


def can(user, level, area):
    return access_of(user).get(area) in (level, "manage")


def set_access(user, access):
    """Replace everything this person may do. `access` has the shape access_of() returns."""
    wanted = {AREAS[area]["see"] for area in access}
    wanted |= {AREAS[area]["manage"] for area, level in access.items() if level == "manage"}
    user.user_permissions.set(
        p for p in Permission.objects.select_related("content_type")
        if f"{p.content_type.app_label}.{p.codename}" in wanted
    )


def lock_with_actor(actor, pk):
    """(actor, user) as they are in the database now. Both rows are locked, always in the same
    order: of two owners removing each other, the second finds out they are no longer one."""
    rows = {
        user.pk: user
        # no_key: notifications point at these rows and must not wait for them.
        for user in User.objects.select_for_update(no_key=True).filter(pk__in=[actor.pk, pk]).order_by("pk")
    }
    if pk not in rows:
        raise NotFound()
    return rows[actor.pk], rows[pk]


def staff_can(area, level=None):
    """Permission class for a staff endpoint. Reading needs "see" and everything else needs
    "manage", unless one level is asked for."""

    class StaffCan(BasePermission):
        message = "Your account doesn't have access to this. An owner can change that in Settings."

        def has_permission(self, request, view):
            return can(request.user, level or ("see" if request.method in SAFE_METHODS else "manage"), area)

    return StaffCan


class IsOwner(BasePermission):
    message = "Only an owner can do this."

    def has_permission(self, request, view):
        return request.user.is_staff and request.user.is_superuser
