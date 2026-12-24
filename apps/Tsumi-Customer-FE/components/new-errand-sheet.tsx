"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@tsumi/ui/components/button";
import { AmountInput, ChoiceChips } from "@tsumi/ui/components/controls";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@tsumi/ui/components/drawer";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Plus,
  ShieldCheck,
  X,
} from "@tsumi/ui/components/icons";
import { Input } from "@tsumi/ui/components/input";
import { Label } from "@tsumi/ui/components/label";
import { LocationPicker } from "@tsumi/ui/components/location-picker";
import { StopMarker } from "@tsumi/ui/components/stop-marker";
import { Textarea } from "@tsumi/ui/components/textarea";
import { ApiError } from "@tsumi/ui/lib/api";
import { formatGhs, parseGhsToPesewas } from "@tsumi/ui/lib/money";
import type { Errand, ErrandType, WalletSummary } from "@tsumi/ui/lib/types";
import { cn } from "@tsumi/ui/lib/utils";

import { api } from "@/lib/client";
import {
  type DraftStop,
  type ErrandDraft,
  drafts,
  MAX_STOPS,
  newDraft,
  newStop,
  SUGGESTED_PRICE_PESEWAS,
} from "@/lib/draft";

import { ERRAND_TYPES } from "./errand-meta";
import { TopUpSheet } from "./topup-sheet";

const STEPS = ["What", "Where", "Price"] as const;

const TITLE_PLACEHOLDER: Record<ErrandType, string> = {
  delivery: "Deliver a parcel to my sister",
  pickup: "Pick up my laptop from the repair shop",
  shopping: "Buy groceries at Makola",
  custom: "Queue at the passport office",
};

// One tap fills the title for the most common errands of each type.
const TITLE_SUGGESTIONS: Record<ErrandType, string[]> = {
  delivery: ["Deliver a parcel", "Send documents", "Deliver food"],
  pickup: ["Pick up a package", "Collect an item from a shop", "Pick up from the post office"],
  shopping: ["Buy groceries", "Buy medicine", "Refill my gas cylinder"],
  custom: ["Queue for me", "Pay a bill for me", "Drop off my laundry"],
};

/**
 * Three short steps in one bottom sheet. The draft is saved as the customer
 * types, and its client_request_id makes "Post errand" safe to tap twice.
 */
export function NewErrandSheet({
  open,
  onOpenChange,
  initialType,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialType?: ErrandType;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<ErrandDraft | null>(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [shortfall, setShortfall] = useState<number | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<string | null>(null); // stop id
  const [stopError, setStopError] = useState<{ id: string; text: string } | null>(null);
  const [noteOpen, setNoteOpen] = useState<string[]>([]);
  const wallet = useQuery({ queryKey: ["wallet"], queryFn: () => api<WalletSummary>("/wallet/"), enabled: open });

  useEffect(() => {
    if (!open) return;
    const saved = drafts.load();
    if (saved && (!initialType || saved.errandType === initialType)) {
      setDraft(saved);
    } else {
      setDraft(newDraft(initialType ?? "delivery"));
      setStep(0);
    }
    setError(null);
    setStopError(null);
    setShortfall(null);
  }, [open, initialType]);

  useEffect(() => {
    if (draft) drafts.save(draft);
  }, [draft]);

  if (!draft) return null;
  const update = (patch: Partial<ErrandDraft>) => setDraft({ ...draft, ...patch });
  const pricePesewas = parseGhsToPesewas(draft.price);
  const filled = draft.stops.filter((st) => st.place?.address.trim());
  // One pickup then one drop-off is the simple two-row view.
  const simple = draft.stops.length === 2 && draft.stops[0].kind === "pickup" && draft.stops[1].kind === "dropoff";
  const pickingStop = draft.stops.find((st) => st.id === picking);
  const paused = wallet.data?.errands_paused;
  const setStops = (stops: DraftStop[]) => {
    setStopError(null);
    setError(null);
    update({ stops });
  };
  const editStop = (id: string, patch: Partial<DraftStop>) =>
    setStops(draft.stops.map((st) => (st.id === id ? { ...st, ...patch } : st)));
  const moveStop = (index: number, by: -1 | 1) => {
    const stops = [...draft.stops];
    [stops[index], stops[index + by]] = [stops[index + by], stops[index]];
    setStops(stops);
  };

  const stepValid = [
    draft.title.trim().length >= 3,
    filled.length > 0,
    Boolean(pricePesewas && pricePesewas > 0),
  ][step];

  async function post() {
    if (!draft || !pricePesewas) return;
    setError(null);
    setStopError(null);
    setShortfall(null);
    // Untouched stops are dropped; a note without an address would be lost, so ask for one.
    const orphan = draft.stops.find((st) => st.note.trim() && !st.place?.address.trim());
    if (orphan) {
      setStopError({ id: orphan.id, text: "Add an address for this stop, or remove its note." });
      setStep(1);
      return;
    }
    setBusy(true);
    try {
      const errand = await api<Errand>("/errands/", {
        method: "POST",
        body: {
          client_request_id: draft.clientRequestId,
          errand_type: draft.errandType,
          title: draft.title.trim(),
          description: draft.description.trim(),
          stops: filled.map((st) => ({
            kind: st.kind,
            address: st.place?.address.trim(),
            lat: st.place?.coords?.lat.toFixed(6) ?? null,
            lng: st.place?.coords?.lng.toFixed(6) ?? null,
            note: st.note.trim(),
          })),
          price_pesewas: pricePesewas,
        },
      });
      drafts.rememberDropoff(filled.findLast((st) => st.kind === "dropoff")?.place ?? null);
      drafts.clear();
      queryClient.invalidateQueries({ queryKey: ["errands"] });
      queryClient.invalidateQueries({ queryKey: ["wallet"] });
      toast.success("Errand posted. We're finding you a runner.");
      onOpenChange(false);
      router.push(`/errands/${errand.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "insufficient_funds") {
        // The top up covers what is missing, and is never less than the smallest one allowed.
        setShortfall(Math.max(Number(err.meta.shortfall_pesewas), wallet.data?.min_deposit_pesewas ?? 0));
      }
      const field = err instanceof ApiError ? err.details[0]?.field : undefined;
      if (field === "price_pesewas") setStep(2);
      if (field?.startsWith("stops")) setStep(1);
      // "stops.2.lat" is the third stop that was sent: show the issue on that stop.
      const onStop = /^stops\.(\d+)\./.exec(field ?? "");
      const stop = onStop ? filled[Number(onStop[1])] : undefined;
      if (stop && err instanceof ApiError) setStopError({ id: stop.id, text: err.details[0].issue });
      else setError(err instanceof ApiError ? err.message : "Could not post the errand. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent>
          <DrawerHeader>
            <div className="flex items-center gap-2">
              {step > 0 && (
                <button
                  type="button"
                  aria-label="Previous step"
                  onClick={() => setStep(step - 1)}
                  className="-ml-2 flex h-9 w-9 items-center justify-center rounded-full hover:bg-accent"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
              )}
              <DrawerTitle>
                {step === 0 ? "What do you need?" : step === 1 ? "Where should we go?" : "Set your price"}
              </DrawerTitle>
            </div>
            <DrawerDescription>
              Step {step + 1} of {STEPS.length}
            </DrawerDescription>
            <div className="flex gap-1.5 pt-1" aria-hidden>
              {STEPS.map((s, i) => (
                <div key={s} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />
              ))}
            </div>
          </DrawerHeader>

          <div className="space-y-4 px-5 py-3">
            {paused && (
              <p role="status" className="flex gap-3 rounded-2xl bg-muted p-4 text-sm">
                <Clock className="h-5 w-5 shrink-0" aria-hidden />
                {paused}
              </p>
            )}
            {step === 0 && (
              <>
                <ChoiceChips
                  label="Errand type"
                  value={draft.errandType}
                  options={ERRAND_TYPES.map(({ value, label, Icon }) => ({
                    value,
                    label,
                    icon: <Icon className="h-4 w-4" />,
                  }))}
                  onChange={(errandType) => {
                    // Move the suggested price with the type unless the customer typed their own.
                    const untouched = draft.price === String(SUGGESTED_PRICE_PESEWAS[draft.errandType] / 100);
                    update({
                      errandType,
                      price: untouched ? String(SUGGESTED_PRICE_PESEWAS[errandType] / 100) : draft.price,
                    });
                  }}
                />
                <div className="grid gap-1.5">
                  <Label htmlFor="errand-title">Short title</Label>
                  <Input
                    id="errand-title"
                    placeholder={TITLE_PLACEHOLDER[draft.errandType]}
                    value={draft.title}
                    onChange={(e) => update({ title: e.target.value })}
                    maxLength={200}
                  />
                  <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pt-1">
                    {TITLE_SUGGESTIONS[draft.errandType].map((title) => (
                      <button
                        key={title}
                        type="button"
                        onClick={() => update({ title })}
                        className={cn(
                          "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-all active:scale-95",
                          draft.title === title ? "border-primary bg-primary/10" : "hover:bg-accent"
                        )}
                      >
                        {title}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="errand-notes">Details for your runner (optional)</Label>
                  <Textarea
                    id="errand-notes"
                    placeholder="Item list, who to ask for, gate colour..."
                    value={draft.description}
                    onChange={(e) => update({ description: e.target.value })}
                  />
                </div>
              </>
            )}

            {step === 1 && (
              <>
                <ol className="overflow-hidden rounded-lg bg-muted" aria-label="Stops, in order">
                  {draft.stops.map((stop, i) => {
                    const kindLabel = stop.kind === "pickup" ? "Pickup" : "Drop-off";
                    const optional =
                      simple && stop.kind === "pickup" && draft.errandType !== "delivery" && draft.errandType !== "pickup";
                    const showNote = Boolean(stop.note) || noteOpen.includes(stop.id);
                    return (
                      <li key={stop.id} className="flex pl-4">
                        <StopMarker kind={stop.kind} center={32} first={i === 0} last={i === draft.stops.length - 1} />
                        <div className={cn("min-w-0 flex-1", i > 0 && "border-t border-foreground/10")}>
                          <div className="flex items-center">
                            <button
                              type="button"
                              onClick={() => setPicking(stop.id)}
                              className="flex min-w-0 flex-1 items-center gap-3 px-4 pb-1 pt-3 text-left"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block text-xs text-muted-foreground">
                                  {simple ? kindLabel : `Stop ${i + 1}: ${kindLabel}`} {optional && "(optional)"}
                                </span>
                                <span className={cn("block truncate text-base font-medium", !stop.place && "font-normal text-muted-foreground")}>
                                  {stop.place?.address ??
                                    (stop.kind === "pickup" ? "Where should the runner start?" : "Where should it end up?")}
                                </span>
                              </span>
                              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                            </button>
                            {simple && stop.place && (
                              <button
                                type="button"
                                aria-label={`Clear ${kindLabel.toLowerCase()}`}
                                onClick={() => editStop(stop.id, { place: null })}
                                className="mr-2 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 pb-1 pl-4 pr-2">
                            {!simple && (
                              <div role="radiogroup" aria-label={`Stop ${i + 1} type`} className="flex shrink-0 rounded-full bg-foreground/10 p-0.5">
                                {(["pickup", "dropoff"] as const).map((kind) => (
                                  <button
                                    key={kind}
                                    type="button"
                                    role="radio"
                                    aria-checked={stop.kind === kind}
                                    onClick={() => editStop(stop.id, { kind })}
                                    className={cn(
                                      "rounded-full px-2.5 py-1 text-xs font-medium",
                                      stop.kind === kind ? "bg-background shadow-sm" : "text-muted-foreground"
                                    )}
                                  >
                                    {kind === "pickup" ? "Pickup" : "Drop-off"}
                                  </button>
                                ))}
                              </div>
                            )}
                            {!showNote && (
                              <button
                                type="button"
                                aria-label={`Add a note for stop ${i + 1}`}
                                onClick={() => setNoteOpen([...noteOpen, stop.id])}
                                className="h-9 shrink-0 text-xs text-muted-foreground underline-offset-4 hover:underline"
                              >
                                Add note
                              </button>
                            )}
                            {!simple && (
                              <div className="ml-auto flex items-center">
                                {draft.stops.length > 2 && (
                                  <>
                                    <button
                                      type="button"
                                      aria-label={`Move stop ${i + 1} up`}
                                      disabled={i === 0}
                                      onClick={() => moveStop(i, -1)}
                                      className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-foreground/10 disabled:opacity-30"
                                    >
                                      <ChevronUp className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Move stop ${i + 1} down`}
                                      disabled={i === draft.stops.length - 1}
                                      onClick={() => moveStop(i, 1)}
                                      className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-foreground/10 disabled:opacity-30"
                                    >
                                      <ChevronDown className="h-4 w-4" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  aria-label={`Remove stop ${i + 1}`}
                                  disabled={draft.stops.length === 1}
                                  onClick={() => setStops(draft.stops.filter((st) => st.id !== stop.id))}
                                  className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 disabled:opacity-30"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </div>
                          {showNote && (
                            <div className="pb-3 pl-4 pr-3">
                              <Input
                                aria-label={`Note for stop ${i + 1}`}
                                className="bg-background"
                                maxLength={255}
                                autoFocus={!stop.note}
                                placeholder="Who to ask for, gate colour..."
                                value={stop.note}
                                onChange={(e) => {
                                  // Keep the field open while the customer clears and retypes.
                                  if (!noteOpen.includes(stop.id)) setNoteOpen([...noteOpen, stop.id]);
                                  editStop(stop.id, { note: e.target.value });
                                }}
                              />
                            </div>
                          )}
                          {stopError?.id === stop.id && (
                            <p role="alert" className="px-4 pb-3 text-sm text-destructive">
                              {stopError.text}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
                {draft.stops.length < MAX_STOPS && (
                  <Button
                    variant="outline"
                    className="w-full rounded-xl border-dashed"
                    // A new stop goes before the final destination, like adding a stop on the way.
                    onClick={() =>
                      setStops([...draft.stops.slice(0, -1), newStop("dropoff"), ...draft.stops.slice(-1)])
                    }
                  >
                    <Plus /> Add a stop
                  </Button>
                )}
              </>
            )}

            {step === 2 && (
              <>
                <AmountInput
                  id="errand-price"
                  label="Price"
                  value={draft.price}
                  onChange={(price) => update({ price })}
                  presetsPesewas={[2000, 3000, 5000, 8000]}
                />
                <div className="flex gap-3 rounded-2xl bg-muted/60 p-4 text-sm">
                  <ShieldCheck className="h-5 w-5 shrink-0 text-brand" aria-hidden />
                  <p>
                    <span className="font-medium">Protected by TsumiSafe.</span> We hold the money and only pay the
                    runner after you confirm the errand is done.
                  </p>
                </div>
                <div className="rounded-2xl border p-4 text-sm">
                  <p className="break-words font-medium">{draft.title}</p>
                  <ol className="mt-1 space-y-1">
                    {filled.map((stop, i) => (
                      <li key={stop.id} className="break-words">
                        <span className="text-muted-foreground">
                          {i + 1}. {stop.kind === "pickup" ? "Pickup" : "Drop-off"}:{" "}
                        </span>
                        {stop.place?.address}
                        {stop.note && <span className="block text-xs text-muted-foreground">{stop.note}</span>}
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            )}

            {error && (
              <div role="alert" className="space-y-2 rounded-2xl border border-destructive/40 p-3 text-sm">
                <p className="text-destructive">{error}</p>
                {shortfall !== null && (
                  <Button size="sm" className="rounded-full" onClick={() => setTopUpOpen(true)}>
                    Top up {formatGhs(shortfall)}
                  </Button>
                )}
              </div>
            )}
          </div>

          <DrawerFooter>
            {step < STEPS.length - 1 ? (
              <Button size="xl" disabled={!stepValid || Boolean(paused)} onClick={() => setStep(step + 1)}>
                Continue
              </Button>
            ) : (
              <Button size="xl" disabled={!stepValid || busy || Boolean(paused)} onClick={post}>
                {busy ? "Posting..." : pricePesewas ? `Post errand for ${formatGhs(pricePesewas)}` : "Post errand"}
              </Button>
            )}
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
      <LocationPicker
        open={picking !== null}
        onOpenChange={(next) => !next && setPicking(null)}
        title={pickingStop?.kind === "pickup" ? "Pickup location" : "Drop-off location"}
        confirmLabel={pickingStop?.kind === "pickup" ? "Set pickup here" : "Set drop-off here"}
        value={pickingStop?.place ?? null}
        onPick={(place) => picking && editStop(picking, { place })}
      />
      {shortfall !== null && (
        <TopUpSheet
          open={topUpOpen}
          onOpenChange={setTopUpOpen}
          initialPesewas={shortfall}
          beforeRedirect={() => drafts.markResume()}
        />
      )}
    </>
  );
}
