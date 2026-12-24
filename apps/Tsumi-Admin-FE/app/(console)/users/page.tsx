"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { DownloadButton, Filters, PeriodFilter, SearchBox } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { EmptyState } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useFilters } from "@/lib/filters";
import { formatDateTime, formatRating, fullName, PERSON_TYPES } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { AdminUser } from "@/lib/types";

/** Where an account stands, and for one that is being deleted or was, on which day. */
function Standing({ user }: { user: AdminUser }) {
  return (
    <>
      <StatusBadge status={user.state} />
      {user.deletion && (
        <div className="mt-1 text-xs text-muted-foreground">{formatDateTime(user.deletion.done_at ?? user.deletion.due_at)}</div>
      )}
    </>
  );
}

export default function UsersPage() {
  const router = useRouter();
  const { get, set } = useFilters();
  const params = {
    q: get("q"),
    user_type: get("user_type"),
    state: get("state"),
    from: get("from"),
    to: get("to"),
    page: get("page"),
  };

  return (
    <>
      <PageHeader title="Users" actions={<DownloadButton path="/admin/users/" params={params} name="users" />} />
      <Filters>
        <SearchBox label="Search users" placeholder="Name, email or phone" value={params.q} onSearch={(q) => set({ q })} />
        <NativeSelect aria-label="Type" value={params.user_type} onChange={(e) => set({ user_type: e.target.value })}>
          <option value="">Everyone</option>
          <option value="customer">Customers</option>
          <option value="agent">Runners</option>
          <option value="admin">Staff</option>
        </NativeSelect>
        <NativeSelect aria-label="State" value={params.state} onChange={(e) => set({ state: e.target.value })}>
          <option value="">Any state</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="leaving">Being deleted</option>
          <option value="deleted">Deleted</option>
        </NativeSelect>
        <PeriodFilter any="Joined any time" from={params.from} to={params.to} onChange={set} />
      </Filters>
      <PagedList<AdminUser>
        name="users"
        path="/admin/users/"
        params={params}
        onPage={(page) => set({ page })}
        empty={<EmptyState title="Nobody matches" hint="Clear the filters to see everyone." />}
      >
        {(users) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="hidden sm:table-cell">State</TableHead>
                <TableHead className="text-right">Wallet</TableHead>
                <TableHead className="hidden text-right md:table-cell">Errands run</TableHead>
                <TableHead className="hidden text-right md:table-cell">Rating</TableHead>
                <TableHead className="hidden lg:table-cell">Joined</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id} className="cursor-pointer" onClick={() => router.push(`/users/${u.id}`)}>
                  <TableCell>
                    <Link href={`/users/${u.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                      {fullName(u)}
                    </Link>
                    {u.state !== "deleted" && (
                      <div className="max-w-36 truncate text-xs text-muted-foreground sm:max-w-none">{u.email}</div>
                    )}
                    {u.state !== "active" && <div className="mt-1 sm:hidden"><Standing user={u} /></div>}
                  </TableCell>
                  <TableCell>
                    {PERSON_TYPES[u.user_type]}
                    {u.agent_profile && <div className="mt-1"><StatusBadge status={u.agent_profile.kyc_status} /></div>}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell"><Standing user={u} /></TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{formatGhs(u.balance_pesewas ?? 0)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums md:table-cell">
                    {u.user_type === "agent" ? u.completed_errands.toLocaleString() : "-"}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums md:table-cell">{formatRating(u.avg_rating_centi)}</TableCell>
                  <TableCell className="hidden whitespace-nowrap lg:table-cell">{formatDateTime(u.date_joined)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </PagedList>
    </>
  );
}
