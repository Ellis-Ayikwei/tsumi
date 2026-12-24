"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { DownloadButton, Filters, OnlyUser, PeriodFilter, SearchBox } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { PersonLink } from "@/components/person-link";
import { EmptyState } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCan } from "@/lib/access";
import { api, ApiError } from "@/lib/api";
import { useFilters } from "@/lib/filters";
import { countOf, formatDateTime, fullName, timeAgo } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { AdminWithdrawal } from "@/lib/types";

const NETWORKS: Record<string, string> = { mtn: "MTN MoMo", telecel: "Telecel Cash", airteltigo: "AirtelTigo Money" };

const totalOf = (withdrawals: AdminWithdrawal[]) => formatGhs(withdrawals.reduce((sum, w) => sum + w.amount_pesewas, 0));

/** Whoever took over an account would have its details changed before asking for its money. */
function ChangedLately({ at }: { at: string | null }) {
  if (!at) return null;
  return (
    <span className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      Staff changed their details {timeAgo(at)}. Call them before you pay.
    </span>
  );
}

export default function WithdrawalsPage() {
  const client = useQueryClient();
  const can = useCan();
  const { get, set } = useFilters();
  // Ticked to be marked as paid together. Kept from page to page.
  const [ticked, setTicked] = useState<AdminWithdrawal[]>([]);
  const [unpaid, setUnpaid] = useState<{ withdrawal: AdminWithdrawal; why: string }[]>([]);

  const status = get("status") || "pending";
  const pending = status === "pending";
  const manage = can("money", "manage");
  const params = {
    status: status === "all" ? "" : status,
    network: get("network"),
    q: get("q"),
    user: get("user"),
    from: get("from"),
    to: get("to"),
    page: get("page"),
  };
  // Another filter shows other people, so nobody stays ticked out of sight.
  const filter = (next: Record<string, string>) => {
    setTicked([]);
    set(next);
  };
  const isTicked = (w: AdminWithdrawal) => ticked.some(({ id }) => id === w.id);

  const settle = async (w: AdminWithdrawal, action: "approve" | "reject", body: Record<string, string>) => {
    await api(`/admin/withdrawals/${w.id}/${action}/`, { method: "POST", body });
    setTicked(ticked.filter(({ id }) => id !== w.id));
    client.invalidateQueries();
    toast.success(action === "approve" ? "Marked as paid." : "Rejected. Money returned to the wallet.");
  };

  /** One by one, so one that someone else settled meanwhile doesn't hold up the others. */
  async function payTicked(payout_reference: string) {
    const failed: typeof unpaid = [];
    for (const withdrawal of ticked) {
      try {
        await api(`/admin/withdrawals/${withdrawal.id}/approve/`, { method: "POST", body: { payout_reference } });
      } catch (err) {
        failed.push({ withdrawal, why: err instanceof ApiError ? err.message : "Something went wrong." });
      }
    }
    if (failed.length < ticked.length) toast.success(`${countOf(ticked.length - failed.length, "withdrawal")} marked as paid.`);
    setUnpaid(failed);
    setTicked([]);
    client.invalidateQueries();
  }

  return (
    <>
      <PageHeader
        title="Withdrawals"
        description="Send the MoMo payment first, then mark it paid with the MoMo transaction ID."
        actions={<DownloadButton path="/admin/withdrawals/" params={params} name="withdrawals" />}
      />
      <Filters>
        <SearchBox label="Search withdrawals" placeholder="Name, number or MoMo ID" value={params.q} onSearch={(q) => filter({ q })} />
        <NativeSelect aria-label="Status" value={status} onChange={(e) => filter({ status: e.target.value })}>
          <option value="pending">Pending</option>
          <option value="paid">Paid</option>
          <option value="rejected">Rejected</option>
          <option value="all">All</option>
        </NativeSelect>
        <NativeSelect aria-label="Network" value={params.network} onChange={(e) => filter({ network: e.target.value })}>
          <option value="">Any network</option>
          {Object.entries(NETWORKS).map(([network, label]) => (
            <option key={network} value={network}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <PeriodFilter any="Any time" from={params.from} to={params.to} onChange={filter} />
        <OnlyUser id={params.user} onClear={() => filter({ user: "" })} />
      </Filters>

      {unpaid.length > 0 && (
        <div role="alert" className="mb-4 space-y-2 rounded-lg border border-destructive p-4 text-sm">
          <p className="font-medium">
            {unpaid.length === 1 ? "This one wasn't marked as paid:" : `These ${unpaid.length} weren't marked as paid:`}
          </p>
          <ul className="space-y-1">
            {unpaid.map(({ withdrawal, why }) => (
              <li key={withdrawal.id}>
                {fullName(withdrawal.user)}, {formatGhs(withdrawal.amount_pesewas)} to {withdrawal.momo_number}: {why}
              </li>
            ))}
          </ul>
          <Button size="sm" variant="outline" onClick={() => setUnpaid([])}>
            Close
          </Button>
        </div>
      )}

      <PagedList<AdminWithdrawal>
        name="withdrawals"
        path="/admin/withdrawals/"
        params={params}
        onPage={(page) => set({ page })}
        empty={<EmptyState title={pending ? "Nothing to pay out" : "No withdrawals match"} />}
      >
        {(withdrawals) => {
          const allTicked = withdrawals.every(isTicked);
          return (
            <Table>
              <TableHeader>
                <TableRow>
                  {pending && manage && (
                    <TableHead className="w-10">
                      <input
                        type="checkbox"
                        aria-label="Tick all on this page"
                        checked={allTicked}
                        onChange={() =>
                          setTicked(allTicked ? ticked.filter((w) => !withdrawals.some(({ id }) => id === w.id)) : [...ticked, ...withdrawals.filter((w) => !isTicked(w))])
                        }
                        className="block h-5 w-5 accent-foreground"
                      />
                    </TableHead>
                  )}
                  <TableHead className="hidden md:table-cell">Requested</TableHead>
                  <TableHead>Pay to</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  {!pending && <TableHead>Status</TableHead>}
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {withdrawals.map((w) => (
                  <TableRow key={w.id} data-state={isTicked(w) ? "selected" : undefined}>
                    {pending && manage && (
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`${fullName(w.user)}, ${formatGhs(w.amount_pesewas)}`}
                          checked={isTicked(w)}
                          onChange={() => setTicked(isTicked(w) ? ticked.filter(({ id }) => id !== w.id) : [...ticked, w])}
                          className="block h-5 w-5 accent-foreground"
                        />
                      </TableCell>
                    )}
                    <TableCell className="hidden whitespace-nowrap md:table-cell">{formatDateTime(w.created_at)}</TableCell>
                    <TableCell>
                      <PersonLink user={w.user} className="font-medium" />
                      <div className="font-mono">{w.momo_number}</div>
                      <div className="text-xs text-muted-foreground">{NETWORKS[w.network]}</div>
                      {w.status === "pending" && <ChangedLately at={w.details_changed_at} />}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatGhs(w.amount_pesewas)}</TableCell>
                    {!pending && (
                      <TableCell>
                        <StatusBadge status={w.status} />
                        {w.payout_reference && <div className="text-xs text-muted-foreground">{w.payout_reference}</div>}
                        {w.rejection_reason && <div className="text-xs text-muted-foreground">{w.rejection_reason}</div>}
                        {w.reviewed_by_email && (
                          <div className="break-all text-xs text-muted-foreground">
                            {formatDateTime(w.reviewed_at)} by {w.reviewed_by_email}
                          </div>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="text-right">
                      {w.status === "pending" && manage && (
                        <div className="flex flex-col justify-end gap-2 sm:flex-row">
                          <ConfirmDialog
                            trigger={<Button size="sm">Mark paid</Button>}
                            title={`Mark ${formatGhs(w.amount_pesewas)} as paid?`}
                            description={
                              <>
                                Only do this after sending the money to {w.momo_number} ({NETWORKS[w.network]}).
                                <ChangedLately at={w.details_changed_at} />
                              </>
                            }
                            confirmLabel="Mark paid"
                            field={{ label: "MoMo transaction ID", placeholder: "e.g. 12345678901", required: true, maxLength: 100 }}
                            onConfirm={(payout_reference) => settle(w, "approve", { payout_reference })}
                          />
                          <ConfirmDialog
                            trigger={<Button size="sm" variant="outline">Reject</Button>}
                            title="Reject this withdrawal?"
                            description="The amount goes back to the user's Tsumi wallet."
                            confirmLabel="Reject"
                            confirmVariant="destructive"
                            field={{ label: "Reason (shown to the user)", required: true, placeholder: "MoMo name does not match the account" }}
                            onConfirm={(reason) => settle(w, "reject", { reason })}
                          />
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          );
        }}
      </PagedList>

      {ticked.length > 0 && (
        <div className="sticky bottom-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 pl-4 shadow-lg">
          <p className="text-sm font-medium tabular-nums">
            {countOf(ticked.length, "withdrawal")}, {totalOf(ticked)}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setTicked([])}>
              Untick
            </Button>
            <ConfirmDialog
              trigger={<Button>Mark all paid</Button>}
              title={`Mark ${countOf(ticked.length, "withdrawal")} as paid?`}
              description={`Only do this after sending ${totalOf(ticked)} in all. Each person is told that their money was sent.`}
              confirmLabel="Mark all paid"
              field={{ label: "MoMo transaction or batch ID", placeholder: "e.g. 12345678901", required: true, maxLength: 100 }}
              onConfirm={payTicked}
            >
              <ul className="max-h-60 divide-y overflow-y-auto border-y text-sm">
                {ticked.map((w) => (
                  <li key={w.id} className="py-2">
                    <div className="flex justify-between gap-4">
                      <span className="min-w-0 truncate">{fullName(w.user)}</span>
                      <span className="shrink-0 tabular-nums">{formatGhs(w.amount_pesewas)}</span>
                    </div>
                    <div className="text-muted-foreground">
                      {w.momo_number}, {NETWORKS[w.network]}
                    </div>
                    <ChangedLately at={w.details_changed_at} />
                  </li>
                ))}
              </ul>
            </ConfirmDialog>
          </div>
        </div>
      )}
    </>
  );
}
