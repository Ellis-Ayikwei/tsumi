"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { AssignDialog } from "@/components/assign-dialog";
import { DownloadButton, Filters, OnlyUser, PeriodFilter, SearchBox } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { EmptyState } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCan } from "@/lib/access";
import { ERRAND_TYPES, statusSince } from "@/lib/errands";
import { useFilters } from "@/lib/filters";
import { formatDateTime, fullName, humanize, timeAgo } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { AdminErrand } from "@/lib/types";

const STATUSES = ["open", "accepted", "in_progress", "delivered", "disputed", "completed", "cancelled", "refunded"];

export default function ErrandsPage() {
  const router = useRouter();
  const can = useCan();
  const { get, set } = useFilters();
  const attention = get("attention");
  const params = {
    attention,
    status: get("status"),
    type: get("type"),
    q: get("q"),
    user: get("user"),
    from: get("from"),
    to: get("to"),
    page: get("page"),
  };

  return (
    <>
      <PageHeader
        title="Errands"
        description={
          attention
            ? "Stuck, longest first: no runner after an hour, or a day without the runner finishing or the customer confirming."
            : undefined
        }
        actions={
          <>
            <DownloadButton path="/admin/errands/" params={params} name="errands" />
            {/* Choosing the customer takes a look at people's accounts. */}
            {can("errands", "manage") && can("users") && (
              <Button asChild>
                <Link href="/errands/new">
                  <Plus /> Post an errand
                </Link>
              </Button>
            )}
          </>
        }
      />
      <Filters>
        <SearchBox label="Search errands" placeholder="Title, name or phone" value={params.q} onSearch={(q) => set({ q })} />
        <NativeSelect
          aria-label="Status"
          value={attention ? "attention" : params.status}
          onChange={({ target: { value } }) =>
            set(value === "attention" ? { attention: "1", status: "" } : { attention: "", status: value })
          }
        >
          <option value="">Any status</option>
          <option value="attention">Stuck</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {humanize(status)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Type" value={params.type} onChange={(e) => set({ type: e.target.value })}>
          <option value="">Any type</option>
          {Object.entries(ERRAND_TYPES).map(([type, label]) => (
            <option key={type} value={type}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <PeriodFilter any="Posted any time" from={params.from} to={params.to} onChange={set} />
        <OnlyUser id={params.user} onClear={() => set({ user: "" })} />
      </Filters>
      <PagedList<AdminErrand>
        name="errands"
        path="/admin/errands/"
        params={params}
        onPage={(page) => set({ page })}
        empty={
          <EmptyState
            title={attention ? "Nothing is stuck" : "No errands match"}
            hint={attention ? undefined : "Clear the filters to see everything."}
          />
        }
      >
        {(errands) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Errand</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Runner</TableHead>
                <TableHead className="hidden md:table-cell">Customer</TableHead>
                <TableHead className="hidden text-right md:table-cell">Price</TableHead>
                <TableHead className="hidden lg:table-cell">Posted</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {errands.map((errand) => (
                <TableRow key={errand.id} className="cursor-pointer" onClick={() => router.push(`/errands/${errand.id}`)}>
                  <TableCell>
                    <Link href={`/errands/${errand.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                      {errand.title}
                    </Link>
                    <div className="text-xs text-muted-foreground">{errand.dropoff_address || errand.pickup_address}</div>
                    <div className="text-xs tabular-nums md:hidden">{formatGhs(errand.price_pesewas)}</div>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={errand.status} />
                    {statusSince(errand) && (
                      <div className="mt-1 whitespace-nowrap text-xs text-muted-foreground">{timeAgo(statusSince(errand))}</div>
                    )}
                  </TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()} className="cursor-auto">
                    {errand.agent ? (
                      fullName(errand.agent)
                    ) : errand.status === "open" && can("errands", "manage") ? (
                      <AssignDialog errand={errand} trigger={<Button size="sm" variant="outline">Assign</Button>} />
                    ) : (
                      "-"
                    )}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{fullName(errand.customer)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums md:table-cell">{formatGhs(errand.price_pesewas)}</TableCell>
                  <TableCell className="hidden whitespace-nowrap lg:table-cell">{formatDateTime(errand.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </PagedList>
    </>
  );
}
