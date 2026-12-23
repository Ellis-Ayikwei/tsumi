from rest_framework import serializers

from apps.User.serializer import PublicUserSerializer

from .models import Message


class MessageSerializer(serializers.ModelSerializer):
    sender = PublicUserSerializer(read_only=True)
    errand_title = serializers.CharField(source="errand.title", read_only=True)
    call_status = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = [
            "id",
            "errand",
            "errand_title",
            "sender",
            "kind",
            "body",
            "call_status",
            "created_at",
            "read_at",
            "answered_at",
            "ended_at",
        ]

    def get_call_status(self, obj):
        # A call stays "ringing" in the database if the caller's app closed before it could end it.
        return Message.CallStatus.MISSED if obj.rang_out else obj.call_status


class TextSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    body = serializers.CharField(max_length=2000)


class EndCallSerializer(serializers.Serializer):
    busy = serializers.BooleanField(default=False)


class SignalSerializer(serializers.Serializer):
    """A note the two apps write to each other to connect a call. Opaque to the server."""

    data = serializers.CharField(max_length=32_000, trim_whitespace=False)
