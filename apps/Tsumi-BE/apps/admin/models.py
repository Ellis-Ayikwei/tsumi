from django.conf import settings
from django.db import models

from apps.Basemodel.models import Basemodel


class StaffAction(Basemodel):
    """One thing a staff member did, written in the transaction that did it and never changed
    afterwards. A note about a person or an errand is one too."""

    class Action(models.TextChoices):
        NOTE = "note", "Left a note"
        DOWNLOADED = "downloaded", "Downloaded a list"

        ERRAND_POSTED = "errand_posted", "Posted an errand for a customer"
        ERRAND_EDITED = "errand_edited", "Changed an errand"
        ERRAND_ASSIGNED = "errand_assigned", "Gave an errand to a runner"
        ERRAND_RELEASED = "errand_released", "Took a runner off an errand"
        ERRAND_STARTED = "errand_started", "Started an errand for the runner"
        ERRAND_DELIVERED = "errand_delivered", "Marked an errand as delivered"
        ERRAND_CONFIRMED = "errand_confirmed", "Confirmed an errand and paid the runner"
        ERRAND_CANCELLED = "errand_cancelled", "Cancelled an errand and refunded it"
        DISPUTE_OPENED = "dispute_opened", "Opened a dispute"
        DISPUTE_RESOLVED = "dispute_resolved", "Decided a dispute"

        KYC_APPROVED = "kyc_approved", "Verified a runner"
        KYC_REJECTED = "kyc_rejected", "Rejected a runner's ID"
        KYC_REVOKED = "kyc_revoked", "Took a runner's verification back"

        USER_EDITED = "user_edited", "Changed someone's details"
        USER_SUSPENDED = "user_suspended", "Suspended an account"
        USER_REACTIVATED = "user_reactivated", "Reactivated an account"
        DELETION_STARTED = "deletion_started", "Started deleting an account"
        USER_MESSAGED = "user_messaged", "Sent a message"
        PASSWORD_LINK_SENT = "password_link_sent", "Sent a password link"
        BADGE_GIVEN = "badge_given", "Gave a badge"
        BADGE_TAKEN = "badge_taken", "Took a badge back"
        REVIEW_REMOVED = "review_removed", "Removed a review"
        REVIEW_RESTORED = "review_restored", "Put a review back"

        TOPUP_CREDITED = "topup_credited", "Credited a top-up"
        WITHDRAWAL_PAID = "withdrawal_paid", "Marked a withdrawal as paid"
        WITHDRAWAL_REJECTED = "withdrawal_rejected", "Rejected a withdrawal"
        WALLET_ADJUSTED = "wallet_adjusted", "Adjusted a wallet"

        AREA_SAVED = "area_saved", "Saved a service area"
        AREA_REMOVED = "area_removed", "Removed a service area"
        AREAS_IMPORTED = "areas_imported", "Imported service areas"
        TOLD_CUSTOMERS = "told_customers", "Wrote to every customer"
        TOLD_RUNNERS = "told_runners", "Wrote to every runner"

        STAFF_ADDED = "staff_added", "Added a staff member"
        STAFF_CHANGED = "staff_changed", "Changed what a staff member can do"
        STAFF_LINK = "staff_link", "Made a password link for a staff member"
        SETTINGS_CHANGED = "settings_changed", "Changed the platform settings"

    staff = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    # One of access.AREAS: who else may read this line. "owner" is for owners only.
    area = models.CharField(max_length=20)
    action = models.CharField(max_length=30, choices=Action.choices)
    # Who and which errand it was about, when it was about one.
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    errand = models.ForeignKey("errand.Errand", on_delete=models.SET_NULL, null=True, related_name="+")
    text = models.CharField(max_length=2000, blank=True)

    class Meta:
        db_table = "staff_actions"
        ordering = ["-created_at"]

    def __str__(self):
        return f"StaffAction {self.id} ({self.action})"


def record(staff, area, action, *, user_id=None, errand_id=None, text="", **fields):
    """Write down what a staff member did. Call it inside the transaction that does it."""
    return StaffAction.objects.create(
        staff=staff, area=area, action=action, user_id=user_id, errand_id=errand_id, text=text, **fields
    )
