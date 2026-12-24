from rest_framework import serializers

from apps.chat.models import Message
from apps.dispute.models import Dispute
from apps.errand.models import Errand, ErrandEvent, EscrowHold, Rating
from apps.errand.serializers import ErrandCreateSerializer, ErrandStopSerializer
from apps.rules.models import Rules
from apps.User.access import AREAS, access_of, can
from apps.User.models import AccountDeletion, AgentProfile, User
from apps.User.serializer import UserSerializer
from apps.wallet.models import Deposit, LedgerEntry, Withdrawal

from .models import StaffAction


class AdminUserRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "phone_number", "user_type"]


class AdminAgentProfileSerializer(serializers.ModelSerializer):
    has_id_document = serializers.SerializerMethodField()
    has_selfie = serializers.SerializerMethodField()

    class Meta:
        model = AgentProfile
        fields = [
            "kyc_status",
            "kyc_rejection_reason",
            "kyc_submitted_at",
            "kyc_reviewed_at",
            "id_type",
            "id_number",
            "vehicle_type",
            "is_available",
            "has_id_document",
            "has_selfie",
        ]

    def get_has_id_document(self, obj):
        return bool(obj.id_document)

    def get_has_selfie(self, obj):
        return bool(obj.selfie)


class AccountDeletionSerializer(serializers.ModelSerializer):
    by_staff = serializers.SerializerMethodField()

    class Meta:
        model = AccountDeletion
        fields = ["created_at", "due_at", "done_at", "by_staff"]

    def get_by_staff(self, deletion):
        return deletion.requested_by_id != deletion.user_id


class AdminUserSerializer(serializers.ModelSerializer):
    agent_profile = AdminAgentProfileSerializer(read_only=True)
    # Set while the account is being deleted, and afterwards.
    deletion = AccountDeletionSerializer(read_only=True)
    balance_pesewas = serializers.IntegerField(read_only=True, allow_null=True)
    completed_errands = serializers.IntegerField(read_only=True, required=False)
    active_errands = serializers.IntegerField(read_only=True, required=False)
    avg_rating_centi = serializers.IntegerField(read_only=True, required=False, allow_null=True)

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "phone_number",
            "user_type",
            "state",
            "deletion",
            "is_staff",
            "date_joined",
            "last_login",
            "agent_profile",
            "balance_pesewas",
            "completed_errands",
            "active_errands",
            "avg_rating_centi",
        ]

    def to_representation(self, user):
        """Checking runners doesn't show their money, and seeing accounts doesn't show ID numbers."""
        data = super().to_representation(user)
        viewer = self.context["request"].user
        if not can(viewer, "see", "users"):
            data["balance_pesewas"] = None
        if data["agent_profile"] and not can(viewer, "see", "runners"):
            data["agent_profile"]["id_number"] = ""
        return data


class RunnerOptionSerializer(serializers.ModelSerializer):
    """A runner who could take an errand, with what helps to choose between them."""

    vehicle_type = serializers.CharField(source="agent_profile.vehicle_type", read_only=True)
    is_available = serializers.BooleanField(source="agent_profile.is_available", read_only=True)
    active_errands = serializers.IntegerField(read_only=True)
    completed_errands = serializers.IntegerField(read_only=True)
    avg_rating_centi = serializers.IntegerField(read_only=True, allow_null=True)

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "phone_number",
            "vehicle_type",
            "is_available",
            "active_errands",
            "completed_errands",
            "avg_rating_centi",
        ]


class AdminEventSerializer(serializers.ModelSerializer):
    actor_email = serializers.EmailField(source="actor.email", read_only=True, default=None)

    class Meta:
        model = ErrandEvent
        fields = ["from_status", "to_status", "note", "actor_email", "created_at"]


class AdminErrandSerializer(serializers.ModelSerializer):
    customer = AdminUserRefSerializer(read_only=True)
    agent = AdminUserRefSerializer(read_only=True)
    escrow_status = serializers.CharField(source="escrow.status", read_only=True, default=None)
    stops = ErrandStopSerializer(many=True, read_only=True)

    class Meta:
        model = Errand
        fields = [
            "id",
            "title",
            "errand_type",
            "status",
            "price_pesewas",
            "commission_pesewas",
            "agent_payout_pesewas",
            "commission_bps",
            "customer",
            "agent",
            "escrow_status",
            "pickup_address",
            "dropoff_address",
            "stops",
            "scheduled_for",
            "created_at",
            # Sent back with an edit, so nobody overwrites a change they haven't seen.
            "updated_at",
            "accepted_at",
            "started_at",
            "delivered_at",
            "completed_at",
            "cancelled_at",
        ]


class AdminLedgerEntrySerializer(serializers.ModelSerializer):
    wallet_kind = serializers.CharField(source="wallet.kind", read_only=True)
    wallet_owner_email = serializers.EmailField(source="wallet.user.email", read_only=True, default=None)
    # Whoever caused it. Null when it was the system, such as a top-up confirmed by Paystack.
    actor_email = serializers.EmailField(source="created_by.email", read_only=True, default=None)

    class Meta:
        model = LedgerEntry
        fields = [
            "id",
            "transfer_id",
            "entry_type",
            "amount_pesewas",
            "balance_after_pesewas",
            "wallet_kind",
            "wallet_owner_email",
            "actor_email",
            "errand",
            "memo",
            "created_at",
        ]


class DisputeDetailSerializer(serializers.ModelSerializer):
    opened_by = AdminUserRefSerializer(read_only=True)
    resolved_by_email = serializers.EmailField(source="resolved_by.email", read_only=True, default=None)

    class Meta:
        model = Dispute
        fields = [
            "id",
            "opened_by",
            "reason",
            "description",
            "status",
            "resolution",
            "refund_pesewas",
            "resolution_note",
            "resolved_by_email",
            "created_at",
            "resolved_at",
        ]


class AdminDisputeSerializer(DisputeDetailSerializer):
    errand = AdminErrandSerializer(read_only=True)

    class Meta(DisputeDetailSerializer.Meta):
        fields = ["errand", *DisputeDetailSerializer.Meta.fields]


class AdminMessageSerializer(serializers.ModelSerializer):
    """One line of a disputed errand's chat, as evidence."""

    from_runner = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = [
            "id", "from_runner", "kind", "body", "file_url", "width", "height", "duration_ms", "call_status",
            "created_at", "answered_at", "ended_at",
        ]

    def get_from_runner(self, message):
        return message.sender_id == message.errand.agent_id


class AdminDepositSerializer(serializers.ModelSerializer):
    user = AdminUserRefSerializer(source="wallet.user", read_only=True)

    class Meta:
        model = Deposit
        fields = ["id", "user", "reference", "amount_pesewas", "status", "failure_reason", "created_at", "paid_at"]


class AdminWithdrawalSerializer(serializers.ModelSerializer):
    user = AdminUserRefSerializer(source="wallet.user", read_only=True)
    balance_pesewas = serializers.IntegerField(source="wallet.balance_pesewas", read_only=True)
    reviewed_by_email = serializers.EmailField(source="reviewed_by.email", read_only=True, default=None)
    # When staff last changed the person's name, email or phone, if that was in the past week.
    # Someone who took over an account would do that before asking for its money.
    details_changed_at = serializers.DateTimeField(read_only=True, default=None)

    class Meta:
        model = Withdrawal
        fields = [
            "id",
            "user",
            "balance_pesewas",
            "amount_pesewas",
            "network",
            "momo_number",
            "status",
            "payout_reference",
            "rejection_reason",
            "reviewed_by_email",
            "details_changed_at",
            "created_at",
            "reviewed_at",
        ]


class KycDecisionSerializer(serializers.Serializer):
    # "revoke" takes back a verification that was given.
    decision = serializers.ChoiceField(choices=["approve", "reject", "revoke"])
    reason = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if attrs["decision"] != "approve" and not attrs["reason"].strip():
            raise serializers.ValidationError(
                {"reason": "Tell the runner what to fix, e.g. 'ID photo is blurry'."}
            )
        return attrs


class WithdrawalDecisionSerializer(serializers.Serializer):
    payout_reference = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    reason = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class AdjustmentSerializer(serializers.Serializer):
    amount_pesewas = serializers.IntegerField()
    memo = serializers.CharField(max_length=255)

    def validate_amount_pesewas(self, value):
        if value == 0:
            raise serializers.ValidationError("Enter a non-zero amount. Negative values debit the wallet.")
        return value


class EscrowHoldSerializer(serializers.ModelSerializer):
    class Meta:
        model = EscrowHold
        fields = ["amount_pesewas", "status", "settled_at"]


# Acting on errands and top-ups --------------------------------------------------


class NoteSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class StaffErrandSerializer(ErrandCreateSerializer):
    """An errand posted for a customer who contacted support."""

    customer = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(user_type=User.UserType.CUSTOMER, is_active=True),
        error_messages={"does_not_exist": "Choose a customer whose account is active."},
    )

    class Meta(ErrandCreateSerializer.Meta):
        fields = ["customer", *ErrandCreateSerializer.Meta.fields]
        # The same request again is a retry: create_errand() answers with the first errand.
        validators = []


class ErrandEditSerializer(ErrandCreateSerializer):
    """What staff can correct on an errand. Only the fields that change are sent."""

    # The errand's updated_at on the screen they worked from.
    seen_at = serializers.DateTimeField()
    price_pesewas = serializers.IntegerField(required=False)

    class Meta(ErrandCreateSerializer.Meta):
        fields = ["seen_at", "title", "description", "scheduled_for", "price_pesewas", "stops"]
        extra_kwargs = {"title": {"required": False}}

    def validate(self, attrs):
        return super().validate(attrs) if "stops" in attrs else attrs


class AssignSerializer(serializers.Serializer):
    runner = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(user_type=User.UserType.AGENT, is_active=True)
    )
    # Who had it on the screen the staff member acted from, so nobody is replaced unseen.
    instead_of = serializers.UUIDField(allow_null=True, default=None)


class StaffDisputeSerializer(serializers.Serializer):
    opened_for = serializers.ChoiceField(choices=["customer", "runner"])
    reason = serializers.ChoiceField(choices=Dispute.Reason.choices)
    description = serializers.CharField(max_length=2000)


class DepositCheckSerializer(serializers.Serializer):
    agreed_pesewas = serializers.IntegerField(min_value=1, allow_null=True, default=None)


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)


class MessageSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=200)
    body = serializers.CharField(max_length=1000)


class MessageToUserSerializer(MessageSerializer):
    # What it is about, so that they can open it from the message.
    errand = serializers.PrimaryKeyRelatedField(queryset=Errand.objects.all(), allow_null=True, default=None)


class AnnouncementSerializer(MessageSerializer):
    # Chosen by the form, so pressing send twice sends it once.
    id = serializers.UUIDField()
    audience = serializers.ChoiceField(choices=[User.UserType.CUSTOMER, User.UserType.AGENT])


# People and their reviews ---------------------------------------------------------


class UserEditSerializer(UserSerializer):
    """What staff can correct on someone's account."""

    vehicle_type = serializers.ChoiceField(choices=AgentProfile.VehicleType.choices, required=False)

    class Meta(UserSerializer.Meta):
        fields = ["first_name", "last_name", "email", "phone_number", "vehicle_type"]
        read_only_fields = []
        # validate_email() and validate_phone_number() say who has it already in plain words.
        extra_kwargs = {
            "first_name": {"allow_blank": False},
            "email": {"validators": []},
            "phone_number": {"validators": []},
        }

    def validate_email(self, value):
        if User.objects.filter(email=value.lower()).exclude(pk=self.instance.pk).exists():
            raise serializers.ValidationError("Another account uses this email.")
        return value.lower()


class ReviewSerializer(serializers.ModelSerializer):
    runner = AdminUserRefSerializer(source="ratee", read_only=True)
    customer = AdminUserRefSerializer(source="rater", read_only=True)
    errand_title = serializers.CharField(source="errand.title", read_only=True)

    class Meta:
        model = Rating
        fields = ["id", "stars", "comment", "runner", "customer", "errand", "errand_title", "created_at", "removed_at"]


# What staff did -------------------------------------------------------------------


class NoteTextSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=2000)


class StaffActionSerializer(serializers.ModelSerializer):
    staff = AdminUserRefSerializer(read_only=True)
    user = AdminUserRefSerializer(read_only=True)
    label = serializers.CharField(source="get_action_display", read_only=True)
    errand_title = serializers.CharField(source="errand.title", read_only=True, default=None)

    class Meta:
        model = StaffAction
        fields = ["id", "staff", "action", "label", "user", "errand", "errand_title", "text", "created_at"]


# Staff and settings -------------------------------------------------------------


class AccessField(serializers.DictField):
    """{"errands": "manage", "money": "see"}. Areas left out are closed to the person."""

    child = serializers.ChoiceField(choices=["see", "manage"])

    def to_internal_value(self, data):
        access = super().to_internal_value(data)
        if unknown := set(access) - set(AREAS):
            raise serializers.ValidationError(f"Unknown area: {', '.join(sorted(unknown))}.")
        return access


class StaffSerializer(serializers.ModelSerializer):
    is_owner = serializers.BooleanField(source="is_superuser", read_only=True)
    access = serializers.SerializerMethodField()
    # False until they open their link and choose a password.
    has_joined = serializers.BooleanField(source="has_usable_password", read_only=True)

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "is_owner",
            "access",
            "is_active",
            "has_joined",
            "date_joined",
        ]

    def get_access(self, user):
        return access_of(user)


class StaffWriteSerializer(serializers.Serializer):
    is_owner = serializers.BooleanField()
    access = AccessField()


class StaffCreateSerializer(StaffWriteSerializer):
    email = serializers.EmailField()
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)

    def validate_email(self, value):
        existing = User.objects.filter(email=value.lower()).first()
        if existing:
            raise serializers.ValidationError(
                "They are already on the staff list." if existing.is_staff
                else "A customer or runner already uses this email. Staff need their own."
            )
        return value.lower()


class RulesSerializer(serializers.ModelSerializer):
    changed_by_email = serializers.EmailField(source="changed_by.email", read_only=True, default=None)

    class Meta:
        model = Rules
        fields = [
            "version",
            "commission_bps",
            "min_errand_price_pesewas",
            "max_errand_price_pesewas",
            "min_deposit_pesewas",
            "max_deposit_pesewas",
            "min_withdrawal_pesewas",
            "max_active_errands",
            "accepting_errands",
            "pause_note",
            "changed_by_email",
            "created_at",
        ]
        read_only_fields = ["version", "created_at"]
        extra_kwargs = {
            # A fee above half of the price is a typing mistake, such as 150 for 15.0.
            "commission_bps": {"min_value": 0, "max_value": 5000},
            "min_errand_price_pesewas": {"min_value": 1},
            "max_errand_price_pesewas": {"min_value": 1},
            "min_deposit_pesewas": {"min_value": 1},
            "max_deposit_pesewas": {"min_value": 1},
            "min_withdrawal_pesewas": {"min_value": 1},
            "max_active_errands": {"min_value": 1, "max_value": 20},
            # Left out by mistake, it would end a pause.
            "accepting_errands": {"required": True},
        }

    def validate(self, attrs):
        for low, high in (
            ("min_errand_price_pesewas", "max_errand_price_pesewas"),
            ("min_deposit_pesewas", "max_deposit_pesewas"),
        ):
            if attrs[low] > attrs[high]:
                raise serializers.ValidationError({low: "The smallest amount can't be more than the largest."})
        return attrs
