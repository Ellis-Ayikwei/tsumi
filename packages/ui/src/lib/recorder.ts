import { keepFile } from "./chat-files";
import { measure } from "./ring";

/** Same as the limit on duration_ms in apps/Tsumi-BE/apps/chat/serializers.py. */
export const LONGEST_NOTE_MS = 120_000;
const BARS = 40;

// The first of these the browser can make. Every phone plays the first and the last;
// iPhones play the other one from iOS 17.4.
const FORMATS = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/mp4"];

export interface Voice {
  id: string;
  file: Blob;
  duration_ms: number;
  /** One digit (0 to 9) per bar, from quiet to loud. */
  levels: string;
}

export interface Recording {
  /** Called ten times a second with the time so far and how loud it is, from 0 to 1. */
  onLevel: (ms: number, level: number) => void;
  /** Ends it and lets go of the microphone. */
  stop: () => void;
  /** Settles when it has ended: by stop(), at the longest a note can be, or when the phone takes the microphone away. */
  done: Promise<Voice>;
}

export const canRecord = () => typeof MediaRecorder !== "undefined";

/** Relative to the loudest moment, so a quiet voice shows too. */
function toLevels(samples: number[]): string {
  const loudest = Math.max(0.05, ...samples);
  return Array.from({ length: BARS }, (_, bar) => {
    const from = Math.floor((bar * samples.length) / BARS);
    const to = Math.max(from + 1, Math.floor(((bar + 1) * samples.length) / BARS));
    return Math.round((9 * Math.max(0, ...samples.slice(from, to))) / loudest);
  }).join("");
}

/** Starts recording. Rejects when there is no microphone to use: micProblem() says why. */
export async function startRecording(): Promise<Recording> {
  // Browsers hide mediaDevices on pages that are not served over https.
  const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
  const letGo = () => mic.getTracks().forEach((track) => track.stop());
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(mic, {
      mimeType: FORMATS.find((format) => MediaRecorder.isTypeSupported(format)),
      audioBitsPerSecond: 32_000,
    });
    recorder.start();
  } catch (error) {
    letGo();
    throw error;
  }
  const meter = measure(mic);
  const parts: Blob[] = [];
  const samples: number[] = [];
  const startedAt = performance.now();
  const soFar = () => Math.min(performance.now() - startedAt, LONGEST_NOTE_MS);
  let duration_ms = 0;

  const recording: Recording = {
    onLevel: () => undefined,
    stop() {
      if (recorder.state !== "inactive") recorder.stop();
      duration_ms ||= Math.round(soFar());
    },
    done: new Promise((resolve) => {
      recorder.ondataavailable = ({ data }) => parts.push(data);
      recorder.onstop = () => {
        recording.stop();
        clearInterval(ticks);
        document.removeEventListener("visibilitychange", onHide);
        meter.end();
        letGo();
        void awake?.then((lock) => lock?.release());
        const file = new Blob(parts, { type: recorder.mimeType.split(";")[0] });
        resolve({ id: keepFile(file), file, duration_ms, levels: toLevels(samples) });
      };
    }),
  };

  const ticks = setInterval(() => {
    const level = meter.level();
    samples.push(level);
    recording.onLevel(soFar(), level);
    if (soFar() === LONGEST_NOTE_MS) recording.stop();
  }, 100);
  // A locked phone or another app silences the microphone, so end there and keep what was said.
  const onHide = () => {
    if (document.visibilityState === "hidden") recording.stop();
  };
  document.addEventListener("visibilitychange", onHide);
  // Otherwise the screen goes dark halfway through a long note.
  const awake = navigator.wakeLock?.request("screen").catch(() => null);
  return recording;
}
