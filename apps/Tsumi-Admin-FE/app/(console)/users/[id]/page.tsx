"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";
import Link from "next/link";
import { use, useState } from "react";
import { toast } from "sonner";
import { ENTRY_LABELS } from "@tsumi/ui/lib/types";

import { StaffNotes } from "@/components/activity";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MessageDialog } from "@/components/message-dialog";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { ReviewItem } from "@/components/reviews";
import { ErrandRow, Row } from "@/components/row";
import { ErrorState, LoadingRows } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useCan, useMe } from "@/lib/access";
import { api, ApiError } from "@/lib/api";
import { DISPUTE_REASONS } from "@/lib/errands";
import { countOf, formatDateTime, formatRating, fullName, PERSON_TYPES, timeAgo, VEHICLES } from "@/lib/format";
import { formatGhs, parseGhsToPesewas } from "@/lib/money";
import type {
  AdminDispute,
  AdminErrand,
  AdminUser,
  AdminUserDetail,
  LedgerEntry,
  Review,
  TrustBadge,
  VehicleType,
} from "@/lib/types";
import { cn } from "@/lib/utils";

type Details = Pick<AdminUserDetail, "first_name" | "last_name" | "email"> & { phone_number: string; vehicle_type?: VehicleType };

/** Corrects someone's account. Only what was changed is sent, so nothing newer is overwritten. */
function EditDetailsDialog({ user, onDone }: { user: AdminUserDetail; onDone: () => void }) {
  const [edits, setEdits] = useState<Partial<Details>>({});
  const now: Details = { ...user, phone_number: user.phone_number ?? "", vehicle_type: user.agent_profile?.vehicle_type };
  const changes = Object.entries(edits).filter(([name, value]) => value.trim() !== now[name as keyof Details]);
  const field = (name: keyof Details) => ({
    id: `edit-${name}`,
    value: edits[name] ?? now[name] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setEdits({ ...edits, [name]: e.target.value }),
  });

  return (
    <ConfirmDialog
      trigger={<Button variant="outline" size="sm">Edit details</Button>}
      title={`Edit ${fullName(user)}'s details`}
      description="Make sure it is really them who asks. They are told what changed, and a new email address is also announced to the old one."
      confirmLabel="Save changes"
      ready={changes.length > 0}
      onConfirm={async () => {
        await api(`/admin/users/${user.id}/`, {
          method: "PATCH",
          body: Object.fromEntries(changes.map(([name, value]) => [name, value.trim()])),
        });
        toast.success("Saved.");
        setEdits({});
        onDone();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid content-start gap-2">
          <Label htmlFor="edit-first_name">First name</Label>
          <Input required maxLength={150} {...field("first_name")} />
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor="edit-last_name">Last name</Label>
          <Input maxLength={150} {...field("last_name")} />
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor="edit-phone_number">Phone</Label>
          <Input type="tel" placeholder="024 123 4567" {...field("phone_number")} />
        </div>
        {user.agent_profile && (
          <div className="grid content-start gap-2">
            <Label htmlFor="edit-vehicle_type">Gets around by</Label>
            <NativeSelect {...field("vehicle_type")}>
              {Object.entries(VEHICLES).map(([vehicle, label]) => (
                <option key={vehicle} value={vehicle}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        <div className="grid content-start gap-2 sm:col-span-2">
          <Label htmlFor="edit-email">Email, which they sign in with</Label>
          <Input type="email" required {...field("email")} />
        </div>
      </div>
    </ConfirmDialog>
  );
}

function AdjustWalletDialog({ user, onDone }: { user: AdminUserDetail; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pesewas = parseGhsToPesewas(amount);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!pesewas || !memo.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/users/${user.id}/wallet/adjust/`, {
        method: "POST",
        body: { amount_pesewas: pesewas, memo: memo.trim() },
      });
      toast.success(`${pesewas > 0 ? "Credited" : "Debited"} ${formatGhs(Math.abs(pesewas))}.`);
      setOpen(false);
      setAmount("");
      setMemo("");
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Adjustment failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">Adjust balance</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Adjust {fullName(user)}&apos;s wallet</DialogTitle>
            <DialogDescription>
              Current balance {formatGhs(user.balance_pesewas ?? 0)}. The adjustment is permanent and appears in the
              ledger with your name and memo.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="adjust-amount">Amount in GHS (negative to debit)</Label>
            <Input id="adjust-amount" inputMode="decimal" placeholder="25.00 or -10" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
            {amount && pesewas === null && <p className="text-sm text-destructive">Enter a number with up to 2 decimals, like 25.50.</p>}
            {pesewas === 0 && <p className="text-sm text-destructive">Enter a non-zero amount.</p>}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="adjust-memo">Memo</Label>
            <Input id="adjust-memo" placeholder="Goodwill credit for late delivery" value={memo} onChange={(e) => setMemo(e.target.value)} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !pesewas || !memo.trim()}>
              {pesewas && pesewas < 0 ? `Debit ${formatGhs(-pesewas)}` : pesewas ? `Credit ${formatGhs(pesewas)}` : "Adjust"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The latest few of something, with a link to all of it. */
function Latest({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 px-4 pb-4">
        <CardTitle className="text-base">{title}</CardTitle>
        <Link href={href} className="text-sm underline">
          See all
        </Link>
      </CardHeader>
      <div className="border-t">{children}</div>
    </Card>
  );
}

const none = (text: string) => <p className="p-4 text-sm text-muted-foreground">{text}</p>;

export default function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const client = useQueryClient();
  const can = useCan();
  const me = useMe();
  const user = useQuery({ queryKey: ["user", id], queryFn: () => api<AdminUserDetail>(`/admin/users/${id}/`) });
  const badges = useQuery({ queryKey: ["badges"], queryFn: () => api<TrustBadge[]>("/admin/badges/") });

  const refresh = () => client.invalidateQueries();

  if (user.isLoading) return <LoadingRows />;
  if (user.error || !user.data)
    return (
      <>
        <PageHeader title="User" />
        <ErrorState error={user.error} onRetry={() => user.refetch()} />
      </>
    );
  const u = user.data;
  const { state, deletion } = u;
  const deleted = state === "deleted";
  const profile = u.agent_profile;
  const manage = can("users", "manage") && !deleted;
  // Only an owner changes another staff member's account.
  const manageThis = manage && (!u.is_staff || me.is_owner);
  const latest = { user: id, page_size: "5" };

  return (
    <>
      <PageHeader
        title={fullName(u)}
        description={`${PERSON_TYPES[u.user_type]}, joined ${formatDateTime(u.date_joined)}`}
        actions={
          <>
            <StatusBadge status={state} />
            {u.user_type === "customer" && state === "active" && can("errands", "manage") && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/errands/new?customer=${id}`}>Post an errand</Link>
              </Button>
            )}
            {manage && state === "active" && (
              <MessageDialog user={u} trigger={<Button variant="outline" size="sm">Send a message</Button>} />
            )}
            {manageThis && <EditDetailsDialog user={u} onDone={refresh} />}
            {manage && state !== "suspended" && !u.is_staff && (
              <ConfirmDialog
                trigger={<Button variant="outline" size="sm">Send a password link</Button>}
                title={`Send ${fullName(u)} a password link?`}
                description={`${u.email} gets an email with a link for choosing a new password. Their old password works until they use it.`}
                confirmLabel="Send the link"
                onConfirm={async () => {
                  await api(`/admin/users/${id}/password-link/`, { method: "POST" });
                  toast.success(`The link is on its way to ${u.email}.`);
                  refresh();
                }}
              />
            )}
            {manageThis && id !== me.id && state !== "active" && (
              <ConfirmDialog
                trigger={<Button size="sm">{deletion ? "Keep account" : "Reactivate"}</Button>}
                title={deletion ? `Keep ${fullName(u)}'s account?` : `Reactivate ${fullName(u)}?`}
                description={`${deletion ? "It isn't deleted anymore. " : ""}They can log in again immediately.`}
                confirmLabel={deletion ? "Keep account" : "Reactivate"}
                onConfirm={async () => {
                  await api(`/admin/users/${id}/reactivate/`, { method: "POST" });
                  toast.success(deletion ? "Account kept." : "Account reactivated.");
                  refresh();
                }}
              />
            )}
            {manageThis && id !== me.id && state !== "suspended" && (
              <ConfirmDialog
                trigger={<Button variant="destructive" size="sm">Suspend</Button>}
                title={`Suspend ${fullName(u)}?`}
                description={`${
                  deletion ? "The account isn't deleted anymore, but it stays switched off." : "They are signed out on their next request and cannot log in."
                } Their wallet and errands are kept.`}
                confirmLabel="Suspend"
                confirmVariant="destructive"
                onConfirm={async () => {
                  await api(`/admin/users/${id}/suspend/`, { method: "POST" });
                  toast.success("Account suspended.");
                  refresh();
                }}
              />
            )}
            {manage && !u.is_staff && !deletion && (
              <ConfirmDialog
                trigger={<Button variant="outline" size="sm">Delete account</Button>}
                title={`Delete ${fullName(u)}'s account?`}
                description="For someone who can't do it in the app. Make sure it is really them who asks. The account is switched off now, and they get an email with the day it is erased. Until then you can still keep it for them."
                confirmLabel="Delete account"
                confirmVariant="destructive"
                onConfirm={async () => {
                  const { deletion: started } = await api<AdminUser>(`/admin/users/${id}/delete/`, { method: "POST" });
                  toast.success(`It will be deleted on ${formatDateTime(started?.due_at)}.`);
                  refresh();
                }}
              />
            )}
          </>
        }
      />
      {deletion && (
        <div
          className={cn(
            "mb-4 rounded-lg px-4 py-3 text-sm",
            deleted ? "bg-muted" : "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
          )}
        >
          <p className="font-medium">
            {deleted
              ? `This account was deleted on ${formatDateTime(deletion.done_at)}.`
              : `This account ${deletion.held_up_by ? "was due to" : "will"} be deleted on ${formatDateTime(deletion.due_at)}.`}
          </p>
          <p>
            {deleted
              ? "Everything personal is erased. The amounts, dates and references of its payments stay for the books, without a name."
              : deletion.held_up_by
                ? `${deletion.held_up_by} Once that is settled, it is erased within the hour.`
                : deletion.by_staff
                  ? `Staff started this on ${formatDateTime(deletion.created_at)}. Until then only staff can keep it.`
                  : `They asked for it on ${formatDateTime(deletion.created_at)}. Until then they can sign in and keep it.`}
          </p>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
        {!deleted && (
          <Card>
            <CardHeader><CardTitle className="text-base">Contact</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="break-all">{u.email}</div>
              <div>{u.phone_number ? <a href={`tel:${u.phone_number}`} className="underline">{u.phone_number}</a> : "No phone"}</div>
              <div className="text-muted-foreground">{u.last_login ? `Last signed in ${timeAgo(u.last_login)}` : "Never signed in"}</div>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Wallet</CardTitle>
            {can("balances", "manage") && !deleted && id !== me.id && <AdjustWalletDialog user={u} onDone={refresh} />}
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">{formatGhs(u.balance_pesewas ?? 0)}</div>
          </CardContent>
        </Card>
        {(u.user_type === "customer" || u.as_customer.posted > 0) && (
          <Card>
            <CardHeader><CardTitle className="text-base">As a customer</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div>{countOf(u.as_customer.posted, "errand")} posted, {u.as_customer.completed.toLocaleString()} done</div>
              <div>{formatGhs(u.as_customer.spent_pesewas)} spent</div>
            </CardContent>
          </Card>
        )}
        {profile && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">As a runner</CardTitle>
              {!deleted && <StatusBadge status={profile.kyc_status} />}
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div>
                {countOf(u.completed_errands, "errand")} done, {u.active_errands} in hand
              </div>
              <div>
                {u.stats?.ratings_count
                  ? `Rated ${formatRating(u.stats.avg_rating_centi)} in ${countOf(u.stats.ratings_count, "review")}`
                  : "No ratings yet"}
              </div>
              {!deleted && <div>{VEHICLES[profile.vehicle_type]}, {profile.is_available ? "working now" : "not working now"}</div>}
              {can("runners") && !deleted && (
                <Link href={`/agents?show=all&q=${encodeURIComponent(u.email)}`} className="underline">Their ID and verification</Link>
              )}
            </CardContent>
          </Card>
        )}
        {profile && !deleted && (
          <Card>
            <CardHeader><CardTitle className="text-base">Trust badges</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {badges.data?.map((badge) => {
                const has = u.badges.includes(badge.code);
                if (!badge.is_manual || !manage) {
                  return has ? <Badge key={badge.code} variant="success">{badge.name}</Badge> : null;
                }
                return (
                  <Button
                    key={badge.code}
                    size="sm"
                    variant={has ? "default" : "outline"}
                    title={badge.description}
                    onClick={async () => {
                      try {
                        await api(`/admin/users/${id}/badges/${badge.code}/`, { method: has ? "DELETE" : "POST" });
                        toast.success(has ? `Removed ${badge.name}.` : `Awarded ${badge.name}.`);
                        refresh();
                      } catch (err) {
                        toast.error(err instanceof ApiError ? err.message : "Could not update badge.");
                      }
                    }}
                  >
                    {has ? <Check /> : <Plus />}
                    {badge.name}
                  </Button>
                );
              })}
            </CardContent>
          </Card>
        )}
      </div>

      {/* What other staff wrote comes first on a phone, and beside the rest on a wide screen. */}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-3">
        <div className="lg:order-last">
          <StaffNotes about="user" id={id} closed={deleted} />
        </div>
        <div className="grid min-w-0 gap-4 lg:col-span-2">
          {can("errands") && !u.is_staff && (
            <Latest title="Errands" href={`/errands?user=${id}`}>
              <PagedList<AdminErrand> name="errands" path="/admin/errands/" params={latest} empty={none("No errands yet.")}>
                {(errands) => (
                  <ul className="divide-y">
                    {errands.map((errand) => (
                      <ErrandRow key={errand.id} errand={errand} />
                    ))}
                  </ul>
                )}
              </PagedList>
            </Latest>
          )}
          {can("money") && (
            <Latest title="Wallet activity" href={`/ledger?user=${id}`}>
              <PagedList<LedgerEntry> name="ledger" path="/admin/ledger/" params={latest} empty={none("Nothing yet.")}>
                {(lines) => (
                  <ul className="divide-y text-sm">
                    {lines.map((line) => (
                      <li key={line.id} className="flex items-baseline gap-4 px-4 py-3">
                        <span className="min-w-0 flex-1">
                          {line.errand && can("errands") ? (
                            <Link href={`/errands/${line.errand}`} className="font-medium underline">
                              {ENTRY_LABELS[line.entry_type]}
                            </Link>
                          ) : (
                            <span className="font-medium">{ENTRY_LABELS[line.entry_type]}</span>
                          )}
                          <span className="block break-words text-muted-foreground">
                            {formatDateTime(line.created_at)}
                            {line.entry_type === "adjustment" && `, ${line.memo}`}
                          </span>
                        </span>
                        <span className="shrink-0 text-right tabular-nums">
                          <span className="block">{formatGhs(line.amount_pesewas)}</span>
                          <span className="block text-muted-foreground">{formatGhs(line.balance_after_pesewas)} after</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </PagedList>
              <div className="flex gap-4 border-t px-4 py-3 text-sm">
                <Link href={`/topups?show=all&user=${id}`} className="underline">Top-ups</Link>
                <Link href={`/withdrawals?status=all&user=${id}`} className="underline">Withdrawals</Link>
              </div>
            </Latest>
          )}
          {can("disputes") && !u.is_staff && (
            <Latest title="Disputes" href={`/disputes?status=all&user=${id}`}>
              <PagedList<AdminDispute> name="disputes" path="/admin/disputes/" params={latest} empty={none("No disputes.")}>
                {(disputes) => (
                  <ul className="divide-y">
                    {disputes.map((dispute) => (
                      <Row
                        key={dispute.id}
                        href={`/errands/${dispute.errand.id}`}
                        title={DISPUTE_REASONS[dispute.reason]}
                        about={`${dispute.errand.title}, ${timeAgo(dispute.created_at)}`}
                        pesewas={dispute.errand.price_pesewas}
                        status={dispute.resolution || "disputed"}
                      />
                    ))}
                  </ul>
                )}
              </PagedList>
            </Latest>
          )}
          {!u.is_staff && (
            <Latest title={profile ? "Reviews they got" : "Reviews they wrote"} href={`/reviews?user=${id}`}>
              <PagedList<Review> name="reviews" path="/admin/reviews/" params={latest} empty={none("No reviews yet.")}>
                {(reviews) => (
                  <ul className="divide-y">
                    {reviews.map((review) => (
                      <li key={review.id} className="p-4">
                        <ReviewItem review={review} />
                      </li>
                    ))}
                  </ul>
                )}
              </PagedList>
            </Latest>
          )}
        </div>
      </div>
    </>
  );
}
