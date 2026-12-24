/** The app's open line to the realtime service (apps/Tsumi-BE/apps/chat/consumers.py). */

import type { ApiClient } from "./api";
import type { ChatMessage } from "./types";

export type RealtimeEvent =
  | { type: "ready"; calls: ChatMessage[] }
  | { type: "message"; message: ChatMessage }
  | { type: "read"; errand: string; reader: string }
  | { type: "signal"; call: string; data: string };

const SIGN_IN_AGAIN = 4401;

/**
 * Stays connected until the returned function is called. Reconnects after a drop, and tests
 * the line when the phone wakes up, because a phone that slept still shows its dead socket
 * as open. Events sent while it was down are lost, so refetch on "ready".
 */
export function connectRealtime({
  url,
  client,
  onEvent,
  onOnline,
  onSignedOut,
}: {
  url: string;
  client: ApiClient;
  onEvent: (event: RealtimeEvent) => void;
  onOnline: (online: boolean) => void;
  onSignedOut: () => void;
}): () => void {
  let socket: WebSocket | null = null;
  let stopped = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let nextPing: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  function open() {
    if (stopped || socket) return;
    clearTimeout(retry);
    let opened: WebSocket;
    try {
      opened = new WebSocket(url);
    } catch {
      // Browsers refuse an insecure address (ws://) on a secure page.
      void lost();
      return;
    }
    socket = opened;
    deadline = setTimeout(() => void lost(), 15_000);
    opened.onopen = () => opened.send(JSON.stringify({ type: "auth", token: client.tokens.access() }));
    opened.onclose = ({ code }) => {
      if (socket === opened) void lost(code);
    };
    opened.onmessage = ({ data }) => {
      if (socket !== opened) return;
      clearTimeout(deadline);
      clearTimeout(nextPing);
      nextPing = setTimeout(() => ping(10_000), 25_000);
      const event = JSON.parse(data) as RealtimeEvent | { type: "pong" };
      if (event.type === "pong") return;
      if (event.type === "ready") {
        failures = 0;
        onOnline(true);
      }
      onEvent(event);
    };
  }

  function ping(answerWithin: number) {
    clearTimeout(deadline);
    socket?.send('{"type": "ping"}');
    deadline = setTimeout(() => void lost(), answerWithin);
  }

  async function lost(code?: number) {
    clearTimeout(deadline);
    clearTimeout(nextPing);
    const dead = socket;
    socket = null;
    dead?.close();
    onOnline(false);
    // Offline while asking for a new token says nothing about the session: keep trying.
    if (code === SIGN_IN_AGAIN && !(await client.refresh().catch(() => true))) {
      if (!stopped) onSignedOut();
      return;
    }
    if (stopped) return;
    // Spread out, so that a restarted server does not get every app back in the same second.
    const wait = Math.min(30_000, 1000 * 2 ** failures++) * (0.5 + Math.random() / 2);
    clearTimeout(retry);
    retry = setTimeout(open, wait);
  }

  function wake() {
    if (document.visibilityState !== "visible") return;
    if (!socket) {
      failures = 0;
      open();
    } else if (socket.readyState === WebSocket.OPEN) {
      ping(4_000);
    }
  }

  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  open();

  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("online", wake);
    clearTimeout(retry);
    clearTimeout(nextPing);
    clearTimeout(deadline);
    const current = socket;
    socket = null;
    current?.close();
  };
}
