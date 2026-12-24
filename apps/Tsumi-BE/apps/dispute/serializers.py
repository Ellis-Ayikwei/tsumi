from rest_framework import serializers

from .models import Dispute


class DisputeSerializer(serializers.ModelSerializer):
    errand_title = serializers.CharField(source="errand.title", read_only=True)

    class Meta:
        model = Dispute
        fields = [
            "id",
            "errand",
            "errand_title",
            "reason",
            "description",
            "status",
            "resolution",
            "resolution_note",
            "created_at",
            "resolved_at",
        ]
        read_only_fields = ["status", "resolution", "resolution_note", "created_at", "resolved_at"]


class DisputeResolveSerializer(serializers.Serializer):
    resolution = serializers.ChoiceField(choices=Dispute.Resolution.choices)
    # The customer's part of a split. The runner is paid for the rest.
    refund_pesewas = serializers.IntegerField(min_value=1, allow_null=True, default=None)
    note = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if (attrs["resolution"] == Dispute.Resolution.SPLIT) != (attrs["refund_pesewas"] is not None):
            raise serializers.ValidationError({"refund_pesewas": "Enter how much goes back to the customer."})
        return attrs
