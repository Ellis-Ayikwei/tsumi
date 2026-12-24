"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, FileText, Phone, X } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { DownloadButton, Filters, SearchBox } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { PersonLink } from "@/components/person-link";
import { EmptyState } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCan } from "@/lib/access";
import { api, apiBlob, ApiError } from "@/lib/api";
import { useFilters } from "@/lib/filters";
import { countOf, formatDateTime, formatRating, fullName, humanize, timeAgo, VEHICLES } from "@/lib/format";
import type { AdminUser } from "@/lib/types";
import { cn } from "@/lib/utils";

function KycDocument({ userId, which, label }: { userId: string; which: "id_document" | "selfie"; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [type, setType] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    apiBlob(`/admin/users/${userId}/kyc/${which}/`)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setType(blob.type);
        setUrl(objectUrl);
      })
      .catch(() => setFailed(true));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [userId, which]);

  return (
    <figure className="space-y-1">
      <figcaption className="text-xs text-muted-foreground">{label}</figcaption>
      {failed && <p className="text-sm text-destructive">Could not load file.</p>}
      {!failed && !url && <div className="h-48 animate-pulse rounded-md bg-muted" />}
      {url && type.startsWith("image/") && (
        <a href={url} target="_blank" rel="noreferrer" title="Open it full size">
          {/* eslint-disable-next-line @next/next/no-img-element -- blob URL, next/image cannot optimize it */}
          <img src={url} alt={label} className="max-h-72 w-full rounded-md border object-contain" />
        </a>
      )}
      {url && !type.startsWith("image/") && (
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm underline">
          <FileText className="h-4 w-4" /> Open {label.toLowerCase()} (PDF)
        </a>
      )}
    </figure>
  );
}

/** Who they say they are, and the decision about it. */
function Identity({ runner }: { runner: AdminUser }) {
  const client = useQueryClient();
  const can = useCan();
  const name = fullName(runner);
  const decide = async (body: { decision: "approve" | "reject" | "revoke"; reason?: string }, done: string) => {
    await api(`/admin/users/${runner.id}/kyc/`, { method: "POST", body });
    // The buttons stay busy until this runner has left the list, so nobody is decided twice.
    await client.invalidateQueries();
    toast.success(done);
  };
  const approve = useMutation({
    mutationFn: () => decide({ decision: "approve" }, `${name} is verified and can take errands.`),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Approval failed."),
  });
  const profile = runner.agent_profile;
  if (!profile) return null;

  return (
    <div className="space-y-4">
      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0">
          <dt className="text-muted-foreground">Phone and email</dt>
          <dd className="break-words">{runner.phone_number ?? "No phone"}</dd>
          <dd className="break-words">{runner.email}</dd>
        </div>
        {profile.id_type && (
          <div className="min-w-0">
            <dt className="text-muted-foreground">{humanize(profile.id_type)}</dt>
            <dd className="break-words font-mono">{profile.id_number}</dd>
          </div>
        )}
        <div>
          <dt className="text-muted-foreground">Gets around by</dt>
          <dd>{VEHICLES[profile.vehicle_type]}</dd>
        </div>
        {profile.kyc_submitted_at && (
          <div>
            <dt className="text-muted-foreground">Sent in</dt>
            <dd title={formatDateTime(profile.kyc_submitted_at)}>{timeAgo(profile.kyc_submitted_at)}</dd>
          </div>
        )}
      </dl>
      <div className="grid gap-4 empty:hidden md:grid-cols-2">
        {profile.has_id_document && <KycDocument userId={runner.id} which="id_document" label="ID document" />}
        {profile.has_selfie && <KycDocument userId={runner.id} which="selfie" label="Selfie" />}
      </div>
      {profile.kyc_status === "rejected" && (
        <p className="text-sm text-muted-foreground">Reason given: {profile.kyc_rejection_reason}</p>
      )}
      {can("runners", "manage") && profile.kyc_status === "pending" && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => approve.mutate()} disabled={approve.isPending}>
            <Check /> Approve
          </Button>
          <ConfirmDialog
            trigger={
              <Button variant="outline">
                <X /> Reject
              </Button>
            }
            title={`Reject ${name}?`}
            description="The runner sees your reason and can resubmit."
            confirmLabel="Reject"
            confirmVariant="destructive"
            field={{ label: "What should they fix?", placeholder: "ID photo is blurry; retake in good light", required: true, multiline: true }}
            onConfirm={(reason) => decide({ decision: "reject", reason }, "Rejected. The runner has been notified.")}
          />
        </div>
      )}
      {can("runners", "manage") && profile.kyc_status === "approved" && (
        <ConfirmDialog
          trigger={<Button variant="outline">Take verification back</Button>}
          title={`Take ${name}'s verification back?`}
          description={`They can't take new errands until they send in their ID again and you approve it.${
            runner.active_errands
              ? ` They keep the ${countOf(runner.active_errands, "errand")} they have now. Give those to someone else from the errand's page if they shouldn't finish them.`
              : ""
          }`}
          confirmLabel="Take it back"
          confirmVariant="destructive"
          field={{ label: "Why? (they see this)", placeholder: "Your ID has expired. Send in the new one.", required: true, multiline: true }}
          onConfirm={(reason) => decide({ decision: "revoke", reason }, `${name} is no longer verified.`)}
        />
      )}
    </div>
  );
}

/** How runners do, one per row. A row opens to show their ID. */
function RunnerTable({ runners }: { runners: AdminUser[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Runner</TableHead>
          <TableHead className="hidden sm:table-cell">Verification</TableHead>
          <TableHead>Now</TableHead>
          <TableHead className="hidden text-right md:table-cell">In hand</TableHead>
          <TableHead className="hidden text-right md:table-cell">Done</TableHead>
          <TableHead className="hidden text-right md:table-cell">Rating</TableHead>
          <TableHead>
            <span className="sr-only">ID</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {runners.map((runner) => {
          const profile = runner.agent_profile;
          const open = openId === runner.id;
          const toggle = () => setOpenId(open ? null : runner.id);
          return (
            <Fragment key={runner.id}>
              <TableRow className={cn("cursor-pointer", open && "border-0")} onClick={toggle}>
                <TableCell>
                  <PersonLink user={runner} className="font-medium" />
                  <div className="text-xs text-muted-foreground">{runner.phone_number ?? runner.email}</div>
                  <div className="text-xs text-muted-foreground md:hidden">
                    {runner.completed_errands.toLocaleString()} done
                    {runner.avg_rating_centi ? `, rated ${formatRating(runner.avg_rating_centi)}` : ""}
                  </div>
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <StatusBadge status={profile?.kyc_status ?? "not_submitted"} />
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {runner.state === "active" ? (
                    <span className="flex items-center gap-1.5">
                      <span aria-hidden className={cn("h-2 w-2 rounded-full", profile?.is_available ? "bg-emerald-500" : "bg-muted-foreground/40")} />
                      {profile?.is_available ? "Working" : "Off"}
                    </span>
                  ) : (
                    <StatusBadge status={runner.state} />
                  )}
                </TableCell>
                <TableCell className="hidden text-right tabular-nums md:table-cell">{runner.active_errands}</TableCell>
                <TableCell className="hidden text-right tabular-nums md:table-cell">{runner.completed_errands.toLocaleString()}</TableCell>
                <TableCell className="hidden text-right tabular-nums md:table-cell">{formatRating(runner.avg_rating_centi)}</TableCell>
                <TableCell className="w-12 text-right">
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-expanded={open}
                    aria-label={`${fullName(runner)}'s ID`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle();
                    }}
                  >
                    <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
                  </Button>
                </TableCell>
              </TableRow>
              {open && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={7} className="px-2 pb-6">
                    <Identity runner={runner} />
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

const VIEWS: Record<string, { label: string; params: Record<string, string>; empty: string }> = {
  pending: { label: "To verify", params: { kyc_status: "pending" }, empty: "Nobody is waiting to be verified" },
  working: { label: "Working now", params: { working: "1" }, empty: "Nobody is working right now" },
  approved: { label: "Verified", params: { kyc_status: "approved" }, empty: "No runner is verified yet" },
  rejected: { label: "Rejected", params: { kyc_status: "rejected" }, empty: "Nobody was rejected" },
  not_submitted: { label: "No ID sent yet", params: { kyc_status: "not_submitted" }, empty: "Everyone has sent in their ID" },
  all: { label: "Everyone", params: {}, empty: "No runners match" },
};

export default function RunnersPage() {
  const { get, set } = useFilters();
  const show = get("show") in VIEWS ? get("show") : "pending";
  const view = VIEWS[show];
  const q = get("q");
  const sort = show === "pending" ? "" : get("sort");
  const params = { ...view.params, q, sort, page: get("page") };

  return (
    <>
      <PageHeader
        title="Runners"
        description={show === "pending" ? "Oldest first. Approving lets the runner accept errands immediately." : undefined}
        actions={<DownloadButton path="/admin/runners/" params={params} name="runners" />}
      />
      <Filters>
        <SearchBox
          label="Search runners"
          placeholder="Name, email or phone"
          value={q}
          // A search is for one runner, whatever became of their ID.
          onSearch={(text) => set(text && show === "pending" ? { q: text, show: "all" } : { q: text })}
        />
        <NativeSelect aria-label="Show" value={show} onChange={(e) => set({ show: e.target.value })}>
          {Object.entries(VIEWS).map(([name, { label }]) => (
            <option key={name} value={name}>
              {label}
            </option>
          ))}
        </NativeSelect>
        {show !== "pending" && (
          <NativeSelect aria-label="Order" value={sort} onChange={(e) => set({ sort: e.target.value })}>
            <option value="">Newest first</option>
            <option value="done">Most errands done</option>
            <option value="best">Best rated</option>
            <option value="worst">Worst rated</option>
          </NativeSelect>
        )}
      </Filters>
      <PagedList<AdminUser>
        name="agents"
        path="/admin/runners/"
        params={params}
        onPage={(page) => set({ page })}
        empty={
          <EmptyState
            title={q ? `No runner matches "${q}"` : view.empty}
            hint={show === "pending" ? "New submissions appear here automatically." : undefined}
          />
        }
      >
        {(runners) =>
          show === "pending" ? (
            <div className="space-y-4">
              {runners.map((runner) => (
                <Card key={runner.id}>
                  <CardHeader className="flex flex-row items-start gap-4 space-y-0">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <CardTitle className="text-base">
                        <PersonLink user={runner} />
                      </CardTitle>
                      <StatusBadge status="pending" />
                    </div>
                    {runner.phone_number && (
                      <Button asChild variant="outline" className="h-11 w-11 shrink-0 p-0">
                        <a href={`tel:${runner.phone_number}`} aria-label={`Call ${fullName(runner)}`}>
                          <Phone />
                        </a>
                      </Button>
                    )}
                  </CardHeader>
                  <CardContent>
                    <Identity runner={runner} />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <RunnerTable runners={runners} />
          )
        }
      </PagedList>
    </>
  );
}
