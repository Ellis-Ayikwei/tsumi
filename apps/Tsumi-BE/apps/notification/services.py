from django.db import transaction

from .models import Notification
from .tasks import email_notification

# Emailed as well as shown in the app: the person has to act, or their money moved.
EMAILED_KINDS = {
    "errand_accepted",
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
