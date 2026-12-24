"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { PagedList } from "@/components/paged-list";
import { PersonLink } from "@/components/person-link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useCan } from "@/lib/access";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, fullName, timeAgo } from "@/lib/format";
import type { StaffAction } from "@/lib/types";

/** What staff did, newest first. `about` says which link would lead to the page it is on. */
export function ActivityList({ actions, about }: { actions: StaffAction[]; about?: "user" | "errand" }) {
  const can = useCan();
  return (
    <ol className="space-y-4 text-sm">
      {actions.map(({ id, staff, action, label, user, errand, errand_title, text, created_at }) => (
        <li key={id}>
          <p className="text-muted-foreground">
            {staff ? fullName(staff) : "Someone who has left"},{" "}
            <time dateTime={created_at} title={formatDateTime(created_at)}>
              {timeAgo(created_at)}
            </time>
          </p>
          {action !== "note" && <p className="font-medium">{label}</p>}
          {text && <p className="whitespace-pre-wrap break-words">{text}</p>}
          <p className="flex flex-wrap gap-x-4 empty:hidden">
            {user && about !== "user" && <PersonLink user={user} />}
            {errand && about !== "errand" && can("errands") && (
              <Link href={`/errands/${errand}`} className="underline">
                {errand_title}
              </Link>
            )}
          </p>
        </li>
      ))}
    </ol>
  );
}

/**
 * Notes staff leave each other about a person or an errand, with everything else staff did about it.
 * `closed` is for a deleted account, which takes no new ones.
 */
export function StaffNotes({ about, id, closed = false }: { about: "user" | "errand"; id: string; closed?: boolean }) {
  const can = useCan();
  const client = useQueryClient();
  const [page, setPage] = useState("1");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/${about}s/${id}/notes/`, { method: "POST", body: { text } });
      setText("");
      setPage("1");
      await client.invalidateQueries({ queryKey: ["activity"] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the note. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Staff notes and actions</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {!closed && can(about === "user" ? "users" : "errands", "manage") && (
          <form onSubmit={add} className="grid gap-2">
            <Textarea
              aria-label="Note for other staff"
              placeholder="Leave a note. Only staff see it."
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {text.trim() && (
              <Button type="submit" size="sm" disabled={busy} className="justify-self-start">
                {busy ? "Saving..." : "Save note"}
              </Button>
            )}
          </form>
        )}
        <PagedList<StaffAction>
          name="activity"
          path="/admin/activity/"
          params={{ [about]: id, page, page_size: "5" }}
          onPage={setPage}
          empty={<p className="text-sm text-muted-foreground">Nothing yet.</p>}
        >
          {(actions) => <ActivityList actions={actions} about={about} />}
        </PagedList>
      </CardContent>
    </Card>
  );
}
