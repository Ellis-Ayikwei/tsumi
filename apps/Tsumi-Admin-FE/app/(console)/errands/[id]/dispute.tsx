"use client";

import { Phone, PhoneMissed } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCan } from "@/lib/access";
import { DISPUTE_REASONS, useErrandAction } from "@/lib/errands";
import { countOf, formatDateTime, formatRating, fullName, timeAgo } from "@/lib/format";
import { asTyped, feeOf, formatGhs, parseGhsToPesewas } from "@/lib/money";
import type { AdminErrandDetail, ChatLine, Resolution } from "@/lib/types";
import { cn } from "@/lib/utils";

const NOTE = { label: "Tell them why (they both see it)", multiline: true, required: true };

/** What happened, who they are, and the decision. */
export function DisputePanel({ errand }: { errand: AdminErrandDetail }) {
  const can = useCan();
  const act = useErrandAction();
  const { dispute, track_record: record } = errand;
  if (!dispute || !record || !errand.agent) return null;
  const customer = fullName(errand.customer);
  const runner = fullName(errand.agent);

  const decide = (resolution: Resolution, note: string, done: string, refundPesewas: number | null = null) =>
    act(errand.id, `/admin/disputes/${dispute.id}/resolve/`, { resolution, refund_pesewas: refundPesewas, note }, done);
  const outcome = {
    refund_customer: `${customer} was refunded`,
    release_agent: `${runner} was paid`,
    split: `${formatGhs(dispute.refund_pesewas ?? 0)} went back to ${customer} and ${runner} was paid ${formatGhs(errand.agent_payout_pesewas)}`,
  };

  return (
    <Card className={cn(dispute.status === "open" && "border-destructive")}>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="text-base">{DISPUTE_REASONS[dispute.reason]}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {fullName(dispute.opened_by)}, the {dispute.opened_by.id === errand.customer.id ? "customer" : "runner"}, opened this{" "}
            <time dateTime={dispute.created_at} title={formatDateTime(dispute.created_at)}>
              {timeAgo(dispute.created_at)}
            </time>
          </p>
        </div>
        <StatusBadge status={dispute.status} />
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="whitespace-pre-wrap break-words text-base">{dispute.description}</p>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{customer}, customer</dt>
            <dd>
              {countOf(record.customer.completed, "errand")} done, {countOf(record.customer.disputes - 1, "earlier dispute")}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{runner}, runner</dt>
            <dd>
              {countOf(record.runner.completed, "errand")} done, {countOf(record.runner.disputes - 1, "earlier dispute")}
              {record.runner.avg_rating_centi > 0 && `, rated ${formatRating(record.runner.avg_rating_centi)}`}
            </dd>
          </div>
        </dl>
        {dispute.resolution ? (
          <p className="border-t pt-4">
            {outcome[dispute.resolution]} on {formatDateTime(dispute.resolved_at)}
            {dispute.resolved_by_email && ` by ${dispute.resolved_by_email}`}.
            {dispute.resolution_note && ` "${dispute.resolution_note}"`}
          </p>
        ) : (
          can("disputes", "manage") && (
            <div className="flex flex-wrap gap-2 border-t pt-4">
              <ConfirmDialog
                trigger={<Button variant="outline">Refund the customer</Button>}
                title={`Refund ${customer}?`}
                description={`${formatGhs(errand.price_pesewas)} goes back to their wallet and ${runner} is paid nothing. This cannot be undone.`}
                confirmLabel="Refund the customer"
                field={NOTE}
                onConfirm={(note) => decide("refund_customer", note, `${customer} was refunded.`)}
              />
              <ConfirmDialog
                trigger={<Button variant="outline">Pay the runner</Button>}
                title={`Pay ${runner}?`}
                description={`${formatGhs(errand.agent_payout_pesewas)} goes to them and ${formatGhs(errand.commission_pesewas)} to Tsumi. This cannot be undone.`}
                confirmLabel="Pay the runner"
                field={NOTE}
                onConfirm={(note) => decide("release_agent", note, `${runner} was paid.`)}
              />
              <SplitDialog
                errand={errand}
                runner={runner}
                onSplit={(refund, note) => decide("split", note, "The money was split.", refund)}
              />
            </div>
          )
        )}
      </CardContent>
    </Card>
  );
}

/** For when both were partly right: some goes back to the customer, the runner is paid for the rest. */
function SplitDialog({
  errand,
  runner,
  onSplit,
}: {
  errand: AdminErrandDetail;
  runner: string;
  onSplit: (refundPesewas: number, note: string) => Promise<unknown>;
}) {
  const price = errand.price_pesewas;
  const [amount, setAmount] = useState(asTyped(Math.floor(price / 2)));
  const refund = parseGhsToPesewas(amount);
  const possible = refund !== null && refund > 0 && refund < price;
  const fee = possible ? feeOf(price - refund, errand.commission_bps) : 0;

  return (
    <ConfirmDialog
      trigger={<Button variant="outline">Split it</Button>}
      title={`Split ${formatGhs(price)} between them?`}
      description="Choose what goes back to the customer. The runner is paid for the rest. This cannot be undone."
      confirmLabel="Split it"
      ready={possible}
      field={NOTE}
      onConfirm={(note) => onSplit(refund ?? 0, note)}
    >
      <div className="grid gap-2">
        <Label htmlFor="split-refund">Back to {fullName(errand.customer)}, in GHS</Label>
        <Input
          id="split-refund"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={!possible}
          aria-describedby="split-rest"
        />
        <p id="split-rest" className={cn("text-sm", possible ? "text-muted-foreground" : "text-destructive")}>
          {possible
            ? `${runner} gets ${formatGhs(price - refund - fee)} and Tsumi's fee is ${formatGhs(fee)}.`
            : `Enter an amount above 0 and below ${asTyped(price)}.`}
        </p>
      </div>
    </ConfirmDialog>
  );
}

function lengthOf(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function callResult({ call_status, answered_at, ended_at }: ChatLine): string {
  if (!answered_at) return { missed: "not answered", declined: "declined", busy: "line busy" }[call_status as string] ?? "ringing";
  return ended_at ? lengthOf(new Date(ended_at).getTime() - new Date(answered_at).getTime()) : "answered";
}

/** A photo or a voice note, straight from the private storage. */
function SentFile({ line }: { line: ChatLine }) {
  if (!line.file_url) {
    return (
      <span className="rounded-2xl border px-3 py-2">
        This {line.kind === "photo" ? "photo" : "voice note"} can&apos;t be opened: file storage is not set up.
      </span>
    );
  }
  if (line.kind === "voice") {
    return (
      <span className={cn("flex max-w-full flex-wrap items-center gap-x-3 gap-y-1", line.from_runner && "justify-end")}>
        <audio controls preload="none" src={line.file_url} className="h-10 w-72 max-w-full" />
        Voice note, {lengthOf(line.duration_ms ?? 0)}
      </span>
    );
  }
  return (
    <a href={line.file_url} target="_blank" rel="noreferrer" className="rounded-2xl focus-visible:outline-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={line.file_url}
        width={line.width ?? undefined}
        height={line.height ?? undefined}
        loading="lazy"
        alt="Photo, opens in full"
        className="h-auto max-h-72 w-auto max-w-full rounded-2xl border"
      />
    </a>
  );
}

/** What the customer and the runner wrote to each other. The API sends it only with a dispute. */
export function ChatCard({ errand }: { errand: AdminErrandDetail }) {
  const { chat, agent } = errand;
  if (!chat || !agent) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Their chat</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {chat.length === 0 && <p className="text-muted-foreground">They didn&apos;t write or call each other here.</p>}
        {chat.length === 500 && <p className="mb-4 text-muted-foreground">Only the newest 500 lines are shown.</p>}
        <ol className="max-h-[32rem] space-y-3 overflow-y-auto">
          {chat.map((line, i) => (
            <li key={line.id} className={cn("flex flex-col", line.from_runner ? "items-end" : "items-start")}>
              {chat[i - 1]?.from_runner !== line.from_runner && (
                <span className="mb-1 text-xs font-medium">{fullName(line.from_runner ? agent : errand.customer)}</span>
              )}
              {line.kind === "call" ? (
                <span className="flex items-center gap-2 rounded-2xl border px-3 py-2">
                  {line.answered_at ? <Phone className="h-4 w-4" aria-hidden /> : <PhoneMissed className="h-4 w-4" aria-hidden />}
                  Voice call, {callResult(line)}
                </span>
              ) : line.kind !== "text" ? (
                <SentFile line={line} />
              ) : (
                <span
                  className={cn(
                    "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2",
                    line.from_runner ? "bg-primary text-primary-foreground" : "bg-muted"
                  )}
                >
                  {line.body}
                </span>
              )}
              <time dateTime={line.created_at} className="mt-1 text-xs text-muted-foreground">
                {formatDateTime(line.created_at)}
              </time>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
