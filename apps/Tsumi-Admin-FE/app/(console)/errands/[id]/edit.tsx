"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { stopIssue, StopsFields, stopsBody, stopsOf } from "@/components/stops-fields";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api";
import { fullName } from "@/lib/format";
import { asTyped, feeOf, formatGhs, parseGhsToPesewas } from "@/lib/money";
import type { AdminErrandDetail } from "@/lib/types";

/** Corrects an errand for its customer. Whoever is on it is told what changed. */
export function EditErrandDialog({ errand }: { errand: AdminErrandDetail }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  // Another round starts the form over from the errand as it is now.
  const [round, setRound] = useState(0);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Edit</Button>
      </DialogTrigger>
      <DialogContent>
        <EditForm
          key={round}
          errand={errand}
          onClose={() => setOpen(false)}
          onReload={async () => {
            await client.refetchQueries({ queryKey: ["errand", errand.id] });
            setRound(round + 1);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function EditForm({ errand, onClose, onReload }: { errand: AdminErrandDetail; onClose: () => void; onReload: () => Promise<void> }) {
  const client = useQueryClient();
  // The errand may be refreshed behind the form. What was read here is what the edit is based on.
  const [seen] = useState(errand);
  const [title, setTitle] = useState(seen.title);
  const [description, setDescription] = useState(seen.description);
  // Ghana keeps UTC all year, so the time in the box is the one the API stores.
  const [when, setWhen] = useState(seen.scheduled_for?.slice(0, 16) ?? "");
  const [price, setPrice] = useState(asTyped(seen.price_pesewas));
  const [firstStops] = useState(() => stopsOf(seen));
  const [stops, setStops] = useState(firstStops);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const customer = fullName(seen.customer);
  const pesewas = parseGhsToPesewas(price);
  const more = (pesewas ?? 0) - seen.price_pesewas;
  const tooLow = Boolean(seen.agent) && pesewas !== null && more < 0;
  const changes = {
    ...(title.trim() !== seen.title && { title: title.trim() }),
    ...(description.trim() !== seen.description && { description: description.trim() }),
    ...(when !== (seen.scheduled_for?.slice(0, 16) ?? "") && { scheduled_for: when ? `${when}:00Z` : null }),
    ...(more !== 0 && { price_pesewas: pesewas }),
    ...(JSON.stringify(stopsBody(stops)) !== JSON.stringify(stopsBody(firstStops)) && { stops: stopsBody(stops) }),
  };
  const ready = title.trim() && pesewas && !tooLow && stopsBody(stops).length > 0 && Object.keys(changes).length > 0;
  const onStop = stopIssue(error, stops);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      client.setQueryData(
        ["errand", seen.id],
        await api<AdminErrandDetail>(`/admin/errands/${seen.id}/`, { method: "PATCH", body: { seen_at: seen.updated_at, ...changes } })
      );
      client.invalidateQueries();
      toast.success(seen.agent ? `Saved. ${customer} and ${fullName(seen.agent)} were told.` : `Saved. ${customer} was told.`);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "unknown", "Could not save it. Try again."));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="grid grid-cols-1 gap-4">
      <DialogHeader>
        <DialogTitle>Edit this errand</DialogTitle>
        <DialogDescription>
          {customer}
          {seen.agent ? ` and ${fullName(seen.agent)} are` : " is"} told what you change.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="edit-title">Title</Label>
        <Input id="edit-title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="edit-notes">Notes for the runner</Label>
        <Textarea id="edit-notes" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-medium">Stops, in order</legend>
        <StopsFields stops={stops} onChange={setStops} issue={onStop} />
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid content-start gap-2">
          <Label htmlFor="edit-when">When, in Ghana time</Label>
          <Input id="edit-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          <p className="text-sm text-muted-foreground">Empty means as soon as possible.</p>
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor="edit-price">Price in GHS</Label>
          <Input
            id="edit-price"
            inputMode="decimal"
            value={price}
            aria-invalid={!pesewas || tooLow}
            aria-describedby="edit-price-about"
            onChange={(e) => setPrice(e.target.value)}
          />
          <p id="edit-price-about" className={!pesewas || tooLow ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {!pesewas
              ? "Enter an amount, like 25.50."
              : tooLow
                ? "A runner took it at this price, so it can only go up now."
                : more > 0
                  ? `${formatGhs(more)} more is taken from ${customer}'s wallet. The runner gets ${formatGhs(pesewas - feeOf(pesewas, seen.commission_bps))}.`
                  : more < 0
                    ? `${formatGhs(-more)} goes back to ${customer}'s wallet.`
                    : `The runner gets ${formatGhs(seen.agent_payout_pesewas)}.`}
          </p>
        </div>
      </div>
      {error && !onStop && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
          {error.message}
          {error.status === 409 && (
            <Button type="button" size="sm" variant="outline" onClick={onReload}>
              Load the latest
            </Button>
          )}
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !ready}>
          {busy ? "Saving..." : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}
