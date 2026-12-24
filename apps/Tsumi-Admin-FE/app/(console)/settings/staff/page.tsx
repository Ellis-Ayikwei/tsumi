"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, UserPlus } from "lucide-react";
import Link from "next/link";

import { ErrorState, LoadingRows } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { useMe } from "@/lib/access";
import { api } from "@/lib/api";
import { fullName } from "@/lib/format";
import { roleName } from "@/lib/roles";
import type { Staff } from "@/lib/types";

export default function StaffPage() {
  const me = useMe();
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["staff"],
    queryFn: () => api<Staff[]>("/admin/staff/"),
  });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Everyone who can sign in here, and what they can do.</p>
        <Button asChild>
          <Link href="/settings/staff/new">
            <UserPlus /> Add someone
          </Link>
        </Button>
      </div>
      {isLoading && <LoadingRows />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {data && (
        <ul className="divide-y rounded-xl border bg-card">
          {data.map((person) => (
            <li key={person.id}>
              <Link href={`/settings/staff/${person.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-accent">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {fullName(person)}
                    {person.id === me.id && <span className="font-normal text-muted-foreground"> (you)</span>}
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">{person.email}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1 text-sm sm:flex-row sm:items-center sm:gap-4">
                  {roleName(person)}
                  {!person.is_active ? (
                    <StatusBadge status="suspended" />
                  ) : (
                    !person.has_joined && <StatusBadge status="invited" />
                  )}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
