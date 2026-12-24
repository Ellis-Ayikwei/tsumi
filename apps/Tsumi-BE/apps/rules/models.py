from django.conf import settings
from django.db import models
from django.db.models import F, Q

from apps.Basemodel.models import Basemodel


class Rules(Basemodel):
    """Tsumi's fee and limits. Each change adds a row, so the newest row is in force
    and the others are the history. Rows are never edited."""

    # Unique, so of two people saving at the same time only one can write the next version.
    version = models.PositiveIntegerField(unique=True)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )

    # Each errand keeps the rate it was posted with.
    commission_bps = models.PositiveIntegerField()
    min_errand_price_pesewas = models.BigIntegerField()
    max_errand_price_pesewas = models.BigIntegerField()
    min_deposit_pesewas = models.BigIntegerField()
    max_deposit_pesewas = models.BigIntegerField()
    min_withdrawal_pesewas = models.BigIntegerField()
    max_active_errands = models.PositiveSmallIntegerField()
    # Off: nobody can post a new errand. Errands already posted carry on.
    accepting_errands = models.BooleanField(default=True)
    pause_note = models.CharField(max_length=200, blank=True)

    class Meta:
        db_table = "platform_rules"
        ordering = ["-version"]
        constraints = [
            models.CheckConstraint(condition=Q(commission_bps__lte=10_000), name="rules_commission_at_most_all"),
            models.CheckConstraint(
                condition=Q(min_errand_price_pesewas__gt=0)
                & Q(max_errand_price_pesewas__gte=F("min_errand_price_pesewas")),
                name="rules_errand_price_range",
            ),
            models.CheckConstraint(
                condition=Q(min_deposit_pesewas__gt=0) & Q(max_deposit_pesewas__gte=F("min_deposit_pesewas")),
                name="rules_deposit_range",
            ),
            models.CheckConstraint(condition=Q(min_withdrawal_pesewas__gt=0), name="rules_withdrawal_positive"),
            models.CheckConstraint(condition=Q(max_active_errands__gte=1), name="rules_at_least_one_errand"),
        ]

    @property
    def paused_message(self):
        """What to tell people while no new errands are taken. None when they are."""
        if self.accepting_errands:
            return None
        return f"Tsumi isn't taking new errands right now. {self.pause_note}".strip()

    def __str__(self):
        return f"Rules v{self.version}"


def current_rules():
    """The rules in force: the newest row, or the TSUMI_* environment values until someone
    changes a setting. Read on every use, so all servers follow a change at once."""
    return Rules.objects.first() or Rules(
        version=0,
        commission_bps=settings.TSUMI_COMMISSION_BPS,
        min_errand_price_pesewas=settings.TSUMI_MIN_ERRAND_PRICE_PESEWAS,
        max_errand_price_pesewas=settings.TSUMI_MAX_ERRAND_PRICE_PESEWAS,
        min_deposit_pesewas=settings.TSUMI_MIN_DEPOSIT_PESEWAS,
        max_deposit_pesewas=settings.TSUMI_MAX_DEPOSIT_PESEWAS,
        min_withdrawal_pesewas=settings.TSUMI_MIN_WITHDRAWAL_PESEWAS,
        max_active_errands=settings.TSUMI_MAX_ACTIVE_ERRANDS_PER_AGENT,
    )
