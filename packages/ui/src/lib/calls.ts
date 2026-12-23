import { ApiError, type ApiClient } from "./api";
import { createPeer, type Peer, type Signal } from "./peer";
import { ring } from "./ring";
import type { CallJoin, ChatMessage } from "./types";

/** Same as RING_TIME in apps/Tsumi-BE/apps/chat/models.py. */
const RING_FOR = 45_000;
/** An open app answers a ring within a second or two. */
const APP_CLOSED_AFTER = 5_000;

export interface CallTarget {
  errandId: string;
  title: string;
  name: string;
  phone?: string | null;
}

/** Something to tell the person about a call. */
export interface CallNote {
  text: string;
  errandId: string;
  /** Offer an ordinary phone call instead. */
  phone?: string | null;
  /** The chat shows this too. */
  inChat?: boolean;
}

export interface CallView extends CallTarget {
  phase: "incoming" | "calling" | "ringing" | "connecting" | "talking" | "reconnecting";
  muted: boolean;
  /** When the two could first hear each other. */
  talkingSince: number | null;
  /** The other app has not said it is ringing, so it is probably closed. */
  noApp: boolean;
}

interface Session {
  view: CallView;
  isCaller: boolean;
  id: string | null; // Null until the server has answered the request to call.
  iceServers: RTCIceServer[];
  mic: MediaStream | null;
  peer: Peer | null;
  /** This device took the call, not another one of mine. */
  answering: boolean;
  /** Events that came before this app was ready for them. */
  early: (() => void)[];
  missedEvents: boolean;
  timers: ReturnType<typeof setTimeout>[];
  stopRinging: () => void;
}

const message = (error: unknown) =>
  error instanceof ApiError ? error.message : "The call could not start. Try again.";

/** Voice calls on this device, one at a time. Plain code instead of React state, so that no screen change touches a call. */
export function createCalls({
  api,
  me,
  notify,
  onAudio,
}: {
  api: ApiClient["api"];
  me: string;
  notify: (note: CallNote) => void;
  onAudio: (stream: MediaStream | null) => void;
}) {
  let session: Session | null = null;
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());

  function begin(target: CallTarget, isCaller: boolean, id: string | null): Session {
    session = {
      view: { ...target, phase: isCaller ? "calling" : "incoming", muted: false, talkingSince: null, noApp: false },
      isCaller,
      id,
      iceServers: [],
      mic: null,
      peer: null,
      answering: false,
      early: [],
      missedEvents: false,
      timers: [],
      stopRinging: () => undefined,
    };
    changed();
    return session;
  }

  function show(call: Session, change: Partial<CallView>) {
    call.view = { ...call.view, ...change };
    changed();
  }

  /** Hung up, or ended by the other side, while something was still loading. */
  const isOver = (call: Session) => session !== call;

  /** Clears the call from this device only. */
  function close(call: Session) {
    if (isOver(call)) return;
    session = null;
    call.timers.forEach(clearTimeout);
    call.stopRinging();
    call.peer?.close();
    call.mic?.getTracks().forEach((track) => track.stop());
    onAudio(null);
    changed();
  }

  /** Tells the server, which tells the other person. Repeating it is harmless. */
  async function endOnServer(id: string, busy = false) {
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        await api(`/chat/calls/${id}/end/`, { method: "POST", body: { busy }, keepalive: true });
        return;
      } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) return;
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      }
    }
  }

  function hangUp(call = session) {
    if (!call) return;
    close(call);
    if (call.id) void endOnServer(call.id);
  }

  /** False when there is no microphone to use, or the person hung up while the browser was asking. */
  async function openMic(call: Session): Promise<boolean> {
    try {
      // Browsers hide mediaDevices on pages that are not served over https.
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isOver(call)) {
        call.mic = mic;
        return true;
      }
      mic.getTracks().forEach((track) => track.stop());
    } catch (error) {
      if (!isOver(call)) {
        const { errandId, phone } = call.view;
        hangUp(call);
        const refused = error instanceof DOMException && error.name === "NotAllowedError";
        const text = refused
          ? "Allow the microphone for Tsumi in your browser's site settings to talk here."
          : "No working microphone was found on this device.";
        notify({ text, errandId, phone });
      }
    }
    return false;
  }

  function replayEarly(call: Session) {
    call.early.splice(0).forEach((event) => event());
  }

  function connect(call: Session) {
    if (call.peer || !call.mic) return;
    call.timers.forEach(clearTimeout);
    call.stopRinging();
    show(call, { phase: "connecting", noApp: false });
    call.peer = createPeer({
      iceServers: call.iceServers,
      mic: call.mic,
      isCaller: call.isCaller,
      send: (signal) =>
        api(`/chat/calls/${call.id}/signal/`, { method: "POST", body: { data: JSON.stringify(signal) } }),
      onAudio,
      onState(state) {
        const { talkingSince, errandId, phone } = call.view;
        if (state === "connected") {
          show(call, { phase: "talking", talkingSince: talkingSince ?? Date.now() });
        } else if (state === "connecting") {
          show(call, { phase: talkingSince ? "reconnecting" : "connecting" });
        } else {
          hangUp(call);
          notify({ text: talkingSince ? "The call dropped." : "The call could not connect.", errandId, phone });
        }
      },
    });
    replayEarly(call);
  }

  async function start(target: CallTarget) {
    if (session) return;
    const call = begin(target, true, null);
    // Before ringing, so nobody answers a caller they cannot hear.
    if (!(await openMic(call))) return;
    let joined: CallJoin;
    try {
      joined = await api<CallJoin>(`/chat/${target.errandId}/call/`, { method: "POST" });
    } catch (error) {
      if (isOver(call)) return;
      close(call);
      notify({ text: message(error), errandId: target.errandId, phone: target.phone });
      return;
    }
    if (isOver(call)) {
      void endOnServer(joined.call.id); // Hung up while the request was on its way.
      return;
    }
    call.id = joined.call.id;
    call.iceServers = joined.ice_servers;
    if (joined.call.call_status === "active") {
      // They were calling at the same moment, so this request answered their call.
      call.isCaller = joined.call.sender.id === me;
      call.answering = true;
      connect(call);
      return;
    }
    call.stopRinging = ring("outgoing");
    call.timers.push(
      setTimeout(() => show(call, { noApp: call.view.phase === "calling" }), APP_CLOSED_AFTER),
      setTimeout(() => {
        hangUp(call);
        const { errandId, name, phone } = target;
        notify({ text: `${name} didn't answer.`, errandId, phone, inChat: true });
      }, RING_FOR)
    );
    replayEarly(call);
  }

  async function answer() {
    const call = session;
    if (!call?.id || call.view.phase !== "incoming" || call.answering) return;
    call.answering = true;
    call.stopRinging();
    show(call, { phase: "connecting" });
    if (!(await openMic(call))) return;
    try {
      const joined = await api<CallJoin>(`/chat/calls/${call.id}/accept/`, { method: "POST" });
      if (isOver(call)) return; // Hung up meanwhile, which already told the server.
      call.iceServers = joined.ice_servers;
      connect(call);
    } catch (error) {
      if (isOver(call)) return;
      // A refusal means it stopped ringing or was answered on another device: leave that alone.
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) close(call);
      else hangUp(call);
      notify({ text: message(error), errandId: call.view.errandId });
    }
  }

  function ringHere(from: ChatMessage) {
    const target = { errandId: from.errand, title: from.errand_title, name: from.sender.display_name };
    const call = begin(target, false, from.id);
    call.stopRinging = ring("incoming");
    call.timers.push(
      setTimeout(() => {
        close(call);
        notify({ text: `You missed a call from ${target.name}.`, errandId: target.errandId, inChat: true });
      }, RING_FOR)
    );
    // The caller sees "Ringing" once an app says so.
    void api(`/chat/calls/${from.id}/signal/`, { method: "POST", body: { data: '{"ringing":true}' } }).catch(
      () => undefined
    );
  }

  /** A call began or changed. */
  function onCall(update: ChatMessage) {
    const call = session;
    const mine = update.sender.id === me;
    if (call && call.id === null && call.view.errandId === update.errand) {
      // My own request to call is on its way, and its reply says which call I am in.
      call.early.push(() => onCall(update));
      return;
    }
    if (call && call.id === update.id) {
      if (update.call_status === "active") {
        if (mine) connect(call);
        else if (!call.answering) close(call); // Answered on another of my devices.
      } else if (update.call_status !== "ringing") {
        const { name, errandId, phone } = call.view;
        close(call);
        const text = mine
          ? { missed: `${name} didn't answer.`, declined: `${name} can't talk right now.`, busy: `${name} is on another call.` }
          : { missed: `You missed a call from ${name}.` };
        const outcome = (text as Record<string, string | undefined>)[update.call_status];
        if (outcome) notify({ text: outcome, errandId, phone, inChat: true });
      }
      return;
    }
    if (update.call_status !== "ringing" || mine) return;
    if (call) void endOnServer(update.id, true);
    else ringHere(update);
  }

  /** The data comes from the other person's app, so it can be anything. */
  function onSignal(id: string, data: string) {
    const call = session;
    if (!call) return;
    if (call.id === null) {
      call.early.push(() => onSignal(id, data));
      return;
    }
    if (call.id !== id) return;
    let signal: (Signal & { ringing?: boolean }) | null;
    try {
      signal = JSON.parse(data);
    } catch {
      return;
    }
    if (signal?.ringing) {
      if (call.view.phase === "calling") show(call, { phase: "ringing", noApp: false });
    } else if (signal && call.peer) {
      call.peer.receive(signal);
    } else {
      call.early.push(() => onSignal(id, data));
    }
  }

  return {
    view: () => session?.view ?? null,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start: (target: CallTarget) => void start(target),
    answer: () => void answer(),
    hangUp: () => hangUp(),
    toggleMute() {
      if (!session) return;
      const muted = !session.view.muted;
      session.mic?.getAudioTracks().forEach((track) => (track.enabled = !muted));
      show(session, { muted });
    },
    /** The app is closing. A call that is still ringing here rings again when it reopens. */
    leave() {
      if (session?.view.phase === "incoming") close(session);
      else hangUp();
    },
    onCall,
    onSignal,
    onOffline() {
      if (session?.id) session.missedEvents = true;
    },
    /** `live` is every call this person is in or can answer. */
    onReconnect(live: ChatMessage[]) {
      if (session?.missedEvents && !live.some((call) => call.id === session?.id)) close(session);
      if (session) session.missedEvents = false;
      live.forEach(onCall);
    },
  };
}

export type Calls = ReturnType<typeof createCalls>;
