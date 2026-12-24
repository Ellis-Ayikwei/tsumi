import json
import uuid
from datetime import timedelta
from unittest.mock import Mock, patch

import requests
from asgiref.sync import sync_to_async
from asgiref.testing import ApplicationCommunicator
from django.core.cache import cache
from django.db import IntegrityError, connection, transaction
from django.test import TestCase, TransactionTestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from redis.exceptions import RedisError
from rest_framework.test import APIClient, APITestCase
from rest_framework.throttling import ScopedRateThrottle
from rest_framework_simplejwt.tokens import AccessToken

from apps.errand.models import Errand
from apps.errand.tests import make_user
from apps.User.models import User
from backend.asgi import application

from . import turn
from .models import RING_TIME, Message

API = "/tsumi/api/v1"
Status = Errand.Status


def make_errand(customer, agent=None, status=Status.ACCEPTED):
    return Errand.objects.create(
        customer=customer, agent=agent, title="Buy rice", errand_type="shopping", status=status,
        price_pesewas=1000, commission_bps=1500, commission_pesewas=150, agent_payout_pesewas=850,
    )


class ChatTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        self.customer = make_user("customer@example.test")
        self.runner = make_user("runner@example.test", User.UserType.AGENT)
        self.stranger = make_user("stranger@example.test")
        self.errand = make_errand(self.customer, self.runner)

    def post(self, user, path, data=None):
        self.client.force_authenticate(user)
        return self.client.post(f"{API}/chat/{path}/", data or {}, format="json")

    def get(self, user, errand=None):
        self.client.force_authenticate(user)
        return self.client.get(f"{API}/chat/{(errand or self.errand).id}/messages/")

    def text(self, user, body="Hello", id=None, errand=None):
        return self.post(user, f"{(errand or self.errand).id}/messages", {"id": str(id or uuid.uuid4()), "body": body})

    def unread(self, user):
        self.client.force_authenticate(user)
        return self.client.get(f"{API}/errands/{self.errand.id}/").data["unread_messages"]


class MessageTests(ChatTestCase):
    def test_both_people_chat_and_unread_counts_follow(self):
        self.assertEqual(self.text(self.customer, "Gate B please").status_code, 201)
        self.assertEqual(self.text(self.customer, "Ask for Ama").status_code, 201)
        self.assertEqual((self.unread(self.runner), self.unread(self.customer)), (2, 0))

        seen = self.get(self.runner).data["results"]
        self.assertEqual([m["body"] for m in seen], ["Ask for Ama", "Gate B please"])
        self.assertEqual(seen[0]["sender"], {"id": str(self.customer.id), "display_name": "Test U."})
        self.assertIsNone(seen[0]["read_at"])

        self.assertEqual(self.post(self.runner, f"{self.errand.id}/read").status_code, 204)
        self.assertEqual(self.unread(self.runner), 0)
        self.assertIsNotNone(self.get(self.customer).data["results"][0]["read_at"])

    def test_reading_never_marks_your_own_messages_as_read(self):
        self.text(self.customer)
        self.post(self.customer, f"{self.errand.id}/read")
        self.assertIsNone(Message.objects.get().read_at)

    def test_only_the_customer_and_the_runner_get_in(self):
        call = Message.objects.create(
            errand=self.errand, sender=self.customer, recipient=self.runner, kind="call", call_status="ringing"
        )
        others = [
            self.stranger,
            make_user("other-runner@example.test", User.UserType.AGENT),
            make_user("admin@example.test", is_staff=True, is_superuser=True),
        ]
        paths = [f"{self.errand.id}/read", f"{self.errand.id}/call", f"calls/{call.id}/accept", f"calls/{call.id}/end"]
        for person in others:
            self.assertEqual(self.get(person).status_code, 404)
            self.assertEqual(self.text(person).status_code, 404)
            for path in paths:
                self.assertEqual(self.post(person, path).status_code, 404, path)
            self.assertEqual(self.post(person, f"calls/{call.id}/signal", {"data": "x"}).status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f"{API}/chat/{self.errand.id}/messages/").status_code, 401)
        call.refresh_from_db()
        self.assertEqual((Message.objects.count(), call.call_status), (1, "ringing"))

    def test_sending_twice_saves_once(self):
        first, again = [self.text(self.customer, "On my way", id=self.errand.id) for _ in range(2)]
        self.assertEqual((first.status_code, again.status_code), (201, 200))
        self.assertEqual(first.data, again.data)
        self.assertEqual(Message.objects.count(), 1)

    def test_an_id_someone_else_used_shows_nothing_of_theirs(self):
        taken = self.text(self.customer, "private").data["id"]
        response = self.text(self.runner, "mine", id=taken)
        self.assertEqual(response.status_code, 409)
        self.assertNotIn("private", str(response.data))
        self.assertEqual(Message.objects.get().body, "private")

    def test_empty_and_oversized_texts_are_refused(self):
        for body in ("", "   ", "x" * 2001):
            response = self.text(self.customer, body)
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.data["error"]["details"][0]["field"], "body")
        self.assertEqual(self.text(self.customer, "x" * 2000).status_code, 201)

    def test_a_finished_errand_can_be_read_but_not_written(self):
        self.text(self.customer, "Thanks")
        for status in (Status.COMPLETED, Status.DISPUTED, Status.CANCELLED, Status.REFUNDED):
            Errand.objects.update(status=status)
            self.assertEqual(len(self.get(self.runner).data["results"]), 1)
            self.assertEqual(self.text(self.runner).status_code, 409, status)
            self.assertEqual(self.post(self.runner, f"{self.errand.id}/call").status_code, 409, status)
        for status in (Status.IN_PROGRESS, Status.DELIVERED):
            Errand.objects.update(status=status)
            self.assertEqual(self.text(self.runner).status_code, 201, status)

    def test_there_is_no_chat_before_a_runner_accepts(self):
        waiting = make_errand(self.customer, status=Status.OPEN)
        self.assertEqual(self.get(self.customer, waiting).status_code, 404)
        self.assertEqual(self.text(self.customer, errand=waiting).status_code, 404)

    def test_a_replaced_runner_is_out_and_the_new_one_starts_fresh(self):
        self.text(self.customer, "The code is 4417")
        self.text(self.runner, "Got it")
        self.client.force_authenticate(self.runner)
        self.assertEqual(self.client.post(f"{API}/errands/{self.errand.id}/release/").status_code, 204)
        self.assertEqual(self.get(self.runner).status_code, 404)
        self.assertEqual(self.text(self.runner).status_code, 404)
        self.assertEqual(self.unread(self.customer), 0)

        new_runner = make_user("new-runner@example.test", User.UserType.AGENT)
        self.client.force_authenticate(new_runner)
        self.assertEqual(self.client.post(f"{API}/errands/{self.errand.id}/accept/").status_code, 200)
        self.assertEqual(self.get(new_runner).data["results"], [])
        self.assertEqual(self.get(self.customer).data["results"], [])
        self.assertEqual(self.unread(self.customer), 0)

    def test_older_pages_do_not_shift_when_messages_arrive(self):
        start = timezone.now()
        messages = Message.objects.bulk_create(
            Message(errand=self.errand, sender=self.customer, recipient=self.runner, body=str(i)) for i in range(60)
        )
        for i, message in enumerate(messages):
            Message.objects.filter(pk=message.pk).update(created_at=start - timedelta(minutes=60 - i))
        page = self.get(self.runner).data
        self.assertEqual([m["body"] for m in page["results"]], [str(i) for i in range(59, 9, -1)])
        self.text(self.customer, "new")
        self.client.force_authenticate(self.runner)
        older = self.client.get(page["next"]).data
        self.assertEqual([m["body"] for m in older["results"]], [str(i) for i in range(9, -1, -1)])
        self.assertIsNone(older["next"])

    def test_a_longer_chat_takes_no_more_queries(self):
        def queries():
            with CaptureQueriesContext(connection) as ctx:
                self.assertEqual(self.get(self.runner).status_code, 200)
            return len(ctx)

        self.text(self.customer)
        with_one = queries()
        for _ in range(20):
            self.text(self.customer)
        self.assertEqual(queries(), with_one)

    def test_flooding_is_stopped_but_reading_is_not(self):
        with patch.object(ScopedRateThrottle, "THROTTLE_RATES", {"chat": "2/min"}):
            self.assertEqual([self.text(self.customer).status_code for _ in range(3)], [201, 201, 429])
            self.assertEqual(self.get(self.customer).status_code, 200)

    @patch("apps.chat.realtime._send")
    def test_only_the_two_people_are_told_and_only_once_it_is_saved(self, send):
        with self.captureOnCommitCallbacks() as callbacks:
            self.text(self.customer, "Hi")
        send.assert_not_called()
        for callback in callbacks:
            callback()
        (people, event), _ = send.call_args
        self.assertEqual(set(people), {self.customer.id, self.runner.id})
        self.assertIn('"body":"Hi"', event["text"])

    @patch("django.core.cache.cache.get", side_effect=RedisError("redis is down"))
    @patch("apps.chat.realtime._send", side_effect=RedisError("redis is down"))
    def test_a_message_is_saved_when_redis_is_down(self, send, cache_get):
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.text(self.customer, "Still here").status_code, 201)
        send.assert_called_once()
        cache_get.assert_called_once()
        self.assertEqual(self.get(self.runner).data["results"][0]["body"], "Still here")


class CallTests(ChatTestCase):
    def start(self, user):
        return self.post(user, f"{self.errand.id}/call")

    def act(self, user, call_id, action, data=None):
        return self.post(user, f"calls/{call_id}/{action}", data)

    def test_ring_answer_hang_up(self):
        started = self.start(self.customer)
        self.assertEqual(started.status_code, 201)
        call = started.data["call"]
        self.assertEqual((call["kind"], call["call_status"], call["errand_title"]), ("call", "ringing", "Buy rice"))
        self.assertEqual(started.data["ice_servers"], turn.STUN_ONLY)

        answered = self.act(self.runner, call["id"], "accept")
        self.assertEqual((answered.status_code, answered.data["call"]["call_status"]), (200, "active"))
        self.assertIsNotNone(answered.data["call"]["answered_at"])

        ended = self.act(self.customer, call["id"], "end")
        self.assertEqual(ended.data["call_status"], "ended")
        # The other app reports the same ending.
        self.assertEqual(self.act(self.runner, call["id"], "end").data, ended.data)
        self.assertEqual(self.unread(self.runner), 0)
        self.assertEqual(len(self.get(self.runner).data["results"]), 1)

    def test_the_caller_cannot_answer_their_own_call(self):
        call_id = self.start(self.customer).data["call"]["id"]
        self.assertEqual(self.act(self.customer, call_id, "accept").status_code, 404)

    def test_only_the_first_device_answers(self):
        call_id = self.start(self.customer).data["call"]["id"]
        self.assertEqual(self.act(self.runner, call_id, "accept").status_code, 200)
        self.assertEqual(self.act(self.runner, call_id, "accept").status_code, 409)

    def test_pressing_call_twice_rings_once(self):
        first, again = self.start(self.customer), self.start(self.customer)
        self.assertEqual((first.status_code, again.status_code), (201, 200))
        self.assertEqual(first.data["call"]["id"], again.data["call"]["id"])
        self.assertEqual(Message.objects.count(), 1)

    def test_calling_each_other_at_once_connects_them(self):
        theirs, mine = self.start(self.customer), self.start(self.runner)
        self.assertEqual(mine.status_code, 200)
        self.assertEqual(mine.data["call"]["id"], theirs.data["call"]["id"])
        self.assertEqual(mine.data["call"]["call_status"], "active")

    def test_how_an_unanswered_call_ends(self):
        cases = [
            (self.customer, {}, "missed", 1),  # the caller gave up
            (self.runner, {"busy": True}, "busy", 1),
            (self.runner, {}, "declined", 0),
        ]
        for who, data, status, unread in cases:
            Message.objects.all().delete()
            call_id = self.start(self.customer).data["call"]["id"]
            self.assertEqual(self.act(who, call_id, "end", data).data["call_status"], status)
            self.assertEqual(self.unread(self.runner), unread, status)

    def test_a_call_whose_caller_vanished_stops_ringing(self):
        old = self.start(self.customer).data["call"]["id"]
        Message.objects.update(created_at=timezone.now() - RING_TIME - timedelta(seconds=1))
        self.assertEqual(self.get(self.runner).data["results"][0]["call_status"], "missed")
        self.assertEqual(self.act(self.runner, old, "accept").status_code, 409)
        self.assertEqual(self.act(self.runner, old, "signal", {"data": "x"}).status_code, 404)

        new = self.start(self.customer)
        self.assertEqual(new.status_code, 201)
        self.assertNotEqual(new.data["call"]["id"], old)
        self.assertEqual(Message.objects.get(pk=old).call_status, "missed")

    def test_a_call_both_apps_dropped_does_not_block_the_next(self):
        old = self.start(self.customer).data["call"]["id"]
        self.act(self.runner, old, "accept")
        self.assertEqual(self.start(self.runner).status_code, 201)
        old = Message.objects.get(pk=old)
        self.assertEqual((old.call_status, old.ended_at), ("ended", None))

    def test_calling_a_new_runner_closes_the_call_with_the_old_one(self):
        old = self.start(self.customer).data["call"]["id"]
        new_runner = make_user("new-runner@example.test", User.UserType.AGENT)
        Errand.objects.update(agent=new_runner)
        started = self.start(self.customer)
        self.assertEqual(started.status_code, 201)
        self.assertEqual(Message.objects.get(pk=old).call_status, "missed")
        self.assertEqual(self.act(new_runner, started.data["call"]["id"], "accept").status_code, 200)

    def test_the_database_allows_one_live_call_per_errand(self):
        self.start(self.customer)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Message.objects.create(
                errand=self.errand, sender=self.runner, recipient=self.customer, kind="call", call_status="active"
            )

    def test_setup_notes_reach_only_the_other_person_and_are_not_kept(self):
        call_id = self.start(self.customer).data["call"]["id"]
        with patch("apps.chat.realtime._send") as send, self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.act(self.runner, call_id, "signal", {"data": "v=0 secret"}).status_code, 204)
        (people, event), _ = send.call_args
        self.assertEqual(people, [self.customer.id])
        self.assertIn("v=0 secret", event["text"])
        self.assertEqual(Message.objects.get().body, "")

        self.assertEqual(self.act(self.runner, call_id, "signal", {"data": "x" * 32_001}).status_code, 400)
        self.act(self.customer, call_id, "end")
        self.assertEqual(self.act(self.runner, call_id, "signal", {"data": "x"}).status_code, 404)


@override_settings(CLOUDFLARE_TURN_KEY_ID="key-1", CLOUDFLARE_TURN_API_TOKEN="turn-secret")
class TurnTests(TestCase):
    SERVERS = [{"urls": ["turn:turn.example.test:3478"], "username": "u", "credential": "c"}]

    def setUp(self):
        cache.clear()

    @patch("apps.chat.turn.requests.post")
    def test_credentials_are_fetched_once_and_shared(self, post):
        post.return_value = Mock(json=lambda: {"iceServers": self.SERVERS})
        self.assertEqual([turn.ice_servers(), turn.ice_servers()], [self.SERVERS, self.SERVERS])
        post.assert_called_once()
        self.assertIn("/keys/key-1/credentials/generate-ice-servers", post.call_args.args[0])
        self.assertEqual(post.call_args.kwargs["headers"], {"Authorization": "Bearer turn-secret"})
        self.assertGreater(post.call_args.kwargs["json"]["ttl"], turn.CACHE_SECONDS)
        self.assertIsNotNone(post.call_args.kwargs["timeout"])

    @patch("apps.chat.turn.requests.post")
    def test_calls_still_work_without_a_relay_and_the_key_stays_out_of_the_logs(self, post):
        refused = Mock(raise_for_status=Mock(side_effect=requests.HTTPError("turn-secret refused")))
        for outcome in (requests.Timeout("turn-secret"), refused, Mock(json=lambda: {})):
            post.side_effect = [outcome]
            with self.assertLogs("apps.chat.turn", "ERROR") as logs:
                self.assertEqual(turn.ice_servers(), turn.STUN_ONLY)
            self.assertNotIn("turn-secret", str(logs.output))
        post.side_effect = [Mock(json=lambda: {"iceServers": self.SERVERS})]
        self.assertEqual(turn.ice_servers(), self.SERVERS)


class Socket(ApplicationCommunicator):
    """An open app. (channels.testing has one too, but it needs daphne installed.)"""

    def __init__(self):
        super().__init__(application, {"type": "websocket", "path": "/ws/", "headers": []})

    async def send(self, frame):
        await self.send_input({"type": "websocket.receive", "text": frame if isinstance(frame, str) else json.dumps(frame)})

    async def event(self):
        return json.loads((await self.receive_output())["text"])

    async def leave(self):
        await self.send_input({"type": "websocket.disconnect", "code": 1000})
        await self.wait()


class RealtimeTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.customer = make_user("customer@example.test")
        self.runner = make_user("runner@example.test", User.UserType.AGENT)
        self.stranger = make_user("stranger@example.test")
        self.errand = make_errand(self.customer, self.runner)

    async def open(self, user=None, token=None):
        socket = Socket()
        await socket.send_input({"type": "websocket.connect"})
        self.assertEqual((await socket.receive_output())["type"], "websocket.accept")
        if user:
            token = str(AccessToken.for_user(user))
        if token is not None:
            await socket.send({"type": "auth", "token": token})
        return socket

    async def post(self, user, path, data=None):
        client = APIClient()
        client.force_authenticate(user)
        return await sync_to_async(client.post)(f"{API}/{path}/", data or {}, format="json")

    async def assert_closed(self, socket, code, timeout=1):
        self.assertEqual(await socket.receive_output(timeout), {"type": "websocket.close", "code": code})
        await socket.leave()

    async def test_a_message_reaches_both_people_and_nobody_else(self):
        sockets = [await self.open(user) for user in (self.customer, self.runner, self.stranger)]
        for socket in sockets:
            self.assertEqual(await socket.event(), {"type": "ready", "calls": []})
        message = {"id": str(uuid.uuid4()), "body": "I am at the gate"}
        self.assertEqual((await self.post(self.runner, f"chat/{self.errand.id}/messages", message)).status_code, 201)
        for socket in sockets[:2]:
            event = await socket.event()
            self.assertEqual((event["type"], event["message"]["body"]), ("message", "I am at the gate"))
        await self.post(self.customer, f"chat/{self.errand.id}/read")
        self.assertEqual(
            await sockets[1].event(),
            {"type": "read", "errand": str(self.errand.id), "reader": str(self.customer.id)},
        )
        self.assertTrue(await sockets[2].receive_nothing())
        for socket in sockets:
            await socket.leave()

    async def test_an_app_opened_while_it_rings_hears_about_the_call(self):
        call = (await self.post(self.customer, f"chat/{self.errand.id}/call")).data["call"]
        socket = await self.open(self.runner)
        calls = (await socket.event())["calls"]
        self.assertEqual([(c["id"], c["call_status"]) for c in calls], [(call["id"], "ringing")])
        await socket.leave()

    async def test_only_a_valid_token_of_an_active_account_gets_in(self):
        expired = AccessToken.for_user(self.customer)
        expired.set_exp(lifetime=-timedelta(seconds=1))
        suspended = str(AccessToken.for_user(self.stranger))
        await User.objects.filter(pk=self.stranger.pk).aupdate(is_active=False)
        for token in (None, "", "not-a-token", str(expired), suspended):
            socket = await self.open()
            await socket.send({"type": "auth", "token": token})
            await self.assert_closed(socket, 4401)

    async def test_a_socket_that_never_signs_in_is_closed(self):
        with patch("apps.chat.consumers.SECONDS_TO_SIGN_IN", 0.05):
            await self.assert_closed(await self.open(), 4401)

    async def test_a_socket_ends_with_its_token(self):
        token = AccessToken.for_user(self.customer)
        token.set_exp(lifetime=timedelta(seconds=2))
        socket = await self.open(token=str(token))
        self.assertEqual((await socket.event())["type"], "ready")
        await self.assert_closed(socket, 4401, timeout=3)

    async def test_suspending_an_account_cuts_it_off_at_once(self):
        admin = await sync_to_async(make_user)("admin@example.test", is_staff=True, is_superuser=True)
        socket = await self.open(self.customer)
        await socket.event()
        self.assertEqual((await self.post(admin, f"admin/users/{self.customer.id}/suspend")).status_code, 200)
        await self.assert_closed(socket, 4401)

    async def test_ping_and_nonsense(self):
        socket = await self.open(self.customer)
        await socket.event()
        await socket.send({"type": "ping"})
        self.assertEqual(await socket.event(), {"type": "pong"})
        await socket.leave()
        for frame in ("{", "[]", "1", '{"kind": "ping"}'):
            socket = await self.open()
            await socket.send(frame)
            await self.assert_closed(socket, 4400)
