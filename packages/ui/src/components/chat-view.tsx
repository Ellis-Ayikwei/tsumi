"use client";

import {
  useInfiniteQuery,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ApiError, qs } from "../lib/api";
import { formatDuration } from "../lib/format";
import { saveMessage } from "../lib/messages";
import type { ChatMessage, ChatPage, Errand, ErrandStatus } from "../lib/types";
import { cn } from "../lib/utils";
import { Button } from "./button";
import { AlertCircle, Phone, PhoneOff, Send } from "./icons";
import { AppHeader } from "./mobile-shell";
import { errandPath, useRealtime, type Audience } from "./realtime";
import { useSession } from "./session-gate";
import { EmptyState, ErrorState, LoadingList } from "./states";
import { Textarea } from "./textarea";

// Same as ACTIVE_AGENT_STATUSES in apps/Tsumi-BE/apps/errand/services.py. The chat is read-only after them.
const OPEN: ErrandStatus[] = ["accepted", "in_progress", "delivered"];

// One tap sends them: a runner is often on a motorbike.
const QUICK_REPLIES: Record<Audience, string[]> = {
  agent: ["I'm on my way", "I'm at the pickup", "I'm outside", "I'm stuck in traffic", "Please pick up my call"],
  customer: ["Where are you now?", "I'm coming out", "Leave it at the gate", "Please call me", "Thank you"],
};

const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });
const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Accra" });

interface Unsent {
  id: string;
  body: string;
  created_at: string;
}

type Line = Pick<ChatMessage, "id" | "kind" | "body" | "created_at"> & {
  mine: boolean;
  /** The saved message. Missing while a text is still on this device. */
  saved?: ChatMessage;
  failed?: boolean;
};

// Half-written texts, kept while the person looks something up on another page.
const drafts = new Map<string, string>();

/** iPhones lay the keyboard over the page. This is the height left above it, or null when nothing is covered. */
function useHeightAboveKeyboard() {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const visible = window.visualViewport;
    if (!visible) return;
    const measure = () => {
      const covered = visible.scale === 1 && document.documentElement.clientHeight - visible.height > 100;
      setHeight(covered ? visible.height : null);
    };
    visible.addEventListener("resize", measure);
    return () => visible.removeEventListener("resize", measure);
  }, []);
  // The phone also scrolls the page up to show the text box, which now fits without that.
  useEffect(() => {
    if (height) window.scrollTo(0, 0);
  }, [height]);
  return height;
}

function describeCall(call: ChatMessage, mine: boolean, name: string): string {
  switch (call.call_status) {
    case "ringing":
      return mine ? `Calling ${name}` : `${name} is calling`;
    case "active":
      return "Voice call in progress";
    case "missed":
    case "busy":
      if (!mine) return `Missed call from ${name}`;
      return call.call_status === "busy" ? `${name} was on another call` : `${name} didn't answer`;
    case "declined":
      return mine ? `${name} couldn't talk` : "You declined a call";
    default:
      return call.answered_at && call.ended_at
        ? `Voice call, ${formatDuration((Date.parse(call.ended_at) - Date.parse(call.answered_at)) / 1000)}`
        : "Voice call";
  }
}

/** The conversation about one errand, between its customer and its runner. */
export function ChatView({ errandId }: { errandId: string }) {
  const { client, audience, online, call, startCall } = useRealtime();
  const me = useSession().id;
  const queryClient = useQueryClient();
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const lastQuickReply = useRef(-Infinity);
  const [text, setText] = useState(() => drafts.get(errandId) ?? "");
  const aboveKeyboard = useHeightAboveKeyboard();

  const errand = useQuery({
    queryKey: [audience === "customer" ? "errand" : "job", errandId],
    queryFn: () => client.api<Errand>(`/errands/${errandId}/`),
    refetchInterval: 15_000,
  });
  const chat = useInfiniteQuery({
    queryKey: ["messages", errandId],
    queryFn: ({ pageParam }) => client.api<ChatPage>(`/chat/${errandId}/messages/${qs({ cursor: pageParam })}`),
    initialPageParam: "",
    getNextPageParam: (last) => last.next && new URL(last.next).searchParams.get("cursor"),
    refetchInterval: online ? false : 5_000,
  });

  const send = useMutation({
    mutationKey: ["send", errandId],
    scope: { id: `send-${errandId}` }, // One at a time, so they arrive in the order they were written.
    mutationFn: ({ id, body }: Unsent) =>
      client.api<ChatMessage>(`/chat/${errandId}/messages/`, { method: "POST", body: { id, body } }),
    retry: (count, error) => count < 3 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    gcTime: Infinity, // Texts that failed stay until they are sent, even while the chat is closed.
    onSuccess: (saved) => saveMessage(queryClient, saved),
    onError: (error) => {
      if (error instanceof ApiError && error.status) toast.error(error.message);
    },
  });
  const sending = useMutationState({
    filters: { mutationKey: ["send", errandId] },
    select: ({ state }) => ({ ...(state.variables as Unsent), failed: state.status === "error" }),
  });

  const newestFirst = chat.data?.pages.flatMap((page) => page.results) ?? [];
  const savedIds = new Set(newestFirst.map((message) => message.id));
  // Trying again reuses the id, so the latest attempt is the one that counts.
  const unsent = [...new Map(sending.map((attempt) => [attempt.id, attempt])).values()].filter(
    (attempt) => !savedIds.has(attempt.id)
  );
  const lines: Line[] = [
    ...newestFirst.map((saved) => ({ ...saved, mine: saved.sender.id === me, saved })).reverse(),
    ...unsent.map((attempt) => ({ ...attempt, kind: "text" as const, mine: true })),
  ];

  const newestUnread = newestFirst.find((message) => message.sender.id !== me && !message.read_at)?.id;
  useEffect(() => {
    if (!newestUnread) return;
    const markRead = () => {
      if (document.visibilityState !== "visible") return;
      client.api(`/chat/${errandId}/read/`, { method: "POST" }).catch(() => undefined);
    };
    markRead();
    document.addEventListener("visibilitychange", markRead);
    return () => document.removeEventListener("visibilitychange", markRead);
  }, [client, errandId, newestUnread]);

  useLayoutEffect(() => {
    const field = box.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }, [text]);

  if (errand.isLoading || chat.isLoading) return <div className="p-4"><LoadingList /></div>;
  const other = audience === "customer" ? errand.data?.agent : errand.data?.customer;
  if (errand.data && !other) {
    return (
      <>
        <AppHeader back title="Chat" />
        <div className="px-4">
          <EmptyState title="No runner on this errand yet" hint="You can chat as soon as one accepts it." />
        </div>
      </>
    );
  }
  if (!errand.data || !other || !chat.data) {
    return (
      <>
        <AppHeader back title="Chat" />
        <div className="px-4">
          <ErrorState
            error={errand.error ?? chat.error}
            onRetry={() => {
              void errand.refetch();
              void chat.refetch();
            }}
          />
        </div>
      </>
    );
  }

  const name = other.display_name;
  const { title, status, contact_phone: phone } = errand.data;
  const open = OPEN.includes(status);

  const change = (value: string) => {
    setText(value);
    drafts.set(errandId, value);
  };
  const write = (body: string) => {
    send.mutate({ id: crypto.randomUUID(), body, created_at: new Date().toISOString() });
    if (list.current) list.current.scrollTop = 0; // The bottom, as the list is laid out upwards.
  };
  const submit = () => {
    if (!text.trim()) return;
    write(text.trim());
    change("");
  };
  const callThem = () => {
    if (online) startCall({ errandId, title, name, phone });
    else toast("Tsumi can't connect a call right now.", {
      action: phone ? { label: "Phone them", onClick: () => window.location.assign(`tel:${phone}`) } : undefined,
    });
  };

  return (
    <div
      className="flex h-[calc(100dvh-var(--call-bar,0px))] flex-col"
      style={aboveKeyboard ? { height: `calc(${aboveKeyboard}px - var(--call-bar, 0px))` } : undefined}
    >
      <div className="border-b">
        <AppHeader
          back
          title={name}
          subtitle={title}
          href={errandPath(audience, errandId)}
          actions={
            open && (
              <Button
                variant="brand"
                size="iconLg"
                className="[&_svg]:size-5"
                aria-label={`Call ${name} in Tsumi`}
                disabled={!!call}
                onClick={callThem}
              >
                <Phone />
              </Button>
            )
          }
        />
      </div>

      {/* Laid out upwards, so it opens at the newest message and older ones load above without a jump. */}
      <div ref={list} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain">
        <div className="px-4 pb-2 pt-4">
          {chat.hasNextPage && (
            <Button
              variant="ghost"
              // Not an anchor: Chrome would keep this button in place and move the messages.
              className="mx-auto flex rounded-full text-muted-foreground [overflow-anchor:none]"
              disabled={chat.isFetchingNextPage}
              onClick={() => void chat.fetchNextPage()}
            >
              {chat.isFetchingNextPage ? "Loading" : "Earlier messages"}
            </Button>
          )}
          {lines.length === 0 && (
            <p className="mx-auto max-w-60 py-10 text-center text-sm text-muted-foreground">
              {open ? `Ask ${name} anything about this errand.` : "Nobody wrote anything here."}
            </p>
          )}
          <div role="log" aria-label={`Chat with ${name}`}>
            <ol className="flex flex-col">
              {lines.map((line, i) => {
                const before = lines[i - 1];
                const after = lines[i + 1];
                const at = new Date(line.created_at);
                const newDay = !before || day.format(new Date(before.created_at)) !== day.format(at);
                // Texts sent one after another read as one block with one time under it.
                const endsBlock =
                  after?.kind !== "text" ||
                  after.mine !== line.mine ||
                  Date.parse(after.created_at) - Date.parse(line.created_at) > 5 * 60_000;
                const unanswered = ["missed", "busy", "declined"].includes(line.saved?.call_status ?? "");
                const missed = unanswered && !line.mine && line.saved?.call_status !== "declined";
                return (
                  <Fragment key={line.id}>
                    {newDay && (
                      <li className="my-3 text-center text-xs text-muted-foreground">
                        {day.format(at) === day.format(new Date()) ? "Today" : day.format(at)}
                      </li>
                    )}
                    {line.kind === "call" && line.saved ? (
                      <li className="my-2 flex flex-col items-center gap-2 text-sm">
                        <p className="flex items-center gap-2 text-muted-foreground">
                          {missed ? (
                            <PhoneOff className="h-4 w-4 text-destructive" aria-hidden />
                          ) : (
                            <Phone className="h-4 w-4" aria-hidden />
                          )}
                          <span className={cn(missed && "font-semibold text-foreground")}>
                            {describeCall(line.saved, line.mine, name)}
                          </span>
                          <span className="text-xs">{time.format(at)}</span>
                        </p>
                        {/* The next step, until something else is said. */}
                        {!after && open && missed && (
                          <Button variant="outline" className="h-10 rounded-full" disabled={!!call} onClick={callThem}>
                            <Phone /> Call back
                          </Button>
                        )}
                        {!after && open && unanswered && line.mine && phone && (
                          <Button asChild variant="outline" className="h-10 rounded-full">
                            <a href={`tel:${phone}`}>
                              <Phone /> Phone them
                            </a>
                          </Button>
                        )}
                      </li>
                    ) : (
                      <li
                        className={cn(
                          "flex max-w-[80%] flex-col",
                          line.mine ? "items-end self-end" : "items-start",
                          endsBlock ? "mb-3" : "mb-0.5"
                        )}
                      >
                        <p
                          className={cn(
                            "whitespace-pre-wrap rounded-[1.25rem] px-4 py-2 [overflow-wrap:anywhere]",
                            line.mine ? "bg-primary text-primary-foreground" : "bg-muted",
                            endsBlock && (line.mine ? "rounded-br-md" : "rounded-bl-md"),
                            !line.saved && "opacity-70"
                          )}
                        >
                          {line.body}
                        </p>
                        {line.failed ? (
                          <button
                            type="button"
                            onClick={() => send.mutate({ id: line.id, body: line.body, created_at: line.created_at })}
                            className="flex min-h-8 items-center gap-1 text-xs font-semibold text-destructive"
                          >
                            <AlertCircle className="h-3.5 w-3.5" aria-hidden /> Not sent. Tap to try again.
                          </button>
                        ) : (
                          endsBlock && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {line.saved ? time.format(at) : "Sending"}
                              {line.mine && line.saved?.read_at && ", read"}
                            </p>
                          )
                        )}
                      </li>
                    )}
                  </Fragment>
                );
              })}
            </ol>
          </div>
        </div>
      </div>

      {open ? (
        <div className={cn("border-t", !aboveKeyboard && "pb-safe")}>
          {!text && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-3">
              {QUICK_REPLIES[audience].map((reply) => (
                <Button
                  key={reply}
                  variant="outline"
                  className="h-10 shrink-0 rounded-full"
                  onClick={({ timeStamp }) => {
                    if (timeStamp - lastQuickReply.current < 1000) return; // A double tap.
                    lastQuickReply.current = timeStamp;
                    write(reply);
                  }}
                >
                  {reply}
                </Button>
              ))}
            </div>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
            className="flex items-end gap-2 px-4 py-3"
          >
            <Textarea
              ref={box}
              rows={1}
              value={text}
              maxLength={2000}
              placeholder="Message"
              aria-label={`Message ${name}`}
              enterKeyHint="send"
              onChange={(event) => change(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                submit();
              }}
              className="no-scrollbar max-h-32 min-h-11 resize-none rounded-[1.375rem] py-2"
            />
            <Button
              type="submit"
              size="iconLg"
              className="shrink-0 [&_svg]:size-5"
              aria-label="Send"
              disabled={!text.trim()}
              onMouseDown={(event) => event.preventDefault()} // Keeps the keyboard open.
            >
              <Send />
            </Button>
          </form>
        </div>
      ) : (
        <p className="border-t px-4 pb-6 pt-4 text-center text-sm text-muted-foreground">
          This chat is closed because the errand is no longer active.
        </p>
      )}
    </div>
  );
}
