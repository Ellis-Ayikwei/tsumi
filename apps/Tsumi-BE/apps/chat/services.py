"""Chat and voice calls between an errand's customer and its current runner.

Open while the runner is working on the errand, the same time their phone numbers
are shared; readable by both of them after that.

A call is a message with a status:

    ringing --accept--> active --end--> ended
       |---caller gives up, or nobody answers---> missed
       |---other person says no-----------------> declined
       `---other person is on another call------> busy

The apps set the audio up between themselves (WebRTC). The server only passes their
setup notes along and never hears the call.
"""

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.errand.models import Errand
from apps.errand.services import ACTIVE_AGENT_STATUSES
from backend.api_exceptions import Conflict, FilesNotConfigured
from backend.files import file_key, files_enabled, upload_link

from .models import RING_TIME, Message
from .realtime import push
from .serializers import MessageSerializer

Call = Message.CallStatus


def get_thread(errand_id, user, for_writing=False):
    """(errand, the other person) for its customer and current runner; 404 for anyone else.

    for_writing also locks the errand, so a message cannot reach a runner who is
    being taken off it, and refuses once the errand is no longer active.
    """
    threads = Errand.objects.select_related("customer", "agent").filter(
        Q(customer=user) | Q(agent=user), agent__isnull=False
    )
    if for_writing:
        threads = threads.select_for_update(of=("self",))
    errand = threads.filter(pk=errand_id).first()
    if errand is None:
        raise NotFound("This chat does not exist.")
    if for_writing and errand.status not in ACTIVE_AGENT_STATUSES:
        raise Conflict("This chat is closed because the errand is no longer active.")
    return errand, errand.agent if user.id == errand.customer_id else errand.customer


def _push_message(message):
    """Both people get it, so the sender's other open apps stay in step."""
    push([message.sender_id, message.recipient_id], {"type": "message", "message": MessageSerializer(message).data})


@transaction.atomic
def start_upload(errand_id, sender, upload):
    """Where the sender's phone puts the file of a message, before it sends the message."""
    get_thread(errand_id, sender, for_writing=True)
    if not files_enabled():
        raise FilesNotConfigured()
    return upload_link(file_key(sender.id, upload["id"]), upload["content_type"], upload["size"])


def send_message(errand_id, sender, new):
    """Returns (message, created). A repeated id returns the saved message."""
    try:
        with transaction.atomic():
            errand, other = get_thread(errand_id, sender, for_writing=True)
            message = Message.objects.create(errand=errand, sender=sender, recipient=other, **new)
            _push_message(message)
    except IntegrityError:
        message = Message.objects.filter(pk=new["id"], errand_id=errand_id, sender=sender).first()
        if message is None:
            raise Conflict("Could not save this message. Send it again.")
        return message, False
    return message, True


def mark_read(errand_id, user):
    errand, other = get_thread(errand_id, user)
    if errand.messages.filter(recipient=user, read_at=None).update(read_at=timezone.now()):
        push([user.id, other.id], {"type": "read", "errand": errand.id, "reader": user.id})


def live_calls(user):
    """Calls this person is in or can still answer."""
    return Message.objects.select_related("sender", "errand").filter(
        Q(sender=user) | Q(recipient=user),
        Q(call_status=Call.ACTIVE) | Q(call_status=Call.RINGING, created_at__gt=timezone.now() - RING_TIME),
    )


def _answer(call):
    call.call_status = Call.ACTIVE
    call.answered_at = call.read_at = timezone.now()
    call.save(update_fields=["call_status", "answered_at", "read_at", "updated_at"])
    _push_message(call)
    return call


def _finish(call, status, ended_at):
    call.call_status = status
    call.ended_at = ended_at
    if status == Call.DECLINED:
        # They saw it. Missed and busy calls stay unread, so they show up as calls to return.
        call.read_at = ended_at
    call.save(update_fields=["call_status", "ended_at", "read_at", "updated_at"])
    _push_message(call)
    return call


@transaction.atomic
def start_call(errand_id, caller):
    """Returns (call, created). An errand has one live call: calling someone who is
    already calling you joins their call, and pressing call twice rings once."""
    errand, other = get_thread(errand_id, caller, for_writing=True)
    live = errand.messages.select_related("sender", "errand").filter(call_status__in=Message.LIVE).first()
    if live and live.call_status == Call.RINGING and not live.rang_out:
        if live.sender_id == other.id:
            return _answer(live), False
        if live.recipient_id == other.id:
            return live, False
    if live and live.call_status == Call.ACTIVE:
        # Neither app reported the end (closed or crashed), so its length is unknown.
        _finish(live, Call.ENDED, ended_at=None)
    elif live:
        _finish(live, Call.MISSED, ended_at=timezone.now())
    call = Message.objects.create(
        errand=errand, sender=caller, recipient=other, kind=Message.Kind.CALL, call_status=Call.RINGING
    )
    _push_message(call)
    return call, True


def _lock_call(call_id, whose):
    call = (
        Message.objects.select_related("sender", "errand")
        .select_for_update(of=("self",))
        .filter(whose, pk=call_id, kind=Message.Kind.CALL)
        .first()
    )
    if call is None:
        raise NotFound("This call does not exist.")
    return call


@transaction.atomic
def accept_call(call_id, user):
    """The first device to answer gets the call. Any other is told it stopped ringing."""
    call = _lock_call(call_id, Q(recipient=user))
    if call.call_status != Call.RINGING or call.rang_out:
        raise Conflict("This call is no longer ringing.")
    return _answer(call)


@transaction.atomic
def end_call(call_id, user, busy=False):
    """Hang up, give up or say no. Ending a finished call changes nothing, so both apps may report it."""
    call = _lock_call(call_id, Q(sender=user) | Q(recipient=user))
    if call.call_status not in Message.LIVE:
        return call
    if call.call_status == Call.ACTIVE:
        status = Call.ENDED
    elif user.id == call.sender_id or call.rang_out:
        status = Call.MISSED
    else:
        status = Call.BUSY if busy else Call.DECLINED
    return _finish(call, status, ended_at=timezone.now())


def pass_signal(call_id, user, data):
    """Hand one app's setup note to the other person's apps. It is not read or stored here."""
    call = live_calls(user).filter(pk=call_id).first()
    if call is None:
        raise NotFound("This call is over.")
    other_id = call.recipient_id if user.id == call.sender_id else call.sender_id
    push([other_id], {"type": "signal", "call": call.id, "data": data})
