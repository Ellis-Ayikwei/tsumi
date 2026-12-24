"use client";

import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useDeferredValue, useState } from "react";

import { ErrorState, LoadingRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, ApiError, qs } from "@/lib/api";
import { useErrandAction } from "@/lib/errands";
import { formatRating, fullName, VEHICLES } from "@/lib/format";
import type { AdminErrand, Page, RunnerOption } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Pick a runner for an errand, or another one than who has it. The API lists the best choice first. */
export function AssignDialog({ errand, trigger }: { errand: AdminErrand; trigger: React.ReactNode }) {
  const act = useErrandAction();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const [chosen, setChosen] = useState<RunnerOption | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const runners = useQuery({
    queryKey: ["runners", errand.id, q],
    queryFn: () => api<Page<RunnerOption> & { max_active_errands: number }>(`/admin/errands/${errand.id}/runners/${qs({ q })}`),
    enabled: open,
    placeholderData: (previous) => previous,
  });
  const max = runners.data?.max_active_errands ?? 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const assigned = await act(
        errand.id,
        `/admin/errands/${errand.id}/assign/`,
        { runner: chosen.id, instead_of: errand.agent?.id ?? null },
        `${fullName(chosen)} has the errand now.`
      );
      // Not assigned: they took on another errand meanwhile, or someone else dealt with this one.
      if (assigned) setOpen(false);
      else runners.refetch();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not assign this runner. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setChosen(null);
        setSearch("");
        setError(null);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid grid-cols-1 gap-4">
          <DialogHeader>
            <DialogTitle>{errand.agent ? "Assign another runner" : "Assign a runner"}</DialogTitle>
            <DialogDescription>
              {errand.status === "in_progress" && errand.agent
                ? `${fullName(errand.agent)} has already started. Make sure anything they are carrying gets to the new runner.`
                : "They and the customer are told right away."}
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              aria-label="Find a runner"
              placeholder="Name or phone number"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          {runners.isLoading && <LoadingRows rows={3} />}
          {runners.error && <ErrorState error={runners.error} onRetry={() => runners.refetch()} />}
          {runners.data?.results.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {q ? `No verified runner matches "${q}".` : "There is no other verified runner yet."}
            </p>
          )}
          {runners.data && runners.data.results.length > 0 && (
            <div role="radiogroup" aria-label="Runner" className="-mx-2 max-h-80 overflow-y-auto">
              {runners.data.results.map((runner) => {
                const full = runner.active_errands >= max;
                return (
                  <label
                    key={runner.id}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-2 py-2.5 text-sm",
                      full ? "opacity-50" : "cursor-pointer hover:bg-accent",
                      chosen?.id === runner.id && "bg-accent"
                    )}
                  >
                    <input
                      type="radio"
                      name="runner"
                      disabled={full}
                      checked={chosen?.id === runner.id}
                      onChange={() => setChosen(runner)}
                      className="h-4 w-4 shrink-0 accent-foreground"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{fullName(runner)}</span>
                      <span className="block text-muted-foreground">
                        {VEHICLES[runner.vehicle_type]}, {runner.completed_errands.toLocaleString()} done
                        {runner.avg_rating_centi ? `, rated ${formatRating(runner.avg_rating_centi)}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="flex items-center justify-end gap-1.5">
                        <span aria-hidden className={cn("h-2 w-2 rounded-full", runner.is_available ? "bg-emerald-500" : "bg-muted-foreground/40")} />
                        {runner.is_available ? "Working" : "Off"}
                      </span>
                      <span className="block tabular-nums text-muted-foreground">
                        {full ? "Full, " : ""}
                        {runner.active_errands} of {max} errands
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!chosen || busy}>
              {busy ? "Assigning..." : chosen ? `Assign ${chosen.first_name || fullName(chosen)}` : "Choose a runner"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
