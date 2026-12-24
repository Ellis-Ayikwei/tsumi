"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BarChart3, Table2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { FigureCard, FigureTable, periodOf } from "@/components/figures";
import { Filters, PeriodFilter } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { ErrorState, LoadingRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, qs } from "@/lib/api";
import { ERRAND_TYPES } from "@/lib/errands";
import { daysAgo, useFilters } from "@/lib/filters";
import { countOf, formatMinutes, formatRating, fullName } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { ErrandType, Ranked, Report } from "@/lib/types";
import { cn } from "@/lib/utils";

/** What people asked for, most first. */
function Types({ byType, params }: { byType: Partial<Record<ErrandType, number>>; params: string }) {
  const ranked = Object.entries(byType).sort(([, a], [, b]) => b - a) as [ErrandType, number][];
  const highest = ranked[0]?.[1] ?? 0;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">What people ask for</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {ranked.length === 0 && <p className="text-muted-foreground">No errands were posted.</p>}
        <ul className="space-y-3">
          {ranked.map(([type, count]) => (
            <li key={type}>
              <Link href={`/errands?type=${type}&${params}`} className="group block">
                <span className="flex justify-between gap-4">
                  <span className="group-hover:underline">{ERRAND_TYPES[type]}</span>
                  <span className="tabular-nums">{count.toLocaleString()}</span>
                </span>
                <span aria-hidden className="mt-1 block h-2 rounded-r bg-brand" style={{ width: `${(count / highest) * 100}%` }} />
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Ranking({ title, rows, empty }: { title: string; rows: Ranked[]; empty: string }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="px-2 text-sm">
        {rows.length === 0 && <p className="px-4 text-muted-foreground">{empty}</p>}
        <ol>
          {rows.map(({ user, errands, amount_pesewas }, i) => (
            <li key={user.id}>
              <Link href={`/users/${user.id}`} className="flex items-baseline gap-3 rounded-md px-4 py-2 hover:bg-accent">
                <span className="w-5 shrink-0 text-right tabular-nums text-muted-foreground">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{fullName(user)}</span>
                <span className="hidden shrink-0 text-muted-foreground sm:inline">{countOf(errands, "errand")}</span>
                <span className="shrink-0 tabular-nums">{formatGhs(amount_pesewas)}</span>
              </Link>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

export default function ReportsPage() {
  const { get, set } = useFilters();
  const [at, setAt] = useState<number | null>(null);
  const [from, to] = [get("from") || daysAgo(29), get("to") || daysAgo(0)];
  const numbers = get("view") === "numbers";
  const { data, error, isLoading, isPlaceholderData, refetch } = useQuery({
    queryKey: ["report", from, to],
    queryFn: () => api<Report>(`/admin/report/${qs({ from, to })}`),
    placeholderData: keepPreviousData,
  });
  const shared = data && { report: data, at, onPoint: setAt };

  return (
    <>
      <PageHeader title="Reports" description={data && periodOf(data)} />
      <Filters>
        <PeriodFilter
          from={from}
          to={to}
          onChange={(days) => {
            setAt(null);
            set(days);
          }}
        />
        <Button variant="outline" onClick={() => set({ view: numbers ? "" : "numbers" })}>
          {numbers ? <BarChart3 /> : <Table2 />} {numbers ? "Show bars" : "Show numbers"}
        </Button>
      </Filters>
      {isLoading && <LoadingRows rows={8} />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {data && shared && (
        <div aria-busy={isPlaceholderData} className={cn("space-y-4 transition-opacity", isPlaceholderData && "opacity-50")}>
          {data.step !== "day" && (
            <p className="text-sm text-muted-foreground">
              {data.step === "week" ? "Weeks start on Monday." : "Each bar is a calendar month."} The first and the last can be
              shorter than the others.
            </p>
          )}
          {numbers ? (
            <FigureTable report={data} />
          ) : (
            <>
              <FigureCard title="Errands" names={["posted", "completed", "cancelled"]} {...shared} />
              <FigureCard
                title="Money"
                names={["sales_pesewas", "fees_pesewas", "topups_pesewas", "withdrawals_pesewas"]}
                {...shared}
              />
              <FigureCard title="People" names={["new_customers", "new_runners"]} {...shared} />
            </>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {data.by_type && <Types byType={data.by_type} params={`from=${data.from}&to=${data.to}`} />}
            {data.minutes && data.reviews && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">How well it went</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p>
                    {data.minutes.waited === null
                      ? "No errand was finished, so there is nothing to time yet."
                      : `Half of the errands had a runner within ${formatMinutes(data.minutes.waited)}.`}
                    {data.minutes.worked !== null && ` From then on, half were delivered within ${formatMinutes(data.minutes.worked)}.`}
                  </p>
                  <p>
                    {data.reviews.count === 0
                      ? "Nobody left a review."
                      : `Customers gave ${formatRating(data.reviews.avg_centi)} stars on average, in ${countOf(data.reviews.count, "review")}.`}
                  </p>
                </CardContent>
              </Card>
            )}
            {data.top_runners && <Ranking title="Runners who earned most" rows={data.top_runners} empty="No runner earned anything." />}
            {data.top_customers && <Ranking title="Customers who spent most" rows={data.top_customers} empty="No customer paid for an errand." />}
          </div>
        </div>
      )}
    </>
  );
}
