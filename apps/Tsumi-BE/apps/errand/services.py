"""Errand lifecycle. Every status change goes through _move() under a row lock,
so two actors racing on one errand get one winner and one 409.

    open --accept--> accepted --start--> in_progress --deliver--> delivered --confirm--> completed
      |                 |  \--release--> open              |                  |
      +--cancel---------+--cancel--> cancelled (refund)    +--dispute---------+--> disputed
                                                                     disputed --resolve--> completed | refunded

Staff who may manage errands can take every step for the runner or the customer, and only
they can take an errand back from a runner who has started it. The timeline records the
staff member, and the person they acted for is told.

Money: creating an errand moves price_pesewas from the customer's wallet into
escrow in the same transaction. completed releases agent_payout_pesewas to the
agent and commission_pesewas to the platform; cancelled and refunded return the
full price to the customer. Each hold settles exactly once. While money is held, staff
can change the price: the difference moves, so escrow always holds the prices of the
errands still running. A dispute is split by lowering the price, then paying the runner.
"""

from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Count, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.chat.models import Message
from apps.notification.services import notify
from apps.rules.models import current_rules
from apps.trust.services import evaluate_badges
from apps.User.access import can
from apps.User.models import AgentProfile, User
from apps.wallet.models import LedgerEntry, Wallet
from apps.wallet.services import system_wallet, transfer, user_wallet
from backend.api_exceptions import Conflict

from .models import Errand, ErrandEvent, ErrandStop, EscrowHold, Rating
from .pricing import split_commission

S = Errand.Status
Entry = LedgerEntry.EntryType

LEGAL_TRANSITIONS = {
    S.OPEN: {S.ACCEPTED, S.CANCELLED},
    S.ACCEPTED: {S.OPEN, S.IN_PROGRESS, S.CANCELLED},
    S.IN_PROGRESS: {S.OPEN, S.DELIVERED, S.DISPUTED, S.CANCELLED},
    S.DELIVERED: {S.COMPLETED, S.DISPUTED},
    S.DISPUTED: {S.COMPLETED, S.REFUNDED},
}

_TIMESTAMP_FIELD = {
    S.ACCEPTED: "accepted_at",
    S.IN_PROGRESS: "started_at",
    S.DELIVERED: "delivered_at",
    S.COMPLETED: "completed_at",
    S.CANCELLED: "cancelled_at",
    S.REFUNDED: "cancelled_at",
}

ACTIVE_AGENT_STATUSES = (S.ACCEPTED, S.IN_PROGRESS, S.DELIVERED)
# The runner still has something to do, so the details still matter.
EDITABLE_STATUSES = (S.OPEN, S.ACCEPTED, S.IN_PROGRESS)


def visible_errands(user):
    """Errands this user may read: staff with access to errands all; customers their
    own; agents their assigned errands plus open ones once KYC is approved."""
    unread = (
        Message.objects.with_current_runner()
        .filter(errand=OuterRef("pk"), recipient=user, read_at=None)
        .order_by()
        .values("errand")
        .annotate(n=Count("pk"))
        .values("n")
    )
    qs = (
        Errand.objects.select_related("customer", "agent")
        .prefetch_related("stops")
        .annotate(unread_messages=Coalesce(Subquery(unread), 0))
    )
    if can(user, "see", "errands"):
        return qs
    if user.is_agent:
        approved = AgentProfile.objects.filter(
            user=user, kyc_status=AgentProfile.KycStatus.APPROVED
        ).exists()
        return qs.filter(Q(agent=user) | (Q(status=S.OPEN) if approved else Q(pk__in=[])))
    return qs.filter(customer=user)


def needs_a_person():
    """Filter for errands that are stuck. No runner took it within an hour (one wanted later
    counts from an hour before its time), the runner hasn't started or finished it in a day, or
    has waited a day for the customer to confirm."""
    now = timezone.now()
    hour, day = timedelta(hours=1), timedelta(days=1)
    return (
        Q(status=S.OPEN, created_at__lte=now - hour) & (Q(scheduled_for=None) | Q(scheduled_for__lte=now + hour))
        | Q(status=S.ACCEPTED, accepted_at__lte=now - day) & (Q(scheduled_for=None) | Q(scheduled_for__lte=now))
        | Q(status=S.IN_PROGRESS, started_at__lte=now - day)
        | Q(status=S.DELIVERED, delivered_at__lte=now - day)
    )


def _move(errand, to_status, actor, note=""):
    """Caller holds a select_for_update lock on errand."""
    if to_status not in LEGAL_TRANSITIONS.get(errand.status, set()):
        raise Conflict(f"This errand is {errand.get_status_display().lower()} now. Refresh to see where it stands.")
    from_status = errand.status
    errand.status = to_status
    update_fields = ["status", "updated_at"]
    if to_status in _TIMESTAMP_FIELD:
        setattr(errand, _TIMESTAMP_FIELD[to_status], timezone.now())
        update_fields.append(_TIMESTAMP_FIELD[to_status])
    errand.save(update_fields=update_fields)
    ErrandEvent.objects.create(
        errand=errand, from_status=from_status, to_status=to_status, actor=actor, note=note
    )


def _locked_hold(errand):
    hold = EscrowHold.objects.select_for_update().get(errand=errand)
    if hold.status != EscrowHold.Status.HELD:
        raise Conflict("Escrow for this errand is already settled.")
    return hold


def _reprice(errand, price_pesewas, actor):
    """Change what an errand costs while its money is held. The difference moves between the
    customer's wallet and escrow. The fee keeps the rate the errand was posted with."""
    hold = _locked_hold(errand)
    more = price_pesewas - errand.price_pesewas
    customer_id, escrow_id = user_wallet(errand.customer_id).id, system_wallet(Wallet.Kind.ESCROW).id
    if more > 0:
        transfer(customer_id, escrow_id, more, Entry.ESCROW_HOLD, errand=errand, actor=actor)
    elif more < 0:
        transfer(escrow_id, customer_id, -more, Entry.ESCROW_REFUND, errand=errand, actor=actor)
    errand.price_pesewas = hold.amount_pesewas = price_pesewas
    errand.commission_pesewas, errand.agent_payout_pesewas = split_commission(price_pesewas, errand.commission_bps)
    errand.save(update_fields=["price_pesewas", "commission_pesewas", "agent_payout_pesewas", "updated_at"])
    hold.save(update_fields=["amount_pesewas", "updated_at"])


def _settle_escrow(errand, release_to_agent, actor):
    hold = _locked_hold(errand)
    escrow_id = system_wallet(Wallet.Kind.ESCROW).id
    if release_to_agent:
        transfer(
            escrow_id, user_wallet(errand.agent_id).id, errand.agent_payout_pesewas,
            Entry.ESCROW_RELEASE, errand=errand, actor=actor,
        )
        if errand.commission_pesewas:
            transfer(
                escrow_id, system_wallet(Wallet.Kind.PLATFORM).id, errand.commission_pesewas,
                Entry.COMMISSION, errand=errand, actor=actor,
            )
        hold.status = EscrowHold.Status.RELEASED
    else:
        transfer(
            escrow_id, user_wallet(errand.customer_id).id, hold.amount_pesewas,
            Entry.ESCROW_REFUND, errand=errand, actor=actor,
        )
        hold.status = EscrowHold.Status.REFUNDED
    hold.settled_at = timezone.now()
    hold.save(update_fields=["status", "settled_at", "updated_at"])


def _locked(errand_id):
    return Errand.objects.select_for_update().get(pk=errand_id)


def create_errand(customer, data, staff=None):
    """Create an errand and hold its price in escrow. Returns (errand, created).
    `staff` posts it for a customer who contacted support, from the customer's wallet.

    Idempotent on client_request_id: a retry returns the first errand and
    charges nothing. InsufficientFunds (402) rolls back the errand too.
    """
    data = dict(data)
    stops = data.pop("stops", [])
    client_request_id = data.get("client_request_id")
    if client_request_id:
        existing = Errand.objects.filter(customer=customer, client_request_id=client_request_id).first()
        if existing:
            return existing, False

    rules = current_rules()
    if paused := rules.paused_message:
        raise Conflict(paused)
    price = data["price_pesewas"]
    commission, payout = split_commission(price, rules.commission_bps)
    actor = staff or customer
    try:
        with transaction.atomic():
            errand = Errand.objects.create(
                customer=customer,
                commission_bps=rules.commission_bps,
                commission_pesewas=commission,
                agent_payout_pesewas=payout,
                **data,
            )
            transfer(
                user_wallet(customer.id).id, system_wallet(Wallet.Kind.ESCROW).id, price,
                Entry.ESCROW_HOLD, errand=errand, actor=actor,
            )
            # Read now that the wallet is locked: deleting an account locks it before switching it off.
            if not User.objects.filter(pk=customer.pk, is_active=True).exists():
                raise Conflict("This account is switched off, so no errand was posted.")
            EscrowHold.objects.create(errand=errand, amount_pesewas=price)
            _write_stops(errand, stops)
            ErrandEvent.objects.create(errand=errand, to_status=S.OPEN, actor=actor)
            if staff:
                notify(
                    customer.id, "support_acted", "Tsumi support posted an errand for you",
                    f"{errand.title}. GHS {price / 100:.2f} from your wallet is held until it is done.", errand,
                )
    except IntegrityError:
        if client_request_id:
            existing = Errand.objects.filter(customer=customer, client_request_id=client_request_id).first()
            if existing:
                return existing, False
        raise
    return errand, True


def _write_stops(errand, stops):
    ErrandStop.objects.bulk_create(ErrandStop(errand=errand, position=i, **stop) for i, stop in enumerate(stops))


@transaction.atomic
def edit(errand_id, staff, seen_at, stops=None, price_pesewas=None, **fields):
    """Staff correct an errand for its customer. `seen_at` is its updated_at on the screen they
    worked from, and the rest is what they changed, validated. Returns (errand, what changed),
    where the second is empty when nothing did."""
    errand = _locked(errand_id)
    if errand.updated_at != seen_at:
        raise Conflict("Something about this errand changed since you opened it. Refresh and try again.")
    if errand.status not in EDITABLE_STATUSES:
        raise Conflict(f"This errand is {errand.get_status_display().lower()}, so it can't be changed anymore.")
    changed = []
    if stops is not None and stops != list(errand.stops.values("kind", "address", "lat", "lng", "note")):
        errand.stops.all().delete()
        _write_stops(errand, stops)
        changed.append("Stops: " + ", then ".join(stop["address"] for stop in stops))
    if price_pesewas is not None and price_pesewas != errand.price_pesewas:
        if price_pesewas < errand.price_pesewas and errand.agent_id:
            raise Conflict("A runner took this errand at its price, so the price can only go up now.")
        before = errand.price_pesewas
        _reprice(errand, price_pesewas, staff)
        changed.append(
            f"Price: GHS {before / 100:.2f} to GHS {price_pesewas / 100:.2f},"
            f" the runner gets GHS {errand.agent_payout_pesewas / 100:.2f}"
        )
    for field, label in (("title", "Title"), ("description", "Notes"), ("scheduled_for", "Time")):
        if field in fields and fields[field] != getattr(errand, field):
            value = fields[field]
            if field == "scheduled_for":
                value = f"{value:%d %b %Y, %H:%M}" if value else "as soon as possible"
            changed.append(f"{label}: {value or 'removed'}")
    if changed:
        for field, value in fields.items():
            setattr(errand, field, value)
        errand.save()
        for person_id in filter(None, (errand.customer_id, errand.agent_id)):
            notify(person_id, "support_acted", "Tsumi support changed your errand", "\n".join(changed)[:1000], errand)
    return errand, changed


def _require_free_runner(agent, full_message):
    """Locks the runner's profile, so two errands reaching them at once are counted one after
    the other. Call before locking an errand: everything takes the two locks in this order."""
    profile = AgentProfile.objects.select_for_update().filter(user=agent).first()
    if not agent.is_agent or profile is None or not profile.can_take_work:
        raise PermissionDenied("Only KYC-approved runners can accept errands.")
    active = Errand.objects.filter(agent=agent, status__in=ACTIVE_AGENT_STATUSES).count()
    if active >= current_rules().max_active_errands:
        raise Conflict(full_message.format(active=active))


def _give_to(errand, agent, actor):
    errand.agent = agent
    errand.save(update_fields=["agent", "updated_at"])
    _move(errand, S.ACCEPTED, actor)
    notify(errand.customer_id, "errand_accepted", "A runner accepted your errand", errand.title, errand)


def _take_back(errand, actor, note):
    _move(errand, S.OPEN, actor, note=note)
    errand.agent = errand.accepted_at = errand.started_at = None
    errand.save(update_fields=["agent", "accepted_at", "started_at", "updated_at"])


def _tell_if_staff_acted(errand, actor, person_id, title, note):
    if actor.id != person_id:
        notify(person_id, "support_acted", title, note or errand.title, errand)


@transaction.atomic
def accept(errand_id, agent, shown_payout_pesewas=None):
    """`shown_payout_pesewas` is what the runner saw they would earn when they accepted."""
    _require_free_runner(agent, "You already have {active} active errands. Finish one before accepting another.")
    errand = _locked(errand_id)
    if errand.status != S.OPEN:
        raise Conflict("Another runner already accepted this errand.")
    if shown_payout_pesewas and errand.agent_payout_pesewas < shown_payout_pesewas:
        raise Conflict(f"This errand pays GHS {errand.agent_payout_pesewas / 100:.2f} now. Open it again to accept it.")
    _give_to(errand, agent, actor=agent)
    return errand


@transaction.atomic
def assign(errand_id, agent, staff, instead_of=None):
    """Staff give an errand to a runner. `instead_of` is the id of the runner they are taking
    it from, None when nobody has it. If someone else has it by now, nothing changes."""
    _require_free_runner(agent, "This runner already has {active} active errands. Choose another runner.")
    errand = _locked(errand_id)
    if errand.agent_id != instead_of or errand.agent_id == agent.id:
        raise Conflict("This errand's runner has changed. Refresh to see who has it now.")
    if instead_of:
        _take_back(errand, staff, note="Given to another runner")
        notify(instead_of, "support_acted", "Your errand was given to another runner", errand.title, errand)
    _give_to(errand, agent, actor=staff)
    notify(agent.id, "errand_assigned", "Tsumi support gave you an errand", errand.title, errand)
    return errand


def _require_assigned_agent(errand, user):
    if errand.agent_id != user.id and not can(user, "manage", "errands"):
        raise PermissionDenied("Only the assigned runner can do this.")


@transaction.atomic
def release(errand_id, user, note=""):
    errand = _locked(errand_id)
    _require_assigned_agent(errand, user)
    runner_id = errand.agent_id
    if errand.status == S.IN_PROGRESS and user.id == runner_id:
        raise Conflict("You have started this errand. Ask support if someone else has to finish it.")
    released_by = "Runner" if user.id == runner_id else "Tsumi support"
    _take_back(errand, user, note=note or f"{released_by} released the errand")
    notify(errand.customer_id, "errand_released", "Your errand is looking for a new runner", errand.title, errand)
    _tell_if_staff_acted(errand, user, runner_id, "Tsumi support took you off an errand", note)
    return errand


@transaction.atomic
def start(errand_id, user, note=""):
    errand = _locked(errand_id)
    _require_assigned_agent(errand, user)
    _move(errand, S.IN_PROGRESS, user, note=note)
    notify(errand.customer_id, "errand_started", "Your errand is in progress", errand.title, errand)
    _tell_if_staff_acted(errand, user, errand.agent_id, "Tsumi support started your errand for you", note)
    return errand


@transaction.atomic
def deliver(errand_id, user, note=""):
    errand = _locked(errand_id)
    _require_assigned_agent(errand, user)
    _move(errand, S.DELIVERED, user, note=note)
    notify(
        errand.customer_id, "errand_delivered",
        "Your errand is done. Confirm to pay the runner.", errand.title, errand,
    )
    _tell_if_staff_acted(errand, user, errand.agent_id, "Tsumi support marked your errand as delivered", note)
    return errand


@transaction.atomic
def confirm(errand_id, user, note=""):
    errand = _locked(errand_id)
    if errand.customer_id != user.id and not can(user, "manage", "errands"):
        raise PermissionDenied("Only the customer can confirm this errand.")
    _move(errand, S.COMPLETED, user, note=note)
    _settle_escrow(errand, release_to_agent=True, actor=user)
    notify(
        errand.agent_id, "errand_paid", "Payment released",
        f"GHS {errand.agent_payout_pesewas / 100:.2f} was added to your wallet.", errand,
    )
    _tell_if_staff_acted(
        errand, user, errand.customer_id, "Tsumi support confirmed your errand and paid the runner", note
    )
    return errand


@transaction.atomic
def cancel(errand_id, user, reason=""):
    errand = _locked(errand_id)
    if can(user, "manage", "errands"):
        pass
    elif errand.customer_id == user.id:
        if errand.status not in (S.OPEN, S.ACCEPTED):
            raise Conflict("Work has started. Open a dispute instead of cancelling.")
    else:
        raise PermissionDenied("Only the customer can cancel this errand.")
    _move(errand, S.CANCELLED, user, note=reason)
    errand.cancel_reason = reason
    errand.save(update_fields=["cancel_reason", "updated_at"])
    _settle_escrow(errand, release_to_agent=False, actor=user)
    notify(errand.customer_id, "errand_cancelled", "Errand cancelled and refunded", errand.title, errand)
    if errand.agent_id:
        notify(errand.agent_id, "errand_cancelled", "An errand you accepted was cancelled", errand.title, errand)
    return errand


def open_dispute_on(errand, user, staff=None):
    """Called by apps.dispute with the errand already locked. `staff` opens it for `user`."""
    if user.id not in (errand.customer_id, errand.agent_id):
        raise PermissionDenied("Only the customer or the assigned runner can open a dispute.")
    _move(errand, S.DISPUTED, staff or user)


def resolve_dispute_on(errand, admin, release_to_agent, note, refund_pesewas=None):
    """Called by apps.dispute with the errand already locked. With `refund_pesewas` that much
    goes back to the customer first, and the errand then costs the rest."""
    if refund_pesewas:
        if refund_pesewas >= errand.price_pesewas:
            raise ValidationError(
                {"refund_pesewas": f"Must be less than the price, GHS {errand.price_pesewas / 100:.2f}."}
            )
        _reprice(errand, errand.price_pesewas - refund_pesewas, admin)
    _move(errand, S.COMPLETED if release_to_agent else S.REFUNDED, admin, note=note)
    _settle_escrow(errand, release_to_agent=release_to_agent, actor=admin)


def rate(errand_id, customer, stars, comment=""):
    errand = Errand.objects.select_related("agent").get(pk=errand_id)
    if errand.customer_id != customer.id:
        raise PermissionDenied("Only the customer can rate this errand.")
    if errand.status != S.COMPLETED or errand.agent_id is None:
        raise Conflict("You can rate an errand once it is completed.")
    try:
        with transaction.atomic():
            # Locked, so nothing is written about someone whose account is erased at this moment.
            if User.objects.select_for_update(no_key=True).get(pk=errand.agent_id).state == "deleted":
                raise Conflict("This runner deleted their account, so they can't be rated anymore.")
            rating = Rating.objects.create(
                errand=errand, rater=customer, ratee_id=errand.agent_id, stars=stars, comment=comment
            )
    except IntegrityError:
        raise Conflict("You already rated this errand.")
    evaluate_badges(errand.agent)
    return rating
