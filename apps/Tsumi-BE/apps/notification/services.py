import uuid

from django.core.cache import cache
from django.db import transaction
from django.db.models import Q

from apps.User.access import AREAS
from apps.User.models import User

from .models import Notification
from .tasks import email_notification, email_password_reset

# Emailed as well as shown in the app: the person has to act, or their money moved.
EMAILED_KINDS = {
    "account_leaving",
    "errand_accepted",
    "errand_assigned",
    "errand_delivered",
    "errand_paid",
    "errand_cancelled",
    "deposit_succeeded",
    "withdrawal_paid",
    "withdrawal_rejected",
    "dispute_opened",
    "dispute_resolved",
    "kyc_approved",
    "kyc_rejected",
    "support_acted",
    "support_message",
}


def notify(user_id, kind, title, body="", errand=None):
    """Write an in-app notification and email the ones that matter. Call inside the
    caller's transaction so both only exist if the action they describe committed."""
    notification = Notification.objects.create(
        user_id=user_id, kind=kind, title=title, body=body, errand=errand
    )
    if kind in EMAILED_KINDS:
        # robust: the action has committed, so a broker outage must not turn it into an error.
        transaction.on_commit(lambda: email_notification.delay(str(notification.id)), robust=True)
    return notification


def send_password_link(user):
    """Email someone a link for choosing a new password. One a minute per account, so nobody can
    flood someone else's inbox. False when the last one went out less than a minute ago."""
    if not cache.add(f"password-reset:{user.pk}", 1, 60):
        return False
    email_password_reset.delay(str(user.pk), uuid.uuid4().hex)
    return True


def notify_staff(area, kind, title, body="", errand=None):
    """Tell every staff member who can act on this, in the admin app only."""
    app_label, codename = AREAS[area]["manage"].split(".")
    staff = User.objects.filter(
        Q(is_superuser=True)
        | Q(user_permissions__codename=codename, user_permissions__content_type__app_label=app_label),
        is_active=True,
        is_staff=True,
    ).distinct()
    Notification.objects.bulk_create(
        Notification(user=person, kind=kind, title=title, body=body, errand=errand) for person in staff
    )
