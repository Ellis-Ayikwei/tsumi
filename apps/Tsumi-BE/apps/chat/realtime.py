"""Sends events to people's open apps. They travel through Redis to the realtime
service, which holds the sockets (consumers.py)."""

import asyncio

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from rest_framework.renderers import JSONRenderer


def user_group(user_id):
    return f"user.{user_id}"


@async_to_sync
async def _send(user_ids, event):
    layer = get_channel_layer()
    # Shorter than the layer's own timeout, which has to suit sockets that wait for hours.
    async with asyncio.timeout(2):
        for user_id in user_ids:
            await layer.group_send(user_group(user_id), event)


def push(user_ids, payload):
    """Tell every open app of these people, once the current transaction commits.

    Best effort: a closed app or a Redis outage loses the event, and the request
    still succeeds. Apps refetch when they reconnect, so nothing may depend on one.
    """
    text = JSONRenderer().render(payload).decode()
    transaction.on_commit(lambda: _send(user_ids, {"type": "push", "text": text}), robust=True)


def disconnect(user_id):
    """Close every socket this person has open, e.g. when their account is suspended."""
    transaction.on_commit(lambda: _send([user_id], {"type": "sign.out"}), robust=True)
