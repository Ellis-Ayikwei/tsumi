from celery import shared_task
from django.core.cache import cache
from django.utils import timezone

from apps.notification.services import notify_staff

from .deletion import NotYet, erase
from .models import AccountDeletion


@shared_task
def erase_due_accounts():
    """One job per account, so one that can't be erased yet never holds up the others."""
    due = AccountDeletion.objects.filter(done_at=None, due_at__lte=timezone.now())
    for user_id in due.values_list("user_id", flat=True):
        erase_account.delay(str(user_id))


@shared_task
def erase_account(user_id):
    try:
        erase(user_id)
    except NotYet as reason:
        # It is tried again every hour. Staff hear about it once a day.
        if cache.add(f"deletion-held-up:{user_id}", 1, 24 * 60 * 60):
            notify_staff("users", "staff_deletion", "An account can't be deleted yet", str(reason))
