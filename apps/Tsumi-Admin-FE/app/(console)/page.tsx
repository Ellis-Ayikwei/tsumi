"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Banknote, ChevronRight, Package, ShieldCheck, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { FigureCard } from "@/components/figures";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCan, useMe } from "@/lib/access";
import { api } from "@/lib/api";
import { formatRating } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { AdminStats, ErrandStatus, Queue, Report } from "@/lib/types";
import { cn } from "@/lib/utils";

const QUEUES: { queue: Queue; label: string; hint: string; href: string; Icon: typeof Package }[] = [
  {
    queue: "errands",
    label: "Stuck errands",
    hint: "No runner after an hour, or a day without moving",
    href: "/errands?attention=1",
    Icon: Package,
  },
  { queue: "disputes", label: "Open disputes", hint: "The money is on hold until you decide", href: "/disputes", Icon: AlertTriangle },
  { queue: "runners", label: "Runners to verify", hint: "They can't take errands until then", href: "/agents", Icon: ShieldCheck },
  { queue: "withdrawals", label: "Withdrawals to pay", hint: "Send the MoMo payment, then mark it paid", href: "/withdrawals", Icon: Banknote },
  { queue: "topups", label: "Top-ups that need a look", hint: "Money that didn't arrive as asked", href: "/topups", Icon: Wallet },
];

const STATUS_ORDER: ErrandStatus[] = [
  "open",
  "accepted",
  "in_progress",
  "delivered",
  "disputed",
  "completed",
  "cancelled",
  "refunded",
];

/** A short table of figures. A figure with an href opens the list behind it. */
function Figures({ title, rows }: { title: string; rows: { label: string; value: string; href?: string }[] }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="px-4 text-sm">
        {rows.map(({ label, value, href }) => {
          const row = (
            <>
              <span className="text-muted-foreground">{label}</span>
              <span className="font-medium tabular-nums">{value}</span>
            </>
          );
          const className = "flex items-baseline justify-between gap-4 rounded-md px-2 py-2";
          return href ? (
            <Link key={label} href={href} className={cn(className, "hover:bg-accent")}>
              {row}
            </Link>
          ) : (
            <div key={label} className={className}>
              {row}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

/** The figures that say most, for the last 30 days. */
function LastMonth() {
  const [at, setAt] = useState<number | null>(null);
  const { data } = useQuery({ queryKey: ["report"], queryFn: () => api<Report>("/admin/report/") });
  if (!data) return null;
  return (
    <FigureCard
      title="Last 30 days and the 30 before"
      names={["posted", "completed", "sales_pesewas", "fees_pesewas", "new_customers"]}
      report={data}
      at={at}
      onPoint={setAt}
      action={
        <Link href="/reports" className="shrink-0 text-sm underline">
          See reports
        </Link>
      }
    />
  );
}

export default function OverviewPage() {
  const { waiting, access } = useMe();
  const can = useCan();
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["stats"],
    queryFn: () => api<AdminStats>("/admin/stats/"),
  });
  const queues = QUEUES.filter(({ queue }) => waiting[queue] !== undefined);
  const { money, people, errands_by_status: errands } = data ?? {};

  if (Object.keys(access).length === 0) {
    return (
      <>
        <PageHeader title="Overview" />
        <EmptyState title="Your account can't open anything yet" hint="Ask an owner to give you access, under Settings and then Staff." />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Overview" />
      <div className="space-y-8">
        {queues.length > 0 && (
          <section aria-labelledby="waiting">
            <h2 id="waiting" className="mb-3 font-semibold">
              {queues.some(({ queue }) => waiting[queue]) ? "Waiting for you" : "Nothing is waiting for you"}
            </h2>
            <ul className="divide-y rounded-xl border bg-card">
              {queues.map(({ queue, label, hint, href, Icon }) => {
                const count = waiting[queue] ?? 0;
                return (
                  <li key={queue}>
                    <Link href={href} className="flex items-center gap-4 px-4 py-3 hover:bg-accent">
                      <Icon className={cn("h-5 w-5 shrink-0", !count && "text-muted-foreground")} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block", count ? "font-medium" : "text-muted-foreground")}>{label}</span>
                        {count > 0 && <span className="block text-sm text-muted-foreground">{hint}</span>}
                      </span>
                      <span className={cn("tabular-nums", count ? "text-2xl font-semibold" : "text-muted-foreground")}>
                        {count.toLocaleString()}
                      </span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {(can("errands") || can("money") || can("users")) && <LastMonth />}

        {isLoading && <LoadingRows rows={6} />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && (
          // Columns rather than a grid, so cards of different heights leave no holes.
          <div className="gap-4 lg:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
            {errands && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Errands by status</CardTitle>
                </CardHeader>
                <CardContent className="px-4 text-sm">
                  {STATUS_ORDER.map((status) => (
                    <Link
                      key={status}
                      href={`/errands?status=${status}`}
                      className="flex items-center justify-between rounded-md px-2 py-1.5 hover:bg-accent"
                    >
                      <StatusBadge status={status} />
                      <span className="font-medium tabular-nums">{(errands[status] ?? 0).toLocaleString()}</span>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            )}
            {money && (
              <>
                <Figures
                  title="Money now"
                  rows={[
                    { label: "Held for errands", value: formatGhs(money.escrow_held_pesewas), href: "/ledger?wallet_kind=escrow" },
                    { label: "Withdrawals to send", value: formatGhs(money.payout_clearing_pesewas), href: "/withdrawals" },
                    { label: "Tsumi's own balance", value: formatGhs(money.platform_balance_pesewas), href: "/ledger?wallet_kind=platform" },
                  ]}
                />
                <Figures
                  title="Since launch"
                  rows={[
                    { label: "Errands completed", value: money.all_time.completed_errands.toLocaleString() },
                    { label: "Earned by runners", value: formatGhs(money.all_time.earned_by_runners_pesewas) },
                    { label: "Runners who worked in the last 30 days", value: money.all_time.active_runners.toLocaleString() },
                    {
                      label: "Average rating",
                      value:
                        money.all_time.avg_rating_centi === null
                          ? "None yet"
                          : `${formatRating(money.all_time.avg_rating_centi)} from ${money.all_time.ratings_count.toLocaleString()}`,
                    },
                  ]}
                />
              </>
            )}
            {people && (
              <Figures
                title="People"
                rows={[
                  { label: "Customers", value: people.customers.toLocaleString(), href: "/users?user_type=customer" },
                  { label: "Runners", value: people.agents.toLocaleString(), href: "/users?user_type=agent" },
                  { label: "Suspended", value: people.suspended.toLocaleString(), href: "/users?state=suspended" },
                  { label: "Being deleted", value: people.leaving.toLocaleString(), href: "/users?state=leaving" },
                  { label: "Joined in the last 30 days", value: people.new_last_30d.toLocaleString(), href: "/users" },
                ]}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}
