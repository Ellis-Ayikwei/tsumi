"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatGhs } from "@/lib/money";
import type { FigureName, Report } from "@/lib/types";
import { cn } from "@/lib/utils";

const LABELS: Record<FigureName, string> = {
  posted: "Errands posted",
  completed: "Errands done",
  cancelled: "Cancelled or refunded",
  sales_pesewas: "Paid for errands",
  fees_pesewas: "Tsumi's fees",
  topups_pesewas: "Topped up",
  withdrawals_pesewas: "Paid out to runners",
  new_customers: "New customers",
  new_runners: "New runners",
};

const show = (name: FigureName, value: number) => (name.endsWith("_pesewas") ? formatGhs(value) : value.toLocaleString());

function formatDay(iso: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }): string {
  return new Date(iso).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
}

/** "12 Dec", "Week of 7 Dec" or "Dec 2026": what one bar stands for. */
function nameOf(step: string, unit: Report["step"]): string {
  if (unit === "month") return formatDay(step, { month: "short", year: "numeric" });
  return unit === "week" ? `Week of ${formatDay(step)}` : formatDay(step);
}

/** Against the same number of days before: "+12%", or in words when a percentage says nothing. */
function changeOf(total: number, before: number): string {
  if (total === before) return total ? "Same as before" : "";
  if (!before) return "None before";
  const percent = Math.round(((total - before) / before) * 100);
  return `${percent > 0 ? "+" : ""}${percent.toLocaleString()}%`;
}

/** The days a report covers and what it compares them with, for the top of its page. */
export function periodOf({ from, to }: Report): string {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  const long: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
  if (days === 1) return `${formatDay(from, long)}, compared with the day before`;
  return `${formatDay(from, long)} to ${formatDay(to, long)}, compared with the ${days} days before`;
}

/**
 * Figures over the same time, one under the other: the total, how it changed, and a bar per
 * day, week or month. Pointing at a day shows that day in every row, here and in the cards
 * beside it, which is why `at` lives with whoever shows them.
 */
export function FigureCard({
  title,
  names,
  report,
  at,
  onPoint,
  action,
}: {
  title: string;
  names: FigureName[];
  report: Report;
  at: number | null;
  onPoint: (at: number | null) => void;
  action?: React.ReactNode;
}) {
  const { steps, step } = report;
  const rows = names.flatMap((name) => {
    const figure = report.figures[name];
    return figure ? [{ name, ...figure }] : [];
  });
  if (rows.length === 0) return null;
  const last = steps.length - 1;
  // Where a label sits: under its bar, and still inside the card at both ends.
  const place = (i: number) => {
    const x = `${((i + 0.5) / steps.length) * 100}%`;
    return { left: x, transform: `translateX(-${x})` };
  };

  const point = (e: React.PointerEvent<HTMLElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    onPoint(Math.min(last, Math.max(0, Math.floor(((e.clientX - left) / width) * steps.length))));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const next = { ArrowLeft: (at ?? last) - 1, ArrowRight: (at ?? last) + 1, Home: 0, End: last }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onPoint(Math.min(last, Math.max(0, next)));
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-baseline justify-between gap-4 space-y-0 px-4 pb-2 sm:px-6">
        <CardTitle className="text-base">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent className="px-4 sm:px-6">
        {rows.map(({ name, series, total, before }) => {
          const highest = Math.max(...series);
          // One number per row: the day pointed at, otherwise the highest.
          const labelled = at ?? (highest > 0 ? series.indexOf(highest) : null);
          return (
            <div key={name} className="py-3 sm:grid sm:grid-cols-[11rem_1fr] sm:items-end sm:gap-6">
              <div className="flex flex-wrap items-baseline gap-x-3 sm:block">
                <p className="w-full text-sm text-muted-foreground">{LABELS[name]}</p>
                <p className="text-xl font-semibold">{show(name, total)}</p>
                <p className="text-sm text-muted-foreground">{changeOf(total, before)}</p>
              </div>
              {last > 0 && (
                <div
                  aria-hidden
                  className="relative cursor-default touch-pan-y pt-5"
                  onPointerDown={point}
                  onPointerMove={point}
                  onPointerLeave={(e) => e.pointerType === "mouse" && onPoint(null)}
                >
                  {labelled !== null && (
                    <span className="absolute top-0 whitespace-nowrap text-xs tabular-nums" style={place(labelled)}>
                      {show(name, series[labelled])}
                    </span>
                  )}
                  <div className="flex h-12 items-end border-b">
                    {series.map((value, i) => (
                      <span key={steps[i]} className="flex h-full flex-1 items-end justify-center px-px">
                        {value > 0 && (
                          <span
                            className={cn(
                              "min-h-0.5 w-full max-w-6 rounded-t bg-brand transition-opacity",
                              at !== null && at !== i && "opacity-30"
                            )}
                            style={{ height: `${(value / highest) * 100}%` }}
                          />
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {last > 0 && (
          <div className="sm:grid sm:grid-cols-[11rem_1fr] sm:gap-6">
            <div
              role="slider"
              tabIndex={0}
              aria-label={`${title}, ${step} by ${step}`}
              aria-valuemin={0}
              aria-valuemax={last}
              aria-valuenow={at ?? last}
              aria-valuetext={`${nameOf(steps[at ?? last], step)}: ${rows
                .map(({ name, series }) => `${LABELS[name]} ${show(name, series[at ?? last])}`)
                .join(", ")}`}
              onKeyDown={onKey}
              onFocus={() => onPoint(at ?? last)}
              onBlur={() => onPoint(null)}
              className="relative h-6 rounded text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:col-start-2"
            >
              {at === null ? (
                <span className="flex justify-between">
                  <span>{nameOf(steps[0], step)}</span>
                  <span>{nameOf(steps[last], step)}</span>
                </span>
              ) : (
                <span className="absolute whitespace-nowrap font-medium text-foreground" style={place(at)}>
                  {nameOf(steps[at], step)}
                </span>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** The same figures as numbers, one line per day, week or month. */
export function FigureTable({ report }: { report: Report }) {
  const names = (Object.keys(LABELS) as FigureName[]).filter((name) => report.figures[name]);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="sticky left-0 bg-background">{{ day: "Day", week: "Week", month: "Month" }[report.step]}</TableHead>
          {names.map((name) => (
            <TableHead key={name} className="min-w-28 text-right">
              {LABELS[name]}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {report.steps.map((step, i) => (
          <TableRow key={step}>
            <TableCell className="sticky left-0 whitespace-nowrap bg-background">{nameOf(step, report.step)}</TableCell>
            {names.map((name) => (
              <TableCell key={name} className="whitespace-nowrap text-right tabular-nums">
                {show(name, report.figures[name]?.series[i] ?? 0)}
              </TableCell>
            ))}
          </TableRow>
        ))}
        <TableRow className="font-medium">
          <TableCell className="sticky left-0 bg-background">Total</TableCell>
          {names.map((name) => (
            <TableCell key={name} className="whitespace-nowrap text-right tabular-nums">
              {show(name, report.figures[name]?.total ?? 0)}
            </TableCell>
          ))}
        </TableRow>
      </TableBody>
    </Table>
  );
}
