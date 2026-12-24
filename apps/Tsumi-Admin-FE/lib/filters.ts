import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Filters kept in the address bar, so a filtered list can be shared and Back returns to it. */
export function useFilters() {
  const params = useSearchParams();
  const set = (next: Record<string, string>) => {
    // From the address itself: `params` is a render behind when two filters change in a row.
    const merged = new URLSearchParams(window.location.search);
    for (const [name, value] of Object.entries(next)) {
      if (value) merged.set(name, value);
      else merged.delete(name);
    }
    // Other filters give another list, which starts at its first page.
    if (!("page" in next)) merged.delete("page");
    else window.scrollTo(0, 0);
    // Next follows this without asking its server for the page again.
    const query = merged.toString();
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  };
  return { get: (name: string) => params.get(name) ?? "", set };
}

/** The text once typing pauses, so not every letter asks the API. */
export function useTyped(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 200);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

// Ghana keeps UTC all year, so the UTC day is the day it is there.
const dayOf = (date: Date) => date.toISOString().slice(0, 10);
export const daysAgo = (n: number) => dayOf(new Date(Date.now() - n * 86_400_000));

function lastMonth(): [string, string] {
  const now = new Date();
  const [year, month] = [now.getUTCFullYear(), now.getUTCMonth()];
  return [dayOf(new Date(Date.UTC(year, month - 1, 1))), dayOf(new Date(Date.UTC(year, month, 0)))];
}

/** Ready-made periods, as their first and last day. */
export const PERIODS: { label: string; days: () => [string, string] }[] = [
  { label: "Today", days: () => [daysAgo(0), daysAgo(0)] },
  { label: "Yesterday", days: () => [daysAgo(1), daysAgo(1)] },
  { label: "Last 7 days", days: () => [daysAgo(6), daysAgo(0)] },
  { label: "Last 30 days", days: () => [daysAgo(29), daysAgo(0)] },
  { label: "This month", days: () => [`${daysAgo(0).slice(0, 7)}-01`, daysAgo(0)] },
  { label: "Last month", days: lastMonth },
  { label: "Last 90 days", days: () => [daysAgo(89), daysAgo(0)] },
  { label: "Last 12 months", days: () => [daysAgo(364), daysAgo(0)] },
];
