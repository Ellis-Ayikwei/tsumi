"""Thin ScrubiMail client (https://scrubimail.com/docs/sending-api)."""

import logging

import requests
from django.conf import settings

logger = logging.getLogger(__name__)


class EmailTemporarilyUnavailable(Exception):
    """The message may not have been accepted. Safe to retry with the same key."""


def send(*, to_email, to_name, subject, html, text, key, tag):
    """Send one transactional email. `key` identifies the email: ScrubiMail sends and
    charges for it at most once in 24 hours, however often the call is repeated.

    Refusals that a retry cannot fix (bad address, suppressed recipient, no credits)
    are logged and dropped. Without an API key nothing is sent.
    """
    if not settings.SCRUBIMAIL_API_KEY:
        logger.info("Email %s not sent: SCRUBIMAIL_API_KEY is not set", key)
        return
    payload = {
        "sending_domain_id": settings.SCRUBIMAIL_DOMAIN_ID,
        "from_email": settings.EMAIL_FROM_ADDRESS,
        "from_name": "Tsumi",
        "to_email": to_email,
        "to_name": to_name,
        "subject": subject,
        "html_content": html,
        "text_content": text,
        "tags": [tag],
        "track_opens": False,
        "track_clicks": False,
    }
    # ScrubiMail fills in {{tags}}; errand titles are user text and must stay literal.
    for field in ("to_name", "subject", "html_content", "text_content"):
        payload[field] = payload[field].replace("{{", "{ {")
    try:
        response = requests.post(
            f"{settings.SCRUBIMAIL_BASE_URL}/send/",
            json=payload,
            headers={"X-API-Key": settings.SCRUBIMAIL_API_KEY, "Idempotency-Key": key},
            timeout=settings.SCRUBIMAIL_TIMEOUT_SECONDS,
        )
    except requests.RequestException as exc:
        raise EmailTemporarilyUnavailable(type(exc).__name__) from None
    # 409: the first attempt with this key is still running.
    if response.status_code in (409, 429) or response.status_code >= 500:
        raise EmailTemporarilyUnavailable(f"HTTP {response.status_code}")
    # A reused key: an earlier attempt was accepted, and only its reset link differed.
    if not response.ok and "idempotency_key_reused" not in response.text:
        logger.error("ScrubiMail refused email %s: HTTP %s", key, response.status_code)
