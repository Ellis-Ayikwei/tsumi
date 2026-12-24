"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Scale } from "lucide-react";
import Link from "next/link";
import { ENTRY_LABELS } from "@tsumi/ui/lib/types";

import { DownloadButton, Filters, OnlyUser, PeriodFilter } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useFilters } from "@/lib/filters";
import { formatDateTime, humanize } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { BooksCheck, LedgerEntry } from "@/lib/types";

/** Adds the whole ledger up and says in words whether the money is where it should be. */
function BooksCheckButton() {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["books-check"],
    queryFn: () => api<BooksCheck>("/admin/ledger/check/"),
    enabled: false,
  });
  const problems = data && [
    data.wallets_off > 0 && `${data.wallets_off} wallets show a balance that is not the sum of their lines.`,
    ...(
      [
        ["Held for errands", data.escrow],
        ["Set aside for withdrawals", data.payouts],
      ] as const
    ).map(
      ([label, { balance_pesewas, owed }]) =>
        balance_pesewas !== owed && `${label}: ${formatGhs(balance_pesewas)}, but it should be ${formatGhs(owed)}.`
    ),
  ].filter(Boolean);

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <Button variant="outline" onClick={() => refetch()} disabled={isFetching}>
        <Scale /> {isFetching ? "Adding it up..." : "Check that it all adds up"}
      </Button>
      <div role="status" className="min-w-0 flex-1 basis-60">
        {error && !isFetching && <p className="text-destructive">Could not check. Try again.</p>}
        {problems?.length === 0 && data && !isFetching && (
          <p className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
            It adds up. {formatGhs(data.escrow.owed)} is held for errands and {formatGhs(data.payouts.owed)} for withdrawals.
          </p>
        )}
        {!isFetching && problems && problems.length > 0 && (
          <ul className="text-destructive">
            {problems.map((problem) => (
              <li key={String(problem)}>{problem}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function LedgerPage() {
  const { get, set } = useFilters();
  const params = {
    wallet_kind: get("wallet_kind"),
    entry_type: get("entry_type"),
    user: get("user"),
    from: get("from"),
    to: get("to"),
    page: get("page"),
  };

  return (
    <>
      <PageHeader
        title="Ledger"
        description="Every balance change, newest first. Lines sharing a transfer ID are the two sides of one transfer."
        actions={<DownloadButton path="/admin/ledger/" params={params} name="ledger-lines" />}
      />
      <BooksCheckButton />
      <Filters>
        <NativeSelect aria-label="Wallet" value={params.wallet_kind} onChange={(e) => set({ wallet_kind: e.target.value })}>
          <option value="">All wallets</option>
          <option value="user">User wallets</option>
          <option value="escrow">Escrow</option>
          <option value="platform">Platform</option>
          <option value="payout_clearing">Payout clearing</option>
        </NativeSelect>
        <NativeSelect aria-label="Entry type" value={params.entry_type} onChange={(e) => set({ entry_type: e.target.value })}>
          <option value="">All types</option>
          {Object.entries(ENTRY_LABELS).map(([type, label]) => (
            <option key={type} value={type}>{label}</option>
          ))}
        </NativeSelect>
        <PeriodFilter any="Any time" from={params.from} to={params.to} onChange={set} />
        <OnlyUser id={params.user} onClear={() => set({ user: "" })} />
      </Filters>
      <PagedList<LedgerEntry>
        name="ledger"
        path="/admin/ledger/"
        params={params}
        onPage={(page) => set({ page })}
        empty={<EmptyState title="No ledger lines match" />}
      >
        {(lines) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="hidden md:table-cell">When</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Wallet</TableHead>
                <TableHead className="hidden md:table-cell">Memo / errand</TableHead>
                <TableHead className="hidden lg:table-cell">By</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Balance after</TableHead>
                <TableHead className="hidden xl:table-cell">Transfer</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((line) => (
                <TableRow key={line.id}>
                  <TableCell className="hidden whitespace-nowrap md:table-cell">{formatDateTime(line.created_at)}</TableCell>
                  <TableCell>
                    {ENTRY_LABELS[line.entry_type]}
                    <div className="text-xs text-muted-foreground md:hidden">{formatDateTime(line.created_at)}</div>
                  </TableCell>
                  <TableCell className="break-all">{line.wallet_owner_email ?? humanize(line.wallet_kind)}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {line.errand ? <Link href={`/errands/${line.errand}`} className="underline">errand</Link> : line.memo}
                  </TableCell>
                  <TableCell className="hidden break-all text-muted-foreground lg:table-cell">{line.actor_email ?? "Tsumi"}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{formatGhs(line.amount_pesewas)}</TableCell>
                  <TableCell className="hidden whitespace-nowrap text-right tabular-nums sm:table-cell">{formatGhs(line.balance_after_pesewas)}</TableCell>
                  <TableCell className="hidden font-mono text-xs text-muted-foreground xl:table-cell">{line.transfer_id.slice(0, 8)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </PagedList>
    </>
  );
}
