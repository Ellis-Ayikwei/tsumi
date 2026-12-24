"use client";

import { useEffect, useRef, useState } from "react";

import { fileHere } from "../lib/chat-files";
import { formatDuration } from "../lib/format";
import type { ChatMessage } from "../lib/types";
import { cn } from "../lib/utils";
import { AlertCircle, ImageIcon, Pause, Play, X } from "./icons";

/** What a photo or voice note needs to be shown, sent or not. */
export type MediaFile = Pick<ChatMessage, "id"> &
  Partial<Pick<ChatMessage, "file_url" | "width" | "height" | "duration_ms" | "levels">>;

/**
 * The link to show a message's file with. Links change every hour and a new one means
 * downloading the file again, so this keeps the first until it stops working and then asks
 * for a new one (`refresh`).
 */
function useFileLink({ id, file_url }: MediaFile, refresh?: () => void) {
  const newest = fileHere(id) ?? file_url ?? "";
  const [link, setLink] = useState(newest);
  const [failed, setFailed] = useState(!newest);
  if (failed && newest !== link) {
    setLink(newest);
    setFailed(false);
  }
  return {
    link,
    failed,
    retry: () => setFailed(!link),
    onError() {
      setFailed(true);
      refresh?.();
    },
  };
}

export function ChatPhoto({
  message,
  from,
  refresh,
  className,
}: {
  message: MediaFile;
  from: string;
  refresh: () => void;
  className?: string;
}) {
  const { link, failed, retry, onError } = useFileLink(message, refresh);
  const [open, setOpen] = useState(false);
  // A long screenshot or a panorama is cut off here and whole when opened.
  const shape = Math.min(Math.max((message.width ?? 1) / (message.height ?? 1), 0.65), 1.8);
  return (
    <>
      <button
        type="button"
        onClick={() => (failed ? retry() : setOpen(true))}
        aria-label={failed ? undefined : `Open the photo from ${from}`}
        style={{ aspectRatio: shape }}
        className={cn(
          "relative flex flex-col items-center justify-center gap-1 overflow-hidden border bg-muted px-4 text-sm text-muted-foreground",
          shape < 1 ? "w-48" : "w-60",
          className
        )}
      >
        <ImageIcon className="h-8 w-8 opacity-40" aria-hidden />
        {failed ? (
          "The photo didn't load. Tap to try again."
        ) : (
          <img src={link} alt="" loading="lazy" onError={onError} className="absolute inset-0 h-full w-full object-cover" />
        )}
      </button>
      {open && <PhotoViewer link={link} from={from} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The whole photo on the whole screen. Two fingers zoom it, as on any page. */
function PhotoViewer({ link, from, onClose }: { link: string; from: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-label={`Photo from ${from}`}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black text-white"
    >
      <img src={link} alt={`Photo from ${from}`} className="h-full w-full object-contain" />
      <button
        type="button"
        onClick={() => dialog.current?.close()}
        aria-label="Close the photo"
        className="absolute right-3 top-[calc(env(safe-area-inset-top)+0.75rem)] flex h-11 w-11 items-center justify-center rounded-full bg-black/60"
      >
        <X className="h-5 w-5" />
      </button>
    </dialog>
  );
}

let playing: HTMLAudioElement | null = null;

/** For when something else needs the speaker or the microphone. */
export const pauseVoiceNotes = () => playing?.pause();

export function VoiceNote({
  message,
  mine,
  disabled,
  refresh,
  className,
}: {
  message: MediaFile;
  /** On the filled bubble of one's own messages. */
  mine?: boolean;
  disabled?: boolean;
  refresh?: () => void;
  className?: string;
}) {
  const { link, failed, retry, onError } = useFileLink(message, refresh);
  const audio = useRef<HTMLAudioElement>(null);
  const wanted = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const seconds = (message.duration_ms ?? 0) / 1000;
  const bars = [...(message.levels ?? "")];

  function play() {
    wanted.current = true;
    // Refused when the file did not load, which onError handles.
    audio.current?.play().catch(() => undefined);
  }
  // The link had run out and this is the new one, so go on with what they asked for.
  useEffect(() => {
    if (link && wanted.current) play();
  }, [link]);

  const stopped = () => {
    setIsPlaying(false);
    // A file that fails to load pauses as well, and then playing it is still what they want.
    if (!audio.current?.error) wanted.current = false;
  };
  const Icon = failed ? AlertCircle : isPlaying ? Pause : Play;
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <audio
        ref={audio}
        src={link || undefined}
        preload="none"
        onPlay={({ currentTarget }) => {
          if (playing !== currentTarget) pauseVoiceNotes();
          playing = currentTarget;
          setIsPlaying(true);
        }}
        onPause={stopped}
        onTimeUpdate={({ currentTarget }) => setAt(currentTarget.currentTime)}
        onEnded={() => {
          stopped();
          setAt(0);
        }}
        onError={() => {
          setIsPlaying(false);
          onError();
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (isPlaying) return audio.current?.pause();
          if (failed) {
            retry();
            audio.current?.load();
          }
          play();
        }}
        aria-label={isPlaying ? "Pause the voice note" : "Play the voice note"}
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-50",
          mine ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground"
        )}
      >
        <Icon className="h-5 w-5" aria-hidden />
      </button>
      <div className="min-w-0 flex-1">
        <div className="relative flex h-8 items-center justify-between rounded has-[:focus-visible]:outline has-[:focus-visible]:outline-2">
          {bars.map((level, i) => (
            <span
              key={i}
              style={{ height: `${12 + Number(level) * 9.7}%` }}
              className={cn("w-[3px] rounded-full bg-current", (i + 0.5) / bars.length > at / seconds && "opacity-35")}
            />
          ))}
          <input
            type="range"
            min={0}
            max={seconds}
            step={0.1}
            value={at}
            disabled={disabled}
            onChange={({ target }) => {
              setAt(Number(target.value));
              if (audio.current) audio.current.currentTime = Number(target.value);
            }}
            aria-label="Position in the voice note"
            aria-valuetext={`${formatDuration(at)} of ${formatDuration(seconds)}`}
            className="absolute inset-0 w-full cursor-pointer opacity-0"
          />
        </div>
        <p className="text-xs tabular-nums opacity-80">
          {failed ? "Didn't load. Tap to try again." : formatDuration(at || seconds)}
        </p>
      </div>
    </div>
  );
}
