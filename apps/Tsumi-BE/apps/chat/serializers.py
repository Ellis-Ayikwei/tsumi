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
            "file_url",
            "width",
            "height",
            "duration_ms",
            "levels",
            "call_status",
            "created_at",
            "read_at",
            "answered_at",
            "ended_at",
        ]

    def get_call_status(self, obj):
        # A call stays "ringing" in the database if the caller's app closed before it could end it.
        return Message.CallStatus.MISSED if obj.rang_out else obj.call_status


class NewMessageSerializer(serializers.Serializer):
    """A text, or a photo or voice note whose file the app has already put in storage."""

    FIELDS = {"text": ["body"], "photo": ["width", "height"], "voice": ["duration_ms", "levels"]}

    id = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=list(FIELDS), default="text")
    body = serializers.CharField(max_length=2000, required=False)
    width = serializers.IntegerField(min_value=1, max_value=4096, required=False)
    height = serializers.IntegerField(min_value=1, max_value=4096, required=False)
    duration_ms = serializers.IntegerField(min_value=1, max_value=120_000, required=False)
    levels = serializers.RegexField(r"^[0-9]{1,64}$", required=False)

    def validate(self, data):
        fields = self.FIELDS[data["kind"]]
        missing = {field: "This field is required." for field in fields if field not in data}
        if missing:
            raise serializers.ValidationError(missing)
        return {field: data[field] for field in ("id", "kind", *fields)}


class UploadSerializer(serializers.Serializer):
    """The file of a photo or voice note, before it is sent. `id` is the message it is for."""

    id = serializers.UUIDField()
    content_type = serializers.ChoiceField(choices=["image/jpeg", "audio/mp4", "audio/webm"])
    size = serializers.IntegerField(min_value=1, max_value=5 * 1024 * 1024)


class EndCallSerializer(serializers.Serializer):
    busy = serializers.BooleanField(default=False)


class SignalSerializer(serializers.Serializer):
    """A note the two apps write to each other to connect a call. Opaque to the server."""

    data = serializers.CharField(max_length=32_000, trim_whitespace=False)
