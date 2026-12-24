"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { ErrorState, LoadingRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { asTyped, formatGhs, parseGhsToPesewas } from "@/lib/money";
import type { PlatformSettings, Rules } from "@/lib/types";

type Rule = Exclude<keyof Rules, "version" | "accepting_errands" | "pause_note" | "changed_by_email" | "created_at">;

const RULES: { rule: Rule; label: string; unit: "%" | "GHS" | "errands" }[] = [
  { rule: "commission_bps", label: "Tsumi's fee", unit: "%" },
  { rule: "max_active_errands", label: "Errands a runner can have at once", unit: "errands" },
  { rule: "min_errand_price_pesewas", label: "Lowest price for an errand", unit: "GHS" },
  { rule: "max_errand_price_pesewas", label: "Highest price for an errand", unit: "GHS" },
  { rule: "min_deposit_pesewas", label: "Smallest top-up", unit: "GHS" },
  { rule: "max_deposit_pesewas", label: "Largest top-up", unit: "GHS" },
  { rule: "min_withdrawal_pesewas", label: "Smallest withdrawal", unit: "GHS" },
];

const SERVICES: { service: keyof PlatformSettings["services"]; name: string; on: string; off: string }[] = [
  {
    service: "payments",
    name: "Paystack",
    on: "Customers can top up their wallets.",
    off: "Customers can't top up. Set PAYSTACK_SECRET_KEY on the API.",
  },
  {
    service: "email",
    name: "Email",
    on: "Emails go out through ScrubiMail.",
    off: "No email is sent, not even for a forgotten password. Set SCRUBIMAIL_API_KEY, SCRUBIMAIL_DOMAIN_ID and EMAIL_FROM_ADDRESS on the API.",
  },
  {
    service: "calls",
    name: "Voice calls",
    on: "Calls also connect on mobile data.",
    off: "Calls may not connect on mobile data. Set CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_API_TOKEN on the API.",
  },
  {
    service: "files",
    name: "Photos and voice notes",
    on: "Customers and runners can send them in the chat.",
    off: "The chat only takes texts and calls. Set R2_ENDPOINT_URL, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY on the API and the worker.",
  },
];

function inWords(value: number, unit: string): string {
  if (unit === "GHS") return formatGhs(value);
  return unit === "%" ? `${asTyped(value)}%` : String(value);
}

/** Stops new errands everywhere: for a holiday, a storm, or when something is broken. */
function PauseCard({ rules }: { rules: Rules }) {
  const client = useQueryClient();
  const { accepting_errands: accepting } = rules;

  async function change(note: string) {
    try {
      const saved = await api<PlatformSettings>("/admin/settings/", {
        method: "POST",
        body: { ...rules, accepting_errands: !accepting, pause_note: note },
      });
      client.setQueryData(["settings"], saved);
      toast.success(accepting ? "Paused. Nobody can post a new errand." : "Customers can post errands again.");
    } finally {
      // Refused because another owner saved something: the next press goes on from what they saved.
      client.invalidateQueries({ queryKey: ["settings"] });
      client.invalidateQueries({ queryKey: ["me"] });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">New errands</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>
          {accepting
            ? "Customers can post errands."
            : `Paused. Customers read: "Tsumi isn't taking new errands right now.${rules.pause_note && ` ${rules.pause_note}`}"`}
        </p>
        {accepting ? (
          <ConfirmDialog
            trigger={<Button variant="outline">Pause new errands</Button>}
            title="Pause new errands?"
            description="Nobody can post a new errand until an owner ends the pause. Errands already posted go on as usual."
            confirmLabel="Pause new errands"
            field={{ label: "What should customers know?", placeholder: "We are back on Monday at 8:00.", maxLength: 200 }}
            onConfirm={change}
          />
        ) : (
          <Button
            onClick={() =>
              change("").catch((err) => toast.error(err instanceof ApiError ? err.message : "Could not end the pause. Try again."))
            }
          >
            End the pause
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function RulesForm({ rules }: { rules: Rules }) {
  const client = useQueryClient();
  const [typed, setTyped] = useState(
    () =>
      Object.fromEntries(
        RULES.map(({ rule, unit }) => [rule, unit === "errands" ? String(rules[rule]) : asTyped(rules[rule])])
      ) as Record<Rule, string>
  );
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const values = Object.fromEntries(
    RULES.map(({ rule, unit }) => [
      rule,
      unit === "errands" ? (/^\d+$/.test(typed[rule].trim()) ? Number(typed[rule]) : null) : parseGhsToPesewas(typed[rule]),
    ])
  ) as Record<Rule, number | null>;
  const changed = RULES.some(({ rule }) => values[rule] !== rules[rule]);
  const complete = RULES.every(({ rule }) => values[rule] !== null);
  const fee = values.commission_bps;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = await api<PlatformSettings>("/admin/settings/", { method: "POST", body: { ...rules, ...values } });
      toast.success("Saved. The apps and the website use it from now on.");
      client.setQueryData(["settings"], saved);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "unknown", "Could not save it. Try again."));
      setBusy(false);
    }
  }

  const issues = Object.fromEntries((error?.details ?? []).map(({ field, issue }) => [field, issue]));
  return (
    <form onSubmit={save} className="grid gap-6">
      <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
        {RULES.map(({ rule, label, unit }) => {
          const wrong =
            values[rule] === null
              ? unit === "errands"
                ? "Enter a whole number, like 3."
                : "Enter a number with up to 2 decimals, like 12.50."
              : issues[rule];
          return (
            <div key={rule} className="grid content-start gap-2">
              <Label htmlFor={rule}>{label}</Label>
              <div className="relative">
                <Input
                  id={rule}
                  inputMode={unit === "errands" ? "numeric" : "decimal"}
                  value={typed[rule]}
                  aria-invalid={Boolean(wrong)}
                  aria-describedby={`${rule}-about`}
                  onChange={(e) => setTyped({ ...typed, [rule]: e.target.value })}
                  className="pr-16 tabular-nums"
                />
                {unit !== "errands" && (
                  <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
                    {unit}
                  </span>
                )}
              </div>
              <div id={`${rule}-about`} className="space-y-1 text-sm empty:hidden">
                {wrong && <p className="text-destructive">{wrong}</p>}
                {values[rule] !== rules[rule] && (
                  <p className="text-muted-foreground">Now {inWords(rules[rule], unit)}</p>
                )}
                {rule === "commission_bps" && fee !== null && fee >= 0 && fee <= 5000 && (
                  <p className="text-muted-foreground">
                    Of a GHS 100.00 errand the runner gets {formatGhs(10_000 - fee)} and Tsumi keeps {formatGhs(fee)}. Errands
                    already posted keep their fee.
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {error && !RULES.some(({ rule }) => issues[rule]) && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
          {error.message}
          {error.status === 409 && (
            <Button type="button" size="sm" variant="outline" onClick={() => client.invalidateQueries({ queryKey: ["settings"] })}>
              Load the latest
            </Button>
          )}
        </div>
      )}
      <Button type="submit" disabled={busy || !changed || !complete} className="justify-self-start">
        {busy ? "Saving..." : "Save changes"}
      </Button>
    </form>
  );
}

export default function PlatformPage() {
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["settings"],
    queryFn: () => api<PlatformSettings>("/admin/settings/"),
  });
  if (isLoading) return <LoadingRows />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;

  return (
    <div className="grid items-start gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Fee and limits</CardTitle>
        </CardHeader>
        <CardContent>
          {/* A new version starts the form over, with the values now in force. */}
          <RulesForm key={data.rules.version} rules={data.rules} />
        </CardContent>
      </Card>

      <div className="grid gap-4">
        <PauseCard rules={data.rules} />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Connected services</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-4 text-sm">
              {SERVICES.map(({ service, name, on, off }) => {
                const connected = data.services[service];
                const Icon = connected ? CheckCircle2 : CircleAlert;
                return (
                  <li key={service} className="flex gap-3">
                    <Icon className={connected ? "h-5 w-5 shrink-0 text-emerald-600" : "h-5 w-5 shrink-0 text-amber-600"} aria-hidden />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {name}: {connected ? "set up" : "not set up"}
                      </p>
                      <p className="break-words text-muted-foreground">{connected ? on : off}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Earlier changes</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {data.history.length === 0 && <p className="text-muted-foreground">Nobody has changed the fee or limits yet.</p>}
            <ol className="space-y-4">
              {data.history.map((saved, i) => {
                const before = data.history[i + 1];
                return (
                  <li key={saved.version}>
                    <p className="break-words text-muted-foreground">
                      {formatDateTime(saved.created_at)}, {saved.changed_by_email ?? "someone who has left"}
                    </p>
                    {before ? (
                      <>
                        {RULES.filter(({ rule }) => saved[rule] !== before[rule]).map(({ rule, label, unit }) => (
                          <p key={rule}>
                            {label}: {inWords(before[rule], unit)} to {inWords(saved[rule], unit)}
                          </p>
                        ))}
                        {saved.accepting_errands !== before.accepting_errands && (
                          <p>{saved.accepting_errands ? "New errands: pause ended" : "New errands: paused"}</p>
                        )}
                      </>
                    ) : (
                      <p>
                        {saved.version === 1 ? "First change here. " : ""}Tsumi&apos;s fee: {inWords(saved.commission_bps, "%")}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
