"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import type { ApiClient } from "../lib/api";
import { createCalls, type CallTarget, type CallView } from "../lib/calls";
import { saveMessage, saveRead } from "../lib/messages";
import { connectRealtime, type RealtimeEvent } from "../lib/realtime";
import { allowSound } from "../lib/ring";
import { CallBar, CallScreen } from "./call-screen";
import { useSession } from "./session-gate";

export type Audience = "customer" | "agent";

interface Realtime {
  client: ApiClient;
  audience: Audience;
  /** False while disconnected. Nothing arrives by itself then, so poll. */
  online: boolean;
  call: CallView | null;
  startCall: (target: CallTarget) => void;
}

const RealtimeContext = createContext<Realtime | null>(null);

export const errandPath = (audience: Audience, errandId: string) =>
  `/${audience === "customer" ? "errands" : "jobs"}/${errandId}`;

const NEWS = { photo: "Sent a photo", voice: "Sent a voice note" };

const isLookingAt = (path: string) => document.visibilityState === "visible" && window.location.pathname === path;

/** Live messages and calls. Only valid inside <RealtimeProvider>. */
export function useRealtime(): Realtime {
  const realtime = useContext(RealtimeContext);
  if (!realtime) throw new Error("useRealtime must be used inside <RealtimeProvider>");
  return realtime;
}

/** Keeps the signed-in app connected on every page, so messages and calls come in anywhere. */
export function RealtimeProvider({
  client,
  url,
  audience,
  children,
}: {
  client: ApiClient;
  url: string;
  audience: Audience;
  children: React.ReactNode;
}) {
  const me = useSession().id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const speaker = useRef<HTMLAudioElement>(null);
  const [online, setOnline] = useState(false);
  const [minimised, setMinimised] = useState(false);
  const [calls] = useState(() =>
    createCalls({
      api: client.api,
      me,
      notify({ text, errandId, phone, inChat }) {
        const chat = `${errandPath(audience, errandId)}/chat`;
        if (inChat && isLookingAt(chat)) return;
        const action = phone
          ? { label: "Phone them", onClick: () => window.location.assign(`tel:${phone}`) }
          : { label: "Open", onClick: () => router.push(chat) };
        toast(text, { duration: 8_000, action: phone || inChat ? action : undefined });
      },
      onAudio(stream) {
        if (!speaker.current) return;
        speaker.current.srcObject = stream;
        if (stream) speaker.current.play().catch(() => undefined);
      },
    })
  );
  const call = useSyncExternalStore(calls.subscribe, calls.view, () => null);
  if (!call && minimised) setMinimised(false);

  useEffect(() => {
    const refreshErrands = () =>
      ["errand", "errands", "job", "jobs"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));

    function onMessage({ message }: Extract<RealtimeEvent, { type: "message" }>) {
      saveMessage(queryClient, message);
      if (message.kind === "call") calls.onCall(message);
      if (message.sender.id === me) return;
      const chat = `${errandPath(audience, message.errand)}/chat`;
      // An open chat marks it read, and that event refreshes the unread counts.
      if (isLookingAt(chat)) return;
      refreshErrands();
      if (message.kind !== "call") {
        toast(message.sender.display_name, {
          id: message.errand, // One per chat: a newer message takes the place of the last.
          description: (
            <span className="line-clamp-2 [overflow-wrap:anywhere]">
              {message.kind === "text" ? message.body : NEWS[message.kind]}
            </span>
          ),
          duration: 6_000,
          action: { label: "Open", onClick: () => router.push(chat) },
        });
      }
    }

    const disconnect = connectRealtime({
      url,
      client,
      onOnline(connected) {
        setOnline(connected);
        if (!connected) calls.onOffline();
      },
      onSignedOut: () => void queryClient.invalidateQueries({ queryKey: ["me"] }),
      onEvent(event) {
        if (event.type === "ready") {
          void queryClient.invalidateQueries({ queryKey: ["messages"] });
          calls.onReconnect(event.calls);
        } else if (event.type === "message") {
          onMessage(event);
        } else if (event.type === "read") {
          saveRead(queryClient, event.errand, event.reader);
          if (event.reader === me) refreshErrands();
        } else if (event.type === "signal") {
          calls.onSignal(event.call, event.data);
        }
      },
    });
    const forgetSound = allowSound();
    window.addEventListener("pagehide", calls.leave);
    return () => {
      disconnect();
      forgetSound();
      window.removeEventListener("pagehide", calls.leave);
      calls.leave();
    };
  }, [audience, calls, client, me, queryClient, router, url]);

  const controls = { answer: calls.answer, hangUp: calls.hangUp, toggleMute: calls.toggleMute };
  return (
    <RealtimeContext.Provider value={{ client, audience, online, call, startCall: calls.start }}>
      <div style={call && minimised ? ({ "--call-bar": "3rem" } as React.CSSProperties) : undefined}>
        {call && minimised && <CallBar call={call} onOpen={() => setMinimised(false)} {...controls} />}
        {children}
      </div>
      {call && !minimised && <CallScreen call={call} onMinimise={() => setMinimised(true)} {...controls} />}
      <audio ref={speaker} autoPlay playsInline className="hidden" />
    </RealtimeContext.Provider>
  );
}
