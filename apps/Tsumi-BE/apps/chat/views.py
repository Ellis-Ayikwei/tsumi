from redis.exceptions import RedisError
from rest_framework import generics, status
from rest_framework.exceptions import Throttled
from rest_framework.pagination import CursorPagination
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from backend.files import files_enabled

from . import services
from .serializers import EndCallSerializer, MessageSerializer, NewMessageSerializer, SignalSerializer, UploadSerializer
from .turn import ice_servers


class FloodThrottle(ScopedRateThrottle):
    """Stops flooding, not fraud, so while Redis is down it lets people keep talking."""

    def allow_request(self, request, view):
        try:
            return super().allow_request(request, view)
        except RedisError:
            return True


class MessagePagination(CursorPagination):
    """Pages by time, so messages that arrive meanwhile do not shift older pages."""

    ordering = "-created_at"
    page_size = 50

    def get_paginated_response(self, data):
        response = super().get_paginated_response(data)
        response.data["can_attach"] = files_enabled()
        return response


class MessagesView(generics.ListAPIView):
    """
    GET  /chat/<errand_id>/messages/   newest first, {next, previous, results, can_attach}
    POST /chat/<errand_id>/messages/   201, or 200 if this id is already saved
         {id, body}, {id, kind: "photo", width, height} or {id, kind: "voice", duration_ms, levels}
    """

    serializer_class = MessageSerializer
    pagination_class = MessagePagination
    throttle_scope = "chat"

    def get_throttles(self):
        return [FloodThrottle()] if self.request.method == "POST" else []

    def get_queryset(self):
        errand, _ = services.get_thread(self.kwargs["errand_id"], self.request.user)
        return errand.messages.with_current_runner().select_related("sender", "errand")

    def post(self, request, errand_id):
        serializer = NewMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message, created = services.send_message(errand_id, request.user, serializer.validated_data)
        return Response(
            MessageSerializer(message).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK
        )


class UploadView(APIView):
    """
    POST /chat/<errand_id>/upload/   {id, content_type, size}: 200 with {url, headers}

    The app sends the file there with PUT and exactly these headers, then posts the message.
    412 from the storage means this file already arrived.
    """

    throttle_classes = [FloodThrottle]
    throttle_scope = "chat_upload"

    def throttled(self, request, wait):
        raise Throttled(detail="You sent a lot of photos and voice notes today. Send texts, or try again tomorrow.")

    def post(self, request, errand_id):
        serializer = UploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(services.start_upload(errand_id, request.user, serializer.validated_data))


class ReadView(APIView):
    """POST /chat/<errand_id>/read/"""

    def post(self, request, errand_id):
        services.mark_read(errand_id, request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


def _join_response(call, status_code=status.HTTP_200_OK):
    """What an app needs to take part in a call."""
    return Response({"call": MessageSerializer(call).data, "ice_servers": ice_servers()}, status=status_code)


class StartCallView(APIView):
    """POST /chat/<errand_id>/call/: 201, or 200 with the call already ringing between the two."""

    throttle_classes = [FloodThrottle]
    throttle_scope = "call"

    def post(self, request, errand_id):
        call, created = services.start_call(errand_id, request.user)
        return _join_response(call, status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class AcceptCallView(APIView):
    """POST /chat/calls/<call_id>/accept/"""

    def post(self, request, call_id):
        return _join_response(services.accept_call(call_id, request.user))


class EndCallView(APIView):
    """POST /chat/calls/<call_id>/end/ {busy}"""

    def post(self, request, call_id):
        serializer = EndCallSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        call = services.end_call(call_id, request.user, serializer.validated_data["busy"])
        return Response(MessageSerializer(call).data)


class SignalView(APIView):
    """POST /chat/calls/<call_id>/signal/ {data}"""

    throttle_classes = [FloodThrottle]
    throttle_scope = "call_signal"

    def post(self, request, call_id):
        serializer = SignalSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.pass_signal(call_id, request.user, serializer.validated_data["data"])
        return Response(status=status.HTTP_204_NO_CONTENT)
