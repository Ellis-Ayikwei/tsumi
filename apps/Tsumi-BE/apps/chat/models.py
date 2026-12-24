from datetime import timedelta

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from apps.Basemodel.models import Basemodel
from backend.files import file_key, files_enabled, open_link

# A call nobody answers in this time is missed. The apps stop ringing after the same time.
RING_TIME = timedelta(seconds=45)


class MessageQuerySet(models.QuerySet):
    def with_current_runner(self):
        """The chat with the runner who is on the errand now. Messages with a runner who
        left stay out of it, so nobody reads another pair's conversation."""
        return self.filter(Q(sender=F("errand__agent")) | Q(recipient=F("errand__agent")))


class Message(Basemodel):
    """One line of an errand's chat: a text, a photo, a voice note, or a voice call and how it went.

    The app that sends a message picks its id, so sending it twice saves it once. The file of a
    photo or voice note is stored under that id (backend/files.py).
    """

    class Kind(models.TextChoices):
        TEXT = "text", "Text"
        PHOTO = "photo", "Photo"
        VOICE = "voice", "Voice note"
        CALL = "call", "Voice call"

    class CallStatus(models.TextChoices):
        RINGING = "ringing", "Ringing"
        ACTIVE = "active", "In progress"
        ENDED = "ended", "Ended"
        MISSED = "missed", "Not answered"
        DECLINED = "declined", "Declined"
        BUSY = "busy", "On another call"

    LIVE = (CallStatus.RINGING, CallStatus.ACTIVE)

    errand = models.ForeignKey("errand.Errand", on_delete=models.CASCADE, related_name="messages")
    # Who wrote or called, and who it was for.
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.TEXT)
    body = models.CharField(max_length=2000, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)

    # In pixels, so the apps can leave room for a photo before it has loaded.
    width = models.PositiveSmallIntegerField(null=True, blank=True)
    height = models.PositiveSmallIntegerField(null=True, blank=True)

    duration_ms = models.PositiveIntegerField(null=True, blank=True)
    # How loud a voice note is from start to end, one digit (0 to 9) per bar the apps draw.
    levels = models.CharField(max_length=64, null=True, blank=True)

    call_status = models.CharField(max_length=10, choices=CallStatus.choices, blank=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    # Null on an ended call when neither app reported the end, so its length is unknown.
    ended_at = models.DateTimeField(null=True, blank=True)

    objects = MessageQuerySet.as_manager()

    class Meta:
        db_table = "chat_messages"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["errand", "-created_at"], name="chat_thread_idx"),
            models.Index(fields=["recipient", "errand"], condition=Q(read_at=None), name="chat_unread_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=(Q(kind="text", call_status="", width=None, duration_ms=None) & ~Q(body=""))
                | Q(kind="photo", body="", call_status="", width__isnull=False, height__isnull=False, duration_ms=None)
                | Q(kind="voice", body="", call_status="", width=None, duration_ms__isnull=False, levels__isnull=False)
                | (Q(kind="call", body="", width=None, duration_ms=None) & ~Q(call_status="")),
                name="chat_message_matches_its_kind",
            ),
            models.UniqueConstraint(
                fields=["errand"],
                condition=Q(call_status__in=["ringing", "active"]),
                name="chat_one_live_call_per_errand",
            ),
        ]

    def __str__(self):
        return f"Message {self.id} ({self.kind})"

    @property
    def file_url(self):
        """A private link to the photo or the sound, for whoever may read this message."""
        if self.kind in (self.Kind.PHOTO, self.Kind.VOICE) and files_enabled():
            return open_link(file_key(self.sender_id, self.id))
        return None

    @property
    def rang_out(self):
        return self.call_status == self.CallStatus.RINGING and timezone.now() - self.created_at > RING_TIME
