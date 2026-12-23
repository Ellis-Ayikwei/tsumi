from datetime import timedelta

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from apps.Basemodel.models import Basemodel

# A call nobody answers in this time is missed. The apps stop ringing after the same time.
RING_TIME = timedelta(seconds=45)


class MessageQuerySet(models.QuerySet):
    def with_current_runner(self):
        """The chat with the runner who is on the errand now. Messages with a runner who
        left stay out of it, so nobody reads another pair's conversation."""
        return self.filter(Q(sender=F("errand__agent")) | Q(recipient=F("errand__agent")))


class Message(Basemodel):
    """One line of an errand's chat: a text, or a voice call and how it went.

    The app that sends a text picks its id, so sending it twice saves it once.
    """

    class Kind(models.TextChoices):
        TEXT = "text", "Text"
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
                condition=(Q(kind="text", call_status="") & ~Q(body=""))
                | (Q(kind="call", body="") & ~Q(call_status="")),
                name="chat_message_is_text_or_call",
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
    def rang_out(self):
        return self.call_status == self.CallStatus.RINGING and timezone.now() - self.created_at > RING_TIME
