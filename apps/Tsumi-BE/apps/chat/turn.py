"""Servers that help two phones connect a call.

STUN only tells a phone its public address, which is enough on most Wi-Fi. Mobile
networks usually block direct connections between phones, so those calls need TURN:
Cloudflare relays the (still encrypted) audio.
"""

import logging

import requests
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

STUN_ONLY = [{"urls": ["stun:stun.cloudflare.com:3478"]}]
CACHE_KEY = "chat-ice-servers"
CACHE_SECONDS = 60 * 60
# Longer than the cache time plus any call, since a relay stops when its credential expires.
CREDENTIAL_SECONDS = 6 * 60 * 60


def ice_servers():
    """RTCPeerConnection iceServers. Falls back to STUN when TURN is not set up or not answering."""
    if not settings.CLOUDFLARE_TURN_KEY_ID:
        return STUN_ONLY
    servers = cache.get(CACHE_KEY)
    if servers:
        return servers
    try:
        response = requests.post(
            f"{settings.CLOUDFLARE_TURN_BASE_URL}/keys/{settings.CLOUDFLARE_TURN_KEY_ID}"
            "/credentials/generate-ice-servers",
            json={"ttl": CREDENTIAL_SECONDS},
            headers={"Authorization": f"Bearer {settings.CLOUDFLARE_TURN_API_TOKEN}"},
            timeout=settings.CLOUDFLARE_TURN_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        servers = response.json()["iceServers"]
    except (requests.RequestException, ValueError, KeyError) as exc:
        logger.error("No TURN credentials (%s); calls on mobile data may not connect", type(exc).__name__)
        return STUN_ONLY
    cache.set(CACHE_KEY, servers, CACHE_SECONDS)
    return servers
