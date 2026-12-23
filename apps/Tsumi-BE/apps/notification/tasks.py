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


def _send(user, *, subject, body, action, url, note, key, tag):
    context = {"name": user.first_name, "subject": subject, "body": body, "action": action, "url": url, "note": note}
    scrubimail.send(
        to_email=user.email,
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
    notification = Notification.objects.select_related("user").get(pk=notification_id)
    user = notification.user
    if not user.is_active:
        return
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
        note="You get this email because it is about your errands or your money on Tsumi.",
        key=f"notification-{notification.id}",
        tag=notification.kind,
    )


@shared_task(**RETRY)
def email_password_reset(user_id, request_id):
    """`request_id` is unique per request, so asking again sends a new email but a retry does not."""
    user = User.objects.get(pk=user_id)
    if not user.is_active:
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
