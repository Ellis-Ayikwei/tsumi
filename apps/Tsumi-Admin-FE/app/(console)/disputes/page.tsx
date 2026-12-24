"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { Filters, OnlyUser } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { EmptyState } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { NativeSelect } from "@/components/ui/native-select";
import { DISPUTE_REASONS } from "@/lib/errands";
import { useFilters } from "@/lib/filters";
import { fullName, timeAgo } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { AdminDispute } from "@/lib/types";

export default function DisputesPage() {
  const { get, set } = useFilters();
  const status = get("status") || "open";
  const user = get("user");

  return (
    <>
      <PageHeader
        title="Disputes"
        description="Open one to read their chat and decide who gets the money. The longest waiting comes first."
      />
      <Filters>
        <NativeSelect aria-label="Status" value={status} onChange={(e) => set({ status: e.target.value })}>
          <option value="open">Open</option>
          <option value="resolved">Resolved</option>
          <option value="all">All</option>
        </NativeSelect>
        <OnlyUser id={user} onClear={() => set({ user: "" })} />
      </Filters>
      <PagedList<AdminDispute>
        name="disputes"
        path="/admin/disputes/"
        params={{ status: status === "all" ? "" : status, user, page: get("page") }}
        onPage={(page) => set({ page })}
        empty={<EmptyState title={status === "open" ? "No open disputes" : "Nothing here"} />}
      >
        {(disputes) => (
          <ul className="divide-y rounded-xl border bg-card">
            {disputes.map((dispute) => {
              const { errand } = dispute;
              return (
                <li key={dispute.id}>
                  <Link href={`/errands/${errand.id}`} className="flex items-center gap-4 px-4 py-4 hover:bg-accent">
                    <div className="min-w-0 flex-1 space-y-1 text-sm">
                      <p className="text-base font-medium">{DISPUTE_REASONS[dispute.reason]}</p>
                      <p className="line-clamp-2 break-words">{dispute.description}</p>
                      <p className="text-muted-foreground">
                        {errand.title}. {fullName(errand.customer)} and {errand.agent ? fullName(errand.agent) : "no runner"}.
                      </p>
                    </div>
                    <div className="shrink-0 space-y-1 text-right text-sm">
                      <p className="font-medium tabular-nums">{formatGhs(errand.price_pesewas)}</p>
                      {dispute.resolution ? (
                        <StatusBadge status={dispute.resolution} />
                      ) : (
                        <p className="text-muted-foreground">{timeAgo(dispute.created_at)}</p>
                      )}
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </PagedList>
    </>
  );
}
