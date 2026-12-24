import { ApiError } from "./api";

/** What the two apps write to each other to connect a call. The server passes it on unread. */
export interface Signal {
  /** The caller numbers its offers; an answer carries the number of the offer it is for. */
  description?: { type: "offer" | "answer"; sdp: string; round: number };
  candidates?: RTCIceCandidateInit[];
}

export type PeerState = "connecting" | "connected" | "failed";

const ANSWER_WITHIN = 5_000;
const RECOVER_WITHIN = 4_000;
const GIVE_UP_AFTER = 25_000;

/**
 * The sound of one call, sent straight between the two browsers (WebRTC, always encrypted).
 *
 * The caller makes every offer and the other side only answers, so they never both offer at
 * once. When the line drops, e.g. Wi-Fi to mobile data, the caller offers again.
 */
export function createPeer({
  iceServers,
  mic,
  isCaller,
  send,
  onAudio,
  onState,
}: {
  iceServers: RTCIceServer[];
  mic: MediaStream;
  isCaller: boolean;
  send: (signal: Signal) => Promise<unknown>;
  onAudio: (stream: MediaStream) => void;
  onState: (state: PeerState) => void;
}) {
  const connection = new RTCPeerConnection({ iceServers });
  let closed = false;
  let round = 0;
  let outbox: Signal = {};
  let sending = false;
  let nextOffer: ReturnType<typeof setTimeout> | undefined;
  let givingUp: ReturnType<typeof setTimeout> | undefined;

  // One step at a time: a browser's connection breaks if two are changing it at once.
  let steps: Promise<unknown> = Promise.resolve();
  const step = (work: () => Promise<unknown>) => {
    steps = steps.then(() => (closed ? undefined : work())).catch(() => undefined);
  };

  /** Whatever piles up while one signal is on its way goes out together in the next. */
  async function post(signal: Signal) {
    // A new description replaces the last one, and with it the network paths found for it.
    outbox = signal.description
      ? signal
      : { ...outbox, candidates: [...(outbox.candidates ?? []), ...(signal.candidates ?? [])] };
    if (sending) return;
    sending = true;
    while (!closed && (outbox.description || outbox.candidates)) {
      const batch = outbox;
      outbox = {};
      try {
        await send(batch);
      } catch (error) {
        const refused = error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429;
        if (refused) break; // The call is over.
        if (!outbox.description) {
          outbox = { ...batch, candidates: [...(batch.candidates ?? []), ...(outbox.candidates ?? [])] };
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    sending = false;
  }

  function offer(after = 0) {
    clearTimeout(nextOffer);
    nextOffer = setTimeout(
      () =>
        step(async () => {
          round += 1;
          const { sdp = "" } = await connection.createOffer({ iceRestart: round > 1 });
          await connection.setLocalDescription({ type: "offer", sdp });
          void post({ description: { type: "offer", sdp, round } });
          // The other app misses it if its own line was down just then.
          offer(ANSWER_WITHIN);
        }),
      after
    );
  }

  function keepTrying() {
    onState("connecting");
    givingUp ??= setTimeout(() => onState("failed"), GIVE_UP_AFTER);
  }

  connection.onicecandidate = ({ candidate }) => {
    if (candidate) void post({ candidates: [candidate.toJSON()] });
  };
  connection.ontrack = ({ streams }) => onAudio(streams[0]);
  connection.onconnectionstatechange = () => {
    const state = connection.connectionState;
    if (state === "connected") {
      clearTimeout(givingUp);
      clearTimeout(nextOffer);
      givingUp = undefined;
      onState("connected");
    } else if (state === "disconnected" || state === "failed") {
      keepTrying();
      // "disconnected" often comes back by itself; "failed" never does.
      if (isCaller) offer(state === "failed" ? 0 : RECOVER_WITHIN);
    }
  };

  mic.getAudioTracks().forEach((track) => connection.addTrack(track, mic));
  keepTrying();
  if (isCaller) offer();

  return {
    receive({ description, candidates = [] }: Signal) {
      step(async () => {
        if (description?.type === "offer" && !isCaller && description.round > round) {
          round = description.round;
          await connection.setRemoteDescription({ type: "offer", sdp: description.sdp });
          await connection.setLocalDescription();
          void post({ description: { type: "answer", sdp: connection.localDescription!.sdp, round } });
        } else if (description?.type === "answer" && isCaller && description.round === round) {
          clearTimeout(nextOffer);
          await connection.setRemoteDescription({ type: "answer", sdp: description.sdp });
        } else if (description) {
          return; // Answers an offer that has been replaced.
        }
        for (const candidate of candidates) {
          // Refused when it belongs to an earlier offer.
          await connection.addIceCandidate(candidate).catch(() => undefined);
        }
      });
    },
    close() {
      closed = true;
      clearTimeout(nextOffer);
      clearTimeout(givingUp);
      connection.onconnectionstatechange = null;
      connection.close();
    },
  };
}

export type Peer = ReturnType<typeof createPeer>;
