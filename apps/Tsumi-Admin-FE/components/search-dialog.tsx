"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ErrandRow, Row, TopUpRow, WithdrawalRow } from "@/components/row";
import { ErrorState, LoadingRows } from "@/components/states";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, qs } from "@/lib/api";
import { useTyped } from "@/lib/filters";
import { countOf, fullName, PERSON_TYPES } from "@/lib/format";
import type { SearchResults } from "@/lib/types";
import { cn } from "@/lib/utils";

// Each part holds this many at most, so a full one may have more behind it.
const FULL = 5;

/**
 * Finds people, errands and payments from any page: by a name, a phone number as people say it,
 * an email, an errand's title or a payment's reference. "/" opens it.
 */
export function SearchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [text, setText] = useState("");
  // What Enter was pressed on. Its first result opens as soon as the results are for exactly that.
  const [entered, setEntered] = useState("");
  const results = useRef<HTMLDivElement>(null);
  const q = useTyped(text.trim());
  const { data, error, isPlaceholderData, refetch } = useQuery({
    queryKey: ["search", q],
    queryFn: () => api<SearchResults>(`/admin/search/${qs({ q })}`),
    enabled: open && q.length >= 2,
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [role=dialog]")) return;
      e.preventDefault();
      onOpenChange(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenChange]);

  useEffect(() => {
    if (entered && entered === q && data && !isPlaceholderData) results.current?.querySelector("a")?.click();
  }, [entered, q, data, isPlaceholderData]);

  const change = (next: boolean) => {
    onOpenChange(next);
    setText("");
    setEntered("");
  };

  const query = encodeURIComponent(q);
  const found =
    q.length >= 2 && data
      ? [
          {
            title: "People",
            all: `/users?q=${query}`,
            rows: data.people?.map((person) => (
              <Row
                key={person.id}
                href={`/users/${person.id}`}
                title={fullName(person)}
                about={`${PERSON_TYPES[person.user_type]}, ${person.phone_number ?? person.email}`}
              />
            )),
          },
          {
            title: "Errands",
            all: `/errands?q=${query}`,
            rows: data.errands?.map((errand) => <ErrandRow key={errand.id} errand={errand} />),
          },
          {
            title: "Top-ups",
            all: `/topups?show=all&q=${query}`,
            rows: data.topups?.map((deposit) => <TopUpRow key={deposit.id} deposit={deposit} />),
          },
          {
            title: "Withdrawals",
            all: `/withdrawals?status=all&q=${query}`,
            rows: data.withdrawals?.map((withdrawal) => <WithdrawalRow key={withdrawal.id} withdrawal={withdrawal} />),
          },
        ].flatMap(({ rows, ...part }) => (rows?.length ? [{ ...part, rows }] : []))
      : null;

  /** The arrow keys go through the results, and up from the first one is back to the box. */
  function onArrow(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("input, a")];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    stops[at + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        aria-describedby={undefined}
        className="top-0 flex h-dvh translate-y-0 flex-col gap-0 p-0 sm:top-[10vh] sm:h-auto sm:max-h-[80vh] [&>button]:top-5"
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <div onKeyDown={onArrow} className="flex min-h-0 flex-1 flex-col">
          <form
            role="search"
            className="relative border-b"
            onSubmit={(e) => {
              e.preventDefault();
              setEntered(text.trim());
            }}
          >
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              enterKeyHint="search"
              autoComplete="off"
              aria-label="Search people, errands and payments"
              placeholder="Name, phone, email, errand or payment"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setEntered("");
              }}
              className="h-14 rounded-none border-0 pl-11 pr-12 shadow-none focus-visible:ring-0"
            />
          </form>
          <p role="status" className="sr-only">
            {found && !isPlaceholderData && countOf(found.reduce((n, { rows }) => n + rows.length, 0), "result")}
          </p>
          <div
            ref={results}
            className={cn("min-h-0 flex-1 overflow-y-auto transition-opacity", isPlaceholderData && found && "opacity-50")}
            onClick={(e) => e.target instanceof Element && e.target.closest("a") && change(false)}
          >
            {q.length < 2 && (
              <p className="p-4 text-sm text-muted-foreground">
                Type part of a name, a phone number like 024 123 4567, an errand&apos;s title or a payment&apos;s reference.
              </p>
            )}
            {error && <ErrorState error={error} onRetry={() => refetch()} />}
            {q.length >= 2 && !data && !error && (
              <div className="p-4">
                <LoadingRows rows={3} />
              </div>
            )}
            {found?.length === 0 && <p className="p-4 text-sm">Nothing matches &quot;{q}&quot;.</p>}
            {found?.map(({ title, all, rows }) => (
              <section key={title} aria-label={title} className="border-b pb-2 last:border-0">
                <div className="flex items-baseline justify-between px-4 pb-1 pt-4 text-sm">
                  <h2 className="font-semibold">{title}</h2>
                  {rows.length === FULL && (
                    <Link href={all} className="underline">
                      See all
                    </Link>
                  )}
                </div>
                <ul>{rows}</ul>
              </section>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
