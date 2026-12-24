/** Ringing sounds, made on the spot so there is no audio file to download, and a sound meter. */

let audio: AudioContext | null = null;

/** Browsers allow sound only after the person has tapped or typed, so set it up the first time they do. */
export function allowSound(): () => void {
  const allow = () => {
    audio ??= new AudioContext();
    void audio.resume();
  };
  window.addEventListener("click", allow, { once: true, capture: true });
  window.addEventListener("keydown", allow, { once: true, capture: true });
  return () => {
    window.removeEventListener("click", allow, { capture: true });
    window.removeEventListener("keydown", allow, { capture: true });
  };
}

/** `level` tells how loud a microphone is right now, from 0 to 1. Always 0 where the browser can't measure it. */
export function measure(mic: MediaStream): { level: () => number; end: () => void } {
  try {
    if (!audio) throw new Error("No sound yet");
    void audio.resume();
    const source = audio.createMediaStreamSource(mic); // Firefox refuses when it runs at another speed than the speaker.
    const meter = audio.createAnalyser();
    source.connect(meter);
    const wave = new Uint8Array(meter.fftSize);
    return {
      level() {
        meter.getByteTimeDomainData(wave);
        return wave.reduce((loudest, point) => Math.max(loudest, Math.abs(point - 128)), 0) / 128;
      },
      end: () => source.disconnect(),
    };
  } catch {
    return { level: () => 0, end: () => undefined };
  }
}

// [frequency in Hz, start, length in seconds]
const TONES = {
  // The double ring a phone network plays to a caller.
  outgoing: {
    every: 3000,
    volume: 0.04,
    shape: "sine",
    notes: [[400, 0, 0.4], [450, 0, 0.4], [400, 0.6, 0.4], [450, 0.6, 0.4]],
  },
  incoming: {
    every: 2000,
    volume: 0.2,
    shape: "triangle",
    notes: [[659, 0, 0.25], [880, 0.18, 0.25], [1319, 0.36, 0.5], [880, 0.7, 0.4]],
  },
} as const;

/** Rings until the returned function is called. */
export function ring(kind: keyof typeof TONES): () => void {
  const { every, volume, shape, notes } = TONES[kind];
  const playing: OscillatorNode[] = [];

  const play = () => {
    if (kind === "incoming") navigator.vibrate?.([400, 200, 400]);
    if (!audio) return;
    void audio.resume();
    for (const [frequency, start, length] of notes) {
      const from = audio.currentTime + start;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.type = shape;
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, from);
      gain.gain.linearRampToValueAtTime(volume, from + 0.02);
      gain.gain.setValueAtTime(volume, from + length - 0.1);
      gain.gain.linearRampToValueAtTime(0, from + length);
      tone.connect(gain).connect(audio.destination);
      tone.start(from);
      tone.stop(from + length);
      playing.push(tone);
    }
  };

  play();
  const timer = setInterval(play, every);
  return () => {
    clearInterval(timer);
    playing.forEach((tone) => tone.disconnect());
    if (kind === "incoming") navigator.vibrate?.(0);
  };
}
