"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { DownloadButton, Filters, OnlyUser, PeriodFilter, SearchBox } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { PersonLink } from "@/components/person-link";
import { EmptyState } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCan } from "@/lib/access";
import { api, ApiError } from "@/lib/api";
import { useFilters } from "@/lib/filters";
import { formatDateTime, fullName, isErased, timeAgo } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { AdminDeposit, DepositCheck } from "@/lib/types";

const WRONG_AMOUNT = "amount_or_currency_mismatch";

function explain(deposit: AdminDeposit): string {
  if (deposit.status === "succeeded") return `Added ${formatDateTime(deposit.paid_at)}`;
  if (deposit.status === "pending") return "Paystack hasn't told us yet";
  switch (deposit.failure_reason) {
    case WRONG_AMOUNT:
      return "Paid, but not the amount asked for";
    case "initialize_failed":
      return "Paystack could not be reached";
    case "reversed":
      return "The payment was reversed";
    default:
      return "They didn't finish paying";
  }
}

/** The top-up was paid with another amount. Only Paystack's figure can be added, and only by agreeing to it. */
function OtherAmountDialog({ check, onClose, onAdded }: { check: DepositCheck; onClose: () => void; onAdded: () => void }) {
  const { deposit, paystack } = check;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const paid = paystack.amount ?? 0;
  const inCedis = paystack.currency === "GHS" && paid > 0;

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const result = await api<DepositCheck>(`/admin/deposits/${deposit.id}/check/`, {
        method: "POST",
        body: { agreed_pesewas: paid },
      });
      if (result.deposit.status !== "succeeded") {
        setError("Paystack gives a different amount now. Close this and check again.");
        return;
      }
      toast.success(`${formatGhs(paid)} added to ${fullName(deposit.user)}'s wallet.`);
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the money. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{inCedis ? `They paid ${formatGhs(paid)}` : `They paid in ${paystack.currency ?? "another currency"}`}</DialogTitle>
          <DialogDescription>
            {inCedis
              ? `${fullName(deposit.user)} asked for ${formatGhs(deposit.amount_pesewas)}, and Paystack says ${formatGhs(paid)} arrived. Add what arrived to their wallet, or refund it in Paystack.`
              : `Tsumi wallets are in GHS, so this can't be added. Refund ${deposit.reference} in Paystack.`}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {inCedis && (
            <Button onClick={add} disabled={busy}>
              {busy ? "Adding..." : `Add ${formatGhs(paid)}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function TopUpsPage() {
  const client = useQueryClient();
  const can = useCan();
  const { get, set } = useFilters();
  const [checking, setChecking] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState<DepositCheck | null>(null);

  // The ones that need a look can be from any day, so the period is for the others.
  const show = get("show") || "attention";
  const attention = show === "attention";
  const params = {
    attention: attention ? "1" : "",
    status: attention || show === "all" ? "" : show,
    from: attention ? "" : get("from"),
    to: attention ? "" : get("to"),
    q: get("q"),
    user: get("user"),
    page: get("page"),
  };

  async function check(deposit: AdminDeposit) {
    setChecking(deposit.id);
    try {
      const result = await api<DepositCheck>(`/admin/deposits/${deposit.id}/check/`, { method: "POST", body: {} });
      if (result.deposit.status === "succeeded") toast.success(`${formatGhs(result.deposit.amount_pesewas)} added to their wallet.`);
      else if (result.deposit.failure_reason === WRONG_AMOUNT) setMismatch(result);
      else if (result.deposit.status === "failed") toast("Paystack says it wasn't paid, so there is nothing to add.");
      else toast(`Paystack is still waiting for the payment (${result.paystack.status ?? "no status"}). Check again later.`);
      client.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not ask Paystack. Try again.");
    } finally {
      setChecking(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Top-ups"
        description="When a customer paid but their wallet didn't change, check it with Paystack here."
        actions={<DownloadButton path="/admin/deposits/" params={params} name="top-ups" />}
      />
      <Filters>
        <SearchBox
          label="Search top-ups"
          placeholder="Name, phone or reference"
          value={params.q}
          // A search is for one top-up, whatever became of it.
          onSearch={(q) => set(q && attention ? { q, show: "all" } : { q })}
        />
        <NativeSelect aria-label="Show" value={show} onChange={(e) => set({ show: e.target.value })}>
          <option value="attention">Need a look</option>
          <option value="pending">Pending</option>
          <option value="succeeded">Added</option>
          <option value="failed">Failed</option>
          <option value="all">All</option>
        </NativeSelect>
        {!attention && <PeriodFilter any="Any time" from={params.from} to={params.to} onChange={set} />}
        <OnlyUser id={params.user} onClear={() => set({ user: "" })} />
      </Filters>
      <PagedList<AdminDeposit>
        name="deposits"
        path="/admin/deposits/"
        params={params}
        onPage={(page) => set({ page })}
        empty={
          <EmptyState
            title={attention ? "Every top-up arrived" : "No top-ups match"}
            hint={attention ? "One shows up here when Paystack goes quiet for two hours, or the wrong amount is paid." : undefined}
          />
        }
      >
        {(deposits) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Who</TableHead>
                <TableHead className="hidden sm:table-cell">Status</TableHead>
                <TableHead className="hidden lg:table-cell">Reference</TableHead>
                <TableHead className="hidden md:table-cell">Started</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                {can("money", "manage") && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {deposits.map((deposit) => (
                <TableRow key={deposit.id}>
                  <TableCell>
                    <PersonLink user={deposit.user} className="font-medium" />
                    {!isErased(deposit.user) && (
                      <div className="text-xs text-muted-foreground">{deposit.user.phone_number ?? deposit.user.email}</div>
                    )}
                    <div className="mt-1 space-y-1 text-xs text-muted-foreground sm:hidden">
                      <StatusBadge status={deposit.status} />
                      <div>{explain(deposit)}</div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <StatusBadge status={deposit.status} />
                    <div className="mt-1 text-xs text-muted-foreground">{explain(deposit)}</div>
                  </TableCell>
                  <TableCell className="hidden font-mono text-xs lg:table-cell">{deposit.reference}</TableCell>
                  <TableCell className="hidden whitespace-nowrap md:table-cell" title={formatDateTime(deposit.created_at)}>
                    {timeAgo(deposit.created_at)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatGhs(deposit.amount_pesewas)}</TableCell>
                  {can("money", "manage") && (
                    <TableCell className="text-right">
                      {deposit.status !== "succeeded" && deposit.failure_reason !== "initialize_failed" && (
                        <Button size="sm" variant="outline" disabled={checking !== null} onClick={() => check(deposit)}>
                          {checking === deposit.id ? "Asking..." : "Check"}
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </PagedList>
      {mismatch && (
        <OtherAmountDialog
          check={mismatch}
          onClose={() => setMismatch(null)}
          onAdded={() => {
            setMismatch(null);
            client.invalidateQueries();
          }}
        />
      )}
    </>
  );
}
