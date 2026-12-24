"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { ApiError, type ApiClient } from "../lib/api";
import { formatDay } from "../lib/format";
import { formatGhs } from "../lib/money";
import type { AccountDeletionInfo } from "../lib/types";
import { AuthLayout } from "./auth-layout";
import { Button } from "./button";
import { ChevronRight } from "./icons";
import { Input } from "./input";
import { Label } from "./label";
import { AppHeader, MobileShell } from "./mobile-shell";
import { MOMO_NETWORKS, MomoFields, type MomoAccount } from "./momo-fields";
import { SessionGate, useSession } from "./session-gate";
import { SiteLink } from "./site-link";
import { ErrorState, LoadingList } from "./states";
import { StatusBadge } from "./status-badge";
import { StopMarker } from "./stop-marker";

const WORDS = {
  customer: {
    erased: "We erase your name, contact details, addresses, chats and photos for good.",
    running: "Cancel an errand, or confirm it once it's done. Then come back here.",
  },
  agent: {
    erased: "We erase your name, contact details, ID photos and chats for good.",
    running: "Finish an errand, or release it if you haven't started. Then come back here.",
  },
};

interface Props {
  client: ApiClient;
  userType: keyof typeof WORDS;
  errandHref: string;
}

/**
 * /delete-account in both apps, and the address that Google Play sends people to. It has its own
 * session gate, because the last step is shown when nobody is signed in anymore.
 */
export function DeleteAccountScreen({ wrongTypeMessage, ...props }: Props & { wrongTypeMessage: string }) {
  const [done, setDone] = useState<{ on: string; money: string | null } | null>(null);
  if (done) {
    return (
      <AuthLayout
        time={props.userType === "agent" ? "night" : "day"}
        heading="Your account is switched off"
        tagline={`We'll delete it on ${done.on}. To keep it, sign in before then and choose Keep my account.`}
      >
        <div className="grid gap-6 pb-8">
          {done.money && <p>{done.money}</p>}
          <Button asChild size="xl">
            <Link href="/login">Done</Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }
  return (
    <SessionGate client={props.client} requiredType={props.userType} wrongTypeMessage={wrongTypeMessage}>
      <MobileShell>
        <AppHeader back title="Delete account" />
        <div className="px-4 pb-10">
          <DeleteAccountForm {...props} onDone={(on, money) => setDone({ on, money })} />
        </div>
      </MobileShell>
    </SessionGate>
  );
}

function DeleteAccountForm({
  client,
  userType,
  errandHref,
  onDone,
}: Props & { onDone: (on: string, money: string | null) => void }) {
  const user = useSession();
  const queryClient = useQueryClient();
  const info = useQuery({
    queryKey: ["delete-account"],
    queryFn: () => client.api<AccountDeletionInfo>("/auth/delete-account/"),
    staleTime: 0, // Someone who comes back from cancelling an errand sees that it's gone.
  });
  const [momo, setMomo] = useState<MomoAccount>({ network: "mtn", momo_number: user.phone_number ?? "" });
  const [leaveMoney, setLeaveMoney] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (info.isLoading) return <LoadingList />;
  if (!info.data) return <ErrorState error={info.error} onRetry={() => info.refetch()} />;
  const { recovery_days, balance_pesewas, pending_withdrawals_pesewas, running_errands } = info.data;
  const balance = formatGhs(balance_pesewas);

  if (running_errands.length) {
    return (
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold">Errands still running</h2>
          <p className="mt-1 text-sm text-muted-foreground">{WORDS[userType].running}</p>
        </div>
        <div className="divide-y rounded-3xl border bg-card shadow-sm">
          {running_errands.map((errand) => (
            <Link key={errand.id} href={`${errandHref}/${errand.id}`} className="flex items-center gap-3 px-5 py-4">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate">{errand.title}</p>
                <StatusBadge status={errand.status} />
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          ))}
        </div>
      </section>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const money = !balance_pesewas ? {} : leaveMoney ? { leave_money: true } : momo;
      const { deletes_at } = await client.api<{ deletes_at: string }>("/auth/delete-account/", {
        method: "POST",
        body: { password, ...money },
      });
      client.tokens.clear();
      queryClient.clear();
      const network = MOMO_NETWORKS.find(({ value }) => value === momo.network)?.label;
      onDone(
        formatDay(deletes_at),
        balance_pesewas && !leaveMoney ? `${balance} is on its way to your ${network} number.` : null
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? (err.details[0]?.issue ?? err.message)
          : "Your account couldn't be deleted. Try again."
      );
      // An errand or money may have come in meanwhile, or the account is off already.
      void queryClient.invalidateQueries();
    } finally {
      setBusy(false);
    }
  }

  const steps = [
    { when: "Today", what: "We switch your account off and sign you out on all your devices." },
    {
      when: `Until ${formatDay(info.data.deletes_at)}`,
      what: `You have ${recovery_days} days to change your mind. Sign in and choose Keep my account.`,
    },
    {
      when: "After that",
      what: (
        <>
          {WORDS[userType].erased} The law asks us to keep the amount, date and reference of each payment. They stay
          without your name. Read our <SiteLink page="privacy">Privacy policy</SiteLink>.
        </>
      ),
    },
  ];

  return (
    <form onSubmit={submit} className="space-y-7">
      <ol>
        {steps.map(({ when, what }, i) => (
          <li key={when} className="flex gap-4">
            <StopMarker
              kind={i === steps.length - 1 ? "dropoff" : "pickup"}
              center={12}
              first={i === 0}
              last={i === steps.length - 1}
            />
            <div className={i === steps.length - 1 ? undefined : "pb-5"}>
              <p className="font-semibold">{when}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">{what}</p>
            </div>
          </li>
        ))}
      </ol>

      {balance_pesewas > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Where should your {balance} go?</h2>
          {leaveMoney ? (
            <p className="text-sm">Tsumi keeps the {balance}. You can&apos;t get it back after your account is deleted.</p>
          ) : (
            <MomoFields value={momo} onChange={setMomo} />
          )}
          <button type="button" className="text-sm font-medium underline" onClick={() => setLeaveMoney(!leaveMoney)}>
            {leaveMoney ? "Send it to my MoMo instead" : "I can't receive money on MoMo"}
          </button>
        </section>
      )}
      {pending_withdrawals_pesewas > 0 && (
        <p className="text-sm text-muted-foreground">
          {formatGhs(pending_withdrawals_pesewas)} is already on its way to your MoMo.
        </p>
      )}

      <div className="grid gap-1.5">
        <Label htmlFor="password">Your password</Label>
        <Input
          id="password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <div className="grid gap-3">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="xl" variant="destructive" disabled={busy}>
          {busy ? "Please wait..." : "Delete account"}
        </Button>
        <Button asChild size="xl" variant="ghost">
          <Link href="/">Keep my account</Link>
        </Button>
      </div>
    </form>
  );
}
