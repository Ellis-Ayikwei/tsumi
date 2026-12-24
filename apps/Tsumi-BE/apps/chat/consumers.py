import asyncio
import json
import time

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from rest_framework.renderers import JSONRenderer
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed

from .realtime import user_group
from .serializers import MessageSerializer
from .services import live_calls

SECONDS_TO_SIGN_IN = 10

# Close codes. On SIGN_IN_AGAIN the app gets a fresh token and reconnects.
BAD_FRAME = 4400
SIGN_IN_AGAIN = 4401


class RealtimeConsumer(AsyncWebsocketConsumer):
    """One open app. The server pushes; every write is a normal API request.

    The app sends {"type": "auth", "token": <access token>} first, then
    {"type": "ping"} now and then to check the line. The token goes in a message
    because URLs end up in access logs. It is the only credential (no cookies), so
    another site opening this socket has nothing to use and needs no origin check.
    """

    user_id = None
    timer = None
    closing = False

    async def connect(self):
        await self.accept()
        self._sign_out_in(SECONDS_TO_SIGN_IN)

    async def receive(self, text_data=None, bytes_data=None):
        if self.closing:
            return
        try:
            frame = json.loads(text_data or "")
            kind = frame["type"]
        except (ValueError, KeyError, TypeError):
            await self._hang_up(BAD_FRAME)
            return
        if kind == "ping":
            await self.send(text_data='{"type": "pong"}')
        elif kind == "auth" and self.user_id is None:
            await self._sign_in(str(frame.get("token")))

    async def _sign_in(self, raw_token):
        auth = JWTAuthentication()
        try:
            token = auth.get_validated_token(raw_token)
            user = await database_sync_to_async(auth.get_user)(token)
        except AuthenticationFailed:
            await self._hang_up(SIGN_IN_AGAIN)
            return
        self.user_id = user.id
        # Join before reading, so a call that starts in between is seen at least once.
        await self.channel_layer.group_add(user_group(user.id), self.channel_name)
        self._sign_out_in(token["exp"] - time.time())
        calls = await database_sync_to_async(lambda: MessageSerializer(live_calls(user), many=True).data)()
        await self.send(text_data=JSONRenderer().render({"type": "ready", "calls": calls}).decode())

    def _sign_out_in(self, seconds):
        """A socket never outlives the token that opened it."""
        if self.timer:
            self.timer.cancel()
        self.timer = asyncio.get_running_loop().call_later(
            seconds, lambda: asyncio.ensure_future(self._hang_up(SIGN_IN_AGAIN))
        )

    async def _hang_up(self, code):
        if not self.closing:
            self.closing = True
            await self.close(code=code)

    async def disconnect(self, code):
        self.closing = True
        self.timer.cancel()
        if self.user_id:
            await self.channel_layer.group_discard(user_group(self.user_id), self.channel_name)

    # Events from realtime.py, named by their "type".

    async def push(self, event):
        if not self.closing:
            await self.send(text_data=event["text"])

    async def sign_out(self, event):
        await self._hang_up(SIGN_IN_AGAIN)
