"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { ErrorState, LoadingRows } from "@/components/states";
import { newStop, stopIssue, stopsBody, StopsFields } from "@/components/stops-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useMe } from "@/lib/access";
import { api, ApiError, qs } from "@/lib/api";
import { ERRAND_TYPES } from "@/lib/errands";
import { useFilters, useTyped } from "@/lib/filters";
import { fullName } from "@/lib/format";
import { formatGhs, parseGhsToPesewas } from "@/lib/money";
import type { AdminErrandDetail, AdminUser, AdminUserDetail, ErrandType, Page } from "@/lib/types";

/** Finds the customer on the phone by their name, email or number. */
function CustomerSearch({ onPick }: { onPick: (id: string) => void }) {
  const [text, setText] = useState("");
  const q = useTyped(text.trim());
  const { data, error, refetch } = useQuery({
    queryKey: ["users", "customers", q],
    queryFn: () =>
      api<Page<AdminUser>>(`/admin/users/${qs({ user_type: "customer", is_active: "true", q, page_size: 5 })}`),
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
  });

  return (
    <div className="grid grid-cols-1 gap-2">
      <Label htmlFor="customer">Customer</Label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id="customer"
          autoFocus
          autoComplete="off"
          placeholder="Name, phone or email"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="pl-9"
        />
      </div>
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {q.length >= 2 && data?.results.length === 0 && (
        <p className="text-sm">No active customer matches &quot;{q}&quot;. They need an account before you can post for them.</p>
      )}
      {q.length >= 2 && data && data.results.length > 0 && (
        <ul className="divide-y rounded-md border">
          {data.results.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                onClick={() => onPick(customer.id)}
                className="flex w-full items-center justify-between gap-4 px-3 py-2.5 text-left text-sm hover:bg-accent"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{fullName(customer)}</span>
                  <span className="block truncate text-muted-foreground">{customer.phone_number ?? customer.email}</span>
                </span>
                <span className="shrink-0 tabular-nums">{formatGhs(customer.balance_pesewas ?? 0)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Posts an errand for a customer who called. Their wallet pays, as if they had posted it themselves. */
export default function PostErrandPage() {
  const router = useRouter();
  const client = useQueryClient();
  const { errands_paused: paused } = useMe();
  const { get, set } = useFilters();
  const customerId = get("customer");
  // The API answers this id with the same errand, so a second press or a retry charges nobody twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const [type, setType] = useState<ErrandType>("delivery");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [stops, setStops] = useState(() => [newStop("pickup"), newStop("dropoff")]);
  const [when, setWhen] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const customer = useQuery({
    queryKey: ["user", customerId],
    queryFn: () => api<AdminUserDetail>(`/admin/users/${customerId}/`),
    enabled: Boolean(customerId),
  });
  const balance = customer.data?.balance_pesewas ?? 0;
  const pesewas = parseGhsToPesewas(price);
  const short = (pesewas ?? 0) - balance;
  const body = stopsBody(stops);
  const ready = customer.data && title.trim() && body.length > 0 && pesewas && pesewas > 0 && short <= 0;
  const onStop = stopIssue(error, stops);

  async function post(e: React.FormEvent) {
    e.preventDefault();
    if (!customer.data) return;
    setBusy(true);
    setError(null);
    try {
      const errand = await api<AdminErrandDetail>("/admin/errands/", {
        method: "POST",
        body: {
          customer: customerId,
          client_request_id: requestId,
          errand_type: type,
          title: title.trim(),
          description: description.trim(),
          stops: body,
          // Ghana keeps UTC all year, so the time in the box is the one the API stores.
          scheduled_for: when ? `${when}:00Z` : null,
          price_pesewas: pesewas,
        },
      });
      client.invalidateQueries();
      toast.success(`Posted. ${fullName(customer.data)} was told.`);
      router.replace(`/errands/${errand.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "unknown", "Could not post it. Try again."));
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Post an errand" description="For a customer who called. The price is taken from their wallet and held until it is done." />
      <Card>
        <CardContent className="p-4 sm:p-6">
          <form onSubmit={post} className="grid grid-cols-1 gap-6">
            {customerId ? (
              <div className="text-sm">
                {customer.isLoading && <LoadingRows rows={1} />}
                {customer.error && <ErrorState error={customer.error} onRetry={() => customer.refetch()} />}
                {customer.data && (
                  <div className="flex items-center justify-between gap-4 rounded-md border px-3 py-2.5">
                    <div className="min-w-0">
                      <Link href={`/users/${customerId}`} className="font-medium hover:underline">
                        {fullName(customer.data)}
                      </Link>
                      <p className="truncate text-muted-foreground">
                        {customer.data.phone_number ?? customer.data.email}, {formatGhs(balance)} in their wallet
                      </p>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => set({ customer: "" })}>
                      Change
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <CustomerSearch onPick={(id) => set({ customer: id })} />
            )}
            <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
              <div className="grid content-start gap-2">
                <Label htmlFor="type">Type</Label>
                <NativeSelect id="type" value={type} onChange={(e) => setType(e.target.value as ErrandType)}>
                  {Object.entries(ERRAND_TYPES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor="title">What do they need?</Label>
                <Input
                  id="title"
                  required
                  maxLength={200}
                  placeholder="Bring documents from Osu to East Legon"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
            </div>
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-medium">Stops, in order</legend>
              <StopsFields stops={stops} onChange={setStops} issue={onStop} />
            </fieldset>
            <div className="grid gap-2">
              <Label htmlFor="description">Notes for the runner (optional)</Label>
              <Textarea id="description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid content-start gap-2">
                <Label htmlFor="when">When, in Ghana time</Label>
                <Input id="when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                <p className="text-sm text-muted-foreground">Empty means as soon as possible.</p>
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor="price">Price in GHS</Label>
                <Input
                  id="price"
                  required
                  inputMode="decimal"
                  placeholder="25"
                  value={price}
                  aria-describedby="price-about"
                  onChange={(e) => setPrice(e.target.value)}
                />
                <p id="price-about" className="text-sm text-destructive empty:hidden">
                  {price && !pesewas
                    ? "Enter an amount, like 25.50."
                    : customer.data && pesewas && short > 0
                      ? `They have ${formatGhs(balance)}. They need to top up ${formatGhs(short)} first.`
                      : null}
                </p>
              </div>
            </div>
            {error && !onStop && (
              <p role="alert" className="text-sm text-destructive">
                {error.message}
              </p>
            )}
            <Button type="submit" disabled={busy || !ready || Boolean(paused)} className="justify-self-start">
              {busy ? "Posting..." : pesewas ? `Post it for ${formatGhs(pesewas)}` : "Post it"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
