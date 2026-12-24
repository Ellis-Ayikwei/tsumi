import uuid
from itertools import batched

from celery import shared_task
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.template.loader import render_to_string
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode

from apps.User.models import User

from . import scrubimail
from .models import Notification

# Waits 1, 2, 4, 8 and 16 minutes, then gives up. The in-app notification is already saved.
RETRY = {
    "autoretry_for": (scrubimail.EmailTemporarilyUnavailable,),
    "retry_backoff": 60,
    "retry_backoff_max": 16 * 60,
    "retry_jitter": False,
    "max_retries": 5,
}


def _send(user, *, subject, body, note, key, tag, action="", url="", to_email=None):
    context = {"name": user.first_name, "subject": subject, "body": body, "action": action, "url": url, "note": note}
    scrubimail.send(
        to_email=to_email or user.email,
        to_name=f"{user.first_name} {user.last_name}".strip(),
        subject=subject,
        html=render_to_string("notification/email.html", context),
        text=render_to_string("notification/email.txt", context),
        key=key,
        tag=tag,
    )


def _app_url(user):
    return settings.AGENT_FRONTEND_URL if user.is_agent else settings.FRONTEND_URL


@shared_task(**RETRY)
def email_notification(notification_id):
    notification = Notification.objects.select_related("user").filter(pk=notification_id).first()
    # Gone when the person kept or lost their account while this was waiting to be sent.
    if notification is None or not notification.user.can_get_in:
        return
    user = notification.user
    if notification.errand_id:
        action, path = "Open errand", f"/{'jobs' if user.is_agent else 'errands'}/{notification.errand_id}"
    else:
        action, path = "Open Tsumi", "/notifications"
    _send(
        user,
        subject=notification.title,
        body=notification.body,
        action=action,
        url=_app_url(user) + path,
        note="You get this email because it is about your account, your errands or your money on Tsumi.",
        key=f"notification-{notification.id}",
        tag=notification.kind,
    )


@shared_task(**RETRY)
def email_password_reset(user_id, request_id):
    """`request_id` is unique per request, so asking again sends a new email but a retry does not."""
    user = User.objects.get(pk=user_id)
    if not user.can_get_in:
        return
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    _send(
        user,
        subject="Reset your Tsumi password",
        body="Choose a new password with the button below. The link works once and expires in one hour.",
        action="Choose a new password",
        # In the fragment, so the token never reaches server logs or a Referer header.
        url=f"{_app_url(user)}/reset-password#uid={uid}&token={token}",
        note="If you didn't ask for this, ignore this email. Your password stays the same.",
        key=f"password-reset-{request_id}",
        tag="password_reset",
    )


@shared_task(**RETRY)
def email_address_changed(user_id, old_email, change_id):
    """Tells the old address, in case its owner never asked for the change."""
    user = User.objects.get(pk=user_id)
    _send(
        user,
        subject="Your Tsumi account has a new email address",
        body="Tsumi support changed the email address of your account. From now on you sign in with the new one.",
        action="Open Tsumi",
        url=_app_url(user),
        note="If you didn't ask for this, write to support@tsumi.app right away.",
        key=f"email-changed-{change_id}",
        tag="email_changed",
        to_email=old_email,
    )


@shared_task(**RETRY)
def email_account_deleted(email, first_name, deletion_id):
    """The last email someone gets. Their account no longer knows who they were, so the
    address and the name come along."""
    _send(
        User(email=email, first_name=first_name),
        subject="Your Tsumi account is deleted",
        body="Your name, email address, phone number, ID, addresses and chats are erased, and nobody can bring "
        "them back. We keep the amounts and dates of your payments, without your name, because a business has "
        "to keep its books.",
        note="You can sign up again with this email address whenever you like.",
        key=f"account-deleted-{deletion_id}",
        tag="account_deleted",
    )


@shared_task
def announce(announcement_id, user_type, title, body):
    """Write to every active customer or every active runner, in the app only. Each person's
    notification takes its id from the announcement's, so running this twice sends it once."""
    people = User.objects.filter(is_active=True, user_type=user_type).values_list("pk", flat=True)
    for batch in batched(people.iterator(chunk_size=1000), 1000):
        Notification.objects.bulk_create(
            [
                Notification(
                    id=uuid.uuid5(uuid.UUID(announcement_id), str(person_id)),
                    user_id=person_id,
                    kind="announcement",
                    title=title,
                    body=body,
                )
                for person_id in batch
            ],
            ignore_conflicts=True,
        )
