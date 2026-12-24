"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { fileHere, forgetFile, shrinkPhoto, type Photo } from "../lib/chat-files";
import { formatDuration } from "../lib/format";
import { micProblem } from "../lib/mic";
import { canRecord, LONGEST_NOTE_MS, startRecording, type Recording, type Voice } from "../lib/recorder";
import { cn } from "../lib/utils";
import { Button } from "./button";
import { pauseVoiceNotes, VoiceNote } from "./chat-media";
import { Camera, ImageIcon, Loader2, Mic, Send, Stop, Trash, X } from "./icons";
import type { Audience } from "./realtime";
import { Textarea } from "./textarea";

// One tap sends them: a runner is often on a motorbike.
const QUICK_REPLIES: Record<Audience, string[]> = {
  agent: ["I'm on my way", "I'm at the pickup", "I'm outside", "I'm stuck in traffic", "Please pick up my call"],
  customer: ["Where are you now?", "I'm coming out", "Leave it at the gate", "Please call me", "Thank you"],
};
const MAX_PHOTOS = 10;

/** A message as this device makes it. */
export interface NewMessage {
  id: string;
  kind: "text" | "photo" | "voice";
  body?: string;
  file?: Blob;
  width?: number;
  height?: number;
  duration_ms?: number;
  levels?: string;
}

interface Draft {
  text: string;
  photos: Photo[];
  recording: Recording | null;
}

// What is not sent yet, kept while the person looks something up on another page.
const drafts = new Map<string, Draft>();

function PickPhotos({
  label,
  Icon,
  camera,
  onPick,
}: {
  label: string;
  Icon: typeof Camera;
  camera?: boolean;
  onPick: (files: File[]) => void;
}) {
  return (
    <label className="flex h-11 w-10 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:text-foreground has-[:focus-visible]:outline has-[:focus-visible]:outline-2">
      <input
        type="file"
        accept="image/*"
        multiple={!camera}
        capture={camera ? "environment" : undefined}
        aria-label={label}
        className="sr-only"
        onChange={({ target }) => {
          onPick([...(target.files ?? [])]);
          target.value = ""; // So picking the same photo again counts.
        }}
      />
      <Icon className="h-6 w-6" aria-hidden />
    </label>
  );
}

/** Takes the place of the text box while someone records, and until they send or delete the note. */
function RecordingBar({
  recording,
  onSend,
  onDelete,
}: {
  recording: Recording;
  onSend: (voice: Voice) => void;
  onDelete: () => void;
}) {
  const [now, setNow] = useState({ ms: 0, levels: [] as number[] });
  const [voice, setVoice] = useState<Voice | null>(null);
  const [asked, setAsked] = useState(false);
  const ms = voice?.duration_ms ?? now.ms;

  useEffect(() => {
    recording.onLevel = (ms, level) => setNow(({ levels }) => ({ ms, levels: [...levels.slice(-59), level] }));
    void recording.done.then(setVoice);
  }, [recording]);

  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3">
      {voice && !asked && (
        <p role="status" className="w-full text-sm">
          {ms === LONGEST_NOTE_MS
            ? "A voice note can be 2 minutes long. Send this one, then record another."
            : "Recording stopped. What you said is kept."}
        </p>
      )}
      <Button
        variant="ghost"
        size="iconLg"
        className="shrink-0 [&_svg]:size-5"
        aria-label="Delete this voice note"
        onClick={() => {
          recording.stop();
          onDelete();
        }}
      >
        <Trash />
      </Button>
      {voice ? (
        <VoiceNote message={voice} className="min-w-0 flex-1 rounded-[1.375rem] bg-muted py-1.5 pl-2 pr-4" />
      ) : (
        <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted pl-4">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-destructive motion-safe:animate-pulse" aria-hidden />
          <span role="timer" aria-label="Recording" className="shrink-0 tabular-nums">
            {formatDuration(ms / 1000)}
          </span>
          <span
            className="flex h-6 min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_1.5rem)]"
            aria-hidden
          >
            {now.levels.map((level, i) => (
              <span
                key={i}
                style={{ height: `${Math.min(100, 12 + level * 160)}%` }}
                className="w-[3px] shrink-0 rounded-full bg-current"
              />
            ))}
          </span>
          <button
            type="button"
            autoFocus // The microphone that was pressed is gone.
            onClick={() => {
              setAsked(true);
              recording.stop();
            }}
            aria-label="Stop and listen"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          >
            <Stop className="h-5 w-5" />
          </button>
        </div>
      )}
      <Button
        size="iconLg"
        className="shrink-0 [&_svg]:size-5"
        aria-label="Send the voice note"
        disabled={ms < 1000} // A double tap on the microphone ends up here.
        onClick={() => {
          setAsked(true);
          recording.stop();
          void recording.done.then(onSend);
        }}
      >
        <Send />
      </Button>
    </div>
  );
}

/** Where someone writes, picks photos and records voice notes. */
export function ChatComposer({
  errandId,
  name,
  audience,
  canAttach,
  inCall,
  className,
  onSend,
}: {
  errandId: string;
  name: string;
  audience: Audience;
  canAttach: boolean;
  inCall: boolean;
  className?: string;
  onSend: (message: NewMessage) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const lastQuickReply = useRef(-Infinity);
  const [draft, setDraft] = useState(() => drafts.get(errandId) ?? { text: "", photos: [], recording: null });
  const { text, photos, recording } = draft;
  const [shrinking, setShrinking] = useState(0);
  const [startingMic, setStartingMic] = useState(false);
  const here = useRef(true);

  const change = (part: Partial<Draft>) => setDraft((now) => ({ ...now, ...part }));
  useEffect(() => {
    drafts.set(errandId, draft);
  }, [errandId, draft]);

  useLayoutEffect(() => {
    const field = box.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }, [text, recording]);

  // Leaving the chat lets go of the microphone, and so does a call. The note stays, to send or delete afterwards.
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      drafts.get(errandId)?.recording?.stop();
    };
  }, [errandId]);
  useEffect(() => {
    if (inCall) recording?.stop();
  }, [inCall, recording]);

  async function addPhotos(files: File[]) {
    const room = MAX_PHOTOS - photos.length - shrinking;
    if (files.length > room) toast(`You can send ${MAX_PHOTOS} photos at a time.`);
    const picked = files.slice(0, room);
    setShrinking((count) => count + picked.length);
    for (const file of picked) {
      try {
        const photo = await shrinkPhoto(file);
        setDraft((now) => ({ ...now, photos: [...now.photos, photo] }));
      } catch {
        toast.error("That file can't be opened as a photo here. Pick another one, or take it with the camera.");
      }
      setShrinking((count) => count - 1);
    }
  }

  function submit() {
    if (shrinking || (!text.trim() && !photos.length)) return;
    // The text goes first, as it always arrives first.
    if (text.trim()) onSend({ id: crypto.randomUUID(), kind: "text", body: text.trim() });
    photos.forEach((photo) => onSend({ ...photo, kind: "photo" }));
    change({ text: "", photos: [] });
  }

  async function record() {
    pauseVoiceNotes();
    setStartingMic(true);
    try {
      const started = await startRecording();
      if (here.current) change({ recording: started });
      else started.stop();
    } catch (error) {
      toast.error(micProblem(error));
    }
    setStartingMic(false);
  }

  if (recording) {
    return (
      <div className={className}>
        <RecordingBar
          recording={recording}
          onDelete={() => {
            change({ recording: null });
            toast("Voice note deleted.", {
              action: { label: "Undo", onClick: () => setDraft((now) => ({ ...now, recording: now.recording ?? recording })) },
            });
          }}
          onSend={(voice) => {
            onSend({ ...voice, kind: "voice" });
            change({ recording: null });
          }}
        />
      </div>
    );
  }

  const empty = !text.trim() && !photos.length && !shrinking;
  return (
    <div className={className}>
      {empty && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-3">
          {QUICK_REPLIES[audience].map((reply) => (
            <Button
              key={reply}
              variant="outline"
              className="h-10 shrink-0 rounded-full"
              onClick={({ timeStamp }) => {
                if (timeStamp - lastQuickReply.current < 1000) return; // A double tap.
                lastQuickReply.current = timeStamp;
                onSend({ id: crypto.randomUUID(), kind: "text", body: reply });
              }}
            >
              {reply}
            </Button>
          ))}
        </div>
      )}
      {(photos.length > 0 || shrinking > 0) && (
        <ul aria-label="Photos to send" className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-3">
          {photos.map(({ id }, i) => (
            <li key={id} className="relative shrink-0">
              <img src={fileHere(id)} alt={`Photo ${i + 1}`} className="h-20 w-20 rounded-xl border object-cover" />
              <button
                type="button"
                aria-label={`Remove photo ${i + 1}`}
                onClick={() => {
                  change({ photos: photos.filter((photo) => photo.id !== id) });
                  forgetFile(id);
                }}
                className="absolute right-0 top-0 flex h-10 w-10 items-start justify-end p-1"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white">
                  <X className="h-3.5 w-3.5" />
                </span>
              </button>
            </li>
          ))}
          {Array.from({ length: shrinking }, (_, i) => (
            <li key={i} className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-muted">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Preparing a photo" />
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex items-end gap-2 px-4 py-3"
      >
        <div className="relative min-w-0 flex-1">
          <Textarea
            ref={box}
            rows={1}
            value={text}
            maxLength={2000}
            placeholder="Message"
            aria-label={`Message ${name}`}
            enterKeyHint="send"
            onChange={(event) => change({ text: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              submit();
            }}
            className={cn(
              "no-scrollbar max-h-32 min-h-11 resize-none rounded-[1.375rem] py-2",
              canAttach && "pr-[5.5rem]"
            )}
          />
          {canAttach && (
            <div className="absolute bottom-0 right-1.5 flex">
              <PickPhotos label="Choose photos" Icon={ImageIcon} onPick={(files) => void addPhotos(files)} />
              <PickPhotos label="Take a photo" Icon={Camera} camera onPick={(files) => void addPhotos(files)} />
            </div>
          )}
        </div>
        {empty && canAttach && canRecord() ? (
          <Button
            type="button"
            size="iconLg"
            className="shrink-0 [&_svg]:size-5"
            aria-label="Record a voice note"
            disabled={inCall || startingMic}
            onClick={() => void record()}
          >
            <Mic />
          </Button>
        ) : (
          <Button
            type="submit"
            size="iconLg"
            className="shrink-0 [&_svg]:size-5"
            aria-label="Send"
            disabled={empty || shrinking > 0}
            onMouseDown={(event) => event.preventDefault()} // Keeps the keyboard open.
          >
            <Send />
          </Button>
        )}
      </form>
    </div>
  );
}
