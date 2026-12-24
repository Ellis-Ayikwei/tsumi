import uuid

from django.conf import settings
from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.Basemodel.models import Basemodel


class CustomUserManager(BaseUserManager):
    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError("The Email field must be set")
        user = self.model(email=self.normalize_email(email).lower(), **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("user_type", User.UserType.ADMIN)
        return self.create_user(email, password, **extra_fields)


class User(AbstractUser):
    """A customer, an agent (runner) or an admin.

    `is_active=False` switches an account off: JWT authentication rejects inactive users,
    so it is locked out on its next request. Either staff suspended it, or it is being
    deleted and has an AccountDeletion. `state` tells which.
    """

    class UserType(models.TextChoices):
        CUSTOMER = "customer", "Customer"
        AGENT = "agent", "Tsumi Agent"
        ADMIN = "admin", "Admin"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    username = None
    email = models.EmailField(unique=True)
    phone_number = models.CharField(max_length=15, unique=True, null=True, blank=True)
    user_type = models.CharField(
        max_length=10, choices=UserType.choices, default=UserType.CUSTOMER, db_index=True
    )

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = CustomUserManager()

    class Meta:
        db_table = "users"
        ordering = ["-date_joined"]

    def __str__(self):
        return str(self.id)

    @property
    def is_agent(self):
        return self.user_type == self.UserType.AGENT

    @property
    def state(self):
        """One of ACCOUNT_STATES."""
        if deletion := getattr(self, "deletion", None):
            return "deleted" if deletion.done_at else "leaving"
        return "active" if self.is_active else "suspended"

    @property
    def erased_email(self):
        """What stands in place of their email address once the account is erased (deletion.py)."""
        return f"{self.pk}@deleted.invalid"

    @property
    def can_get_in(self):
        """Whether their email and password still open something: the app, or the question
        whether they want to keep their account."""
        return self.state in ("active", "leaving")


class AccountDeletion(Basemodel):
    """An account that is being deleted, or was. It is switched off from the start. Until
    `due_at` the person can change their mind, which removes this row. After that everything
    personal is erased (deletion.py), and the row stays to show when."""

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="deletion")
    # The person themselves, or the staff member they turned to.
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    due_at = models.DateTimeField()
    # What the person agreed to leave in their wallet instead of having it paid out.
    left_behind_pesewas = models.BigIntegerField(default=0)
    done_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "account_deletions"
        ordering = ["due_at"]
        constraints = [
            models.CheckConstraint(
                condition=Q(left_behind_pesewas__gte=0), name="account_deletion_left_behind_not_negative"
            ),
        ]

    def __str__(self):
        return f"AccountDeletion {self.user_id}"

    @property
    def can_be_kept(self):
        """Whether the person can still take it back by signing in. What staff started, staff stop."""
        return self.requested_by_id == self.user_id and self.due_at > timezone.now()


# User.state as filters for users.
ACCOUNT_STATES = {
    "active": Q(is_active=True),
    "suspended": Q(is_active=False, deletion=None),
    "leaving": Q(deletion__isnull=False, deletion__done_at=None),
    "deleted": Q(deletion__done_at__isnull=False),
}


def kyc_folder(user_id):
    return f"kyc/{user_id}"


def kyc_upload_path(instance, filename):
    # Random name: the original filename can contain personal data.
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "bin"
    return f"{kyc_folder(instance.user_id)}/{uuid.uuid4().hex}.{ext}"


class AgentProfile(Basemodel):
    class KycStatus(models.TextChoices):
        NOT_SUBMITTED = "not_submitted", "Not submitted"
        PENDING = "pending", "Pending review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    class IdType(models.TextChoices):
        GHANA_CARD = "ghana_card", "Ghana Card"
        PASSPORT = "passport", "Passport"
        DRIVERS_LICENSE = "drivers_license", "Driver's License"
        VOTER_ID = "voter_id", "Voter ID"

    class VehicleType(models.TextChoices):
        WALKING = "walking", "On foot"
        BICYCLE = "bicycle", "Bicycle"
        MOTORBIKE = "motorbike", "Motorbike"
        CAR = "car", "Car"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="agent_profile"
    )
    kyc_status = models.CharField(
        max_length=20, choices=KycStatus.choices, default=KycStatus.NOT_SUBMITTED, db_index=True
    )
    kyc_rejection_reason = models.CharField(max_length=500, blank=True)
    kyc_submitted_at = models.DateTimeField(null=True, blank=True)
    kyc_reviewed_at = models.DateTimeField(null=True, blank=True)
    kyc_reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    id_type = models.CharField(max_length=20, choices=IdType.choices, blank=True)
    id_number = models.CharField(max_length=50, blank=True)
    id_document = models.FileField(upload_to=kyc_upload_path, null=True, blank=True)
    selfie = models.FileField(upload_to=kyc_upload_path, null=True, blank=True)
    vehicle_type = models.CharField(
        max_length=20, choices=VehicleType.choices, default=VehicleType.MOTORBIKE
    )
    is_available = models.BooleanField(default=False)

    class Meta:
        db_table = "agent_profiles"

    def __str__(self):
        return f"AgentProfile {self.user_id}"

    @property
    def can_take_work(self):
        return self.kyc_status == self.KycStatus.APPROVED and self.user.is_active
