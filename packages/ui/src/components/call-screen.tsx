"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { CallView } from "../lib/calls";
import { formatDuration } from "../lib/format";
import { cn } from "../lib/utils";
import { ChevronDown, Mic, MicOff, Phone, PhoneOff } from "./icons";
import { RunnerLoader } from "./runner-loader";

interface Controls {
  call: CallView;
  answer: () => void;
  hangUp: () => void;
  toggleMute: () => void;
}

const PHASE: Record<CallView["phase"], string> = {
  incoming: "is calling you",
  calling: "Calling",
  ringing: "Ringing",
  connecting: "Connecting",
  talking: "On the line",
  reconnecting: "Weak signal, reconnecting",
};

function CallClock({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  return (
    <span role="timer" className="tabular-nums">
      {formatDuration((now - since) / 1000)}
    </span>
  );
}

function RoundAction({
  label,
  className,
  children,
  ...button
}: { label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="flex w-24 flex-col items-center gap-2 rounded-2xl text-sm outline-none focus-visible:ring-2 focus-visible:ring-white"
      {...button}
    >
      <span
        className={cn(
          "flex h-[4.5rem] w-[4.5rem] items-center justify-center rounded-full transition-transform active:scale-95 [&_svg]:size-8",
          className
        )}
      >
        {children}
      </span>
      {label}
    </button>
  );
}

/** Covers the whole app, including any open sheet. Minimise it to read the errand while talking. */
export function CallScreen({ call, answer, hangUp, toggleMute, onMinimise }: Controls & { onMinimise: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const name = useRef<HTMLHeadingElement>(null);
  const incoming = call.phase === "incoming";

  useEffect(() => {
    dialog.current?.showModal();
    // Not on a button: someone typing when a call comes in would answer it with the space bar.
    name.current?.focus();
  }, []);

  useEffect(() => {
    // A phone that locks itself cuts the call. The browser drops the lock whenever the page is hidden.
    let lock: Promise<WakeLockSentinel | undefined> | undefined;
    const stayAwake = () => {
      if (document.visibilityState !== "visible") return;
      lock = navigator.wakeLock?.request("screen").catch(() => undefined);
    };
    stayAwake();
    document.addEventListener("visibilitychange", stayAwake);
    return () => {
      document.removeEventListener("visibilitychange", stayAwake);
      void lock?.then((held) => held?.release());
    };
  }, []);

  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="call-name"
      onCancel={(event) => {
        event.preventDefault();
        onMinimise();
      }}
      // An open sheet underneath would take this touch as one outside itself, and close.
      onPointerDown={(event) => event.stopPropagation()}
      className="pointer-events-auto m-0 mx-auto h-dvh max-h-none w-full max-w-md flex-col justify-between bg-neutral-900 px-6 text-white backdrop:bg-black/70 open:flex"
    >
      <div className="pt-safe">
        <button
          type="button"
          onClick={onMinimise}
          aria-label="Minimise call"
          className="-ml-3 mt-2 flex h-12 w-12 items-center justify-center rounded-full outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white"
        >
          <ChevronDown className="h-6 w-6" />
        </button>
        <h2 id="call-name" ref={name} tabIndex={-1} className="mt-4 text-4xl font-bold tracking-tight outline-none">
          {call.name}
        </h2>
        <p role="status" className="mt-1 text-xl text-white/80">
          {PHASE[call.phase]}
        </p>
        <p className="mt-4 truncate text-sm text-white/60">{call.title}</p>
      </div>

      <div className="flex flex-col items-center gap-6 text-center">
        {call.talkingSince ? (
          <p className="text-7xl font-bold tracking-tight">
            <CallClock since={call.talkingSince} />
          </p>
        ) : (
          <RunnerLoader className="h-44" />
        )}
        {call.noApp && (
          <p className="max-w-xs text-sm text-white/80">
            {call.name} may not have Tsumi open.{call.phone && " A phone call will reach them."}
          </p>
        )}
      </div>

      <div className="pb-safe">
        <div className="mb-10 flex justify-evenly">
          {incoming ? (
            <>
              <RoundAction label="Decline" onClick={hangUp} className="bg-destructive">
                <PhoneOff />
              </RoundAction>
              <RoundAction label="Answer" onClick={answer} className="bg-[#1fa065]">
                <Phone />
              </RoundAction>
            </>
          ) : (
            <>
              <RoundAction
                label={call.muted ? "Unmute" : "Mute"}
                onClick={toggleMute}
                className={call.muted ? "bg-white text-neutral-900" : "bg-white/15"}
              >
                {call.muted ? <MicOff /> : <Mic />}
              </RoundAction>
              <RoundAction label="Hang up" onClick={hangUp} className="bg-destructive">
                <PhoneOff />
              </RoundAction>
              {call.noApp && call.phone && (
                <RoundAction
                  label="Phone them"
                  onClick={() => {
                    hangUp();
                    window.location.assign(`tel:${call.phone}`);
                  }}
                  className="bg-[#1fa065]"
                >
                  <Phone />
                </RoundAction>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>,
    document.body
  );
}

/** The minimised call, above every page. Its height is --call-bar in realtime.tsx. */
export function CallBar({ call, answer, hangUp, onOpen }: Controls & { onOpen: () => void }) {
  return (
    <div className="sticky top-0 z-40 mx-auto flex h-12 w-full max-w-md items-center gap-2 bg-brand pl-4 pr-2 text-sm text-brand-foreground">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left">
        {call.muted ? <MicOff className="h-4 w-4 shrink-0" /> : <Phone className="h-4 w-4 shrink-0" />}
        <span className="truncate font-semibold">{call.name}</span>
        <span className="shrink-0">
          {call.phase === "talking" && call.talkingSince ? <CallClock since={call.talkingSince} /> : PHASE[call.phase]}
        </span>
      </button>
      {call.phase === "incoming" && (
        <button type="button" onClick={answer} className="h-9 rounded-full bg-background px-4 font-semibold text-foreground">
          Answer
        </button>
      )}
      <button type="button" onClick={hangUp} className="h-9 rounded-full bg-destructive px-4 font-semibold text-destructive-foreground">
        {call.phase === "incoming" ? "Decline" : "Hang up"}
      </button>
    </div>
  );
}
