"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { use, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useMe } from "@/lib/access";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, fullName } from "@/lib/format";
import type { Role } from "@/lib/roles";
import type { SignInLink, Staff } from "@/lib/types";

import { AccessPicker } from "../access-picker";
import { SignInLinkBox } from "../sign-in-link";

export default function StaffMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const client = useQueryClient();
  const me = useMe();
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["staff"],
    queryFn: () => api<Staff[]>("/admin/staff/"),
  });
  // Null until something is changed, so what the API says is shown until then.
  const [role, setRole] = useState<Role | null>(null);
  const [link, setLink] = useState<SignInLink | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (isLoading) return <LoadingRows />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  const person = data.find((p) => p.id === id);
  if (!person) return <EmptyState title="Nobody on the staff list has this address" />;
  const refresh = () => client.invalidateQueries({ queryKey: ["staff"] });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setSaveError(null);
    try {
      await api(`/admin/staff/${id}/`, { method: "PUT", body: role });
      await refresh();
      setRole(null);
      toast.success("Saved. It counts from their next click.");
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : "Could not save it. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid max-w-2xl gap-4">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div className="min-w-0 space-y-1.5">
            <CardTitle className="text-base">{fullName(person)}</CardTitle>
            <p className="break-all text-sm">{person.email}</p>
            <p className="text-sm text-muted-foreground">
              Added {formatDateTime(person.date_joined)}
              {!person.has_joined && ", hasn't chosen a password yet"}
            </p>
            <Link href={`/settings/activity?staff=${id}`} className="inline-block text-sm underline">
              See what they did
            </Link>
          </div>
          <StatusBadge status={!person.is_active ? "suspended" : person.has_joined ? "active" : "invited"} />
        </CardHeader>
        <CardContent className="space-y-4">
          {person.is_active && link && <SignInLinkBox name={person.first_name || person.email} link={link} />}
          {person.id === me.id ? (
            <p className="text-sm text-muted-foreground">
              This is you. Another owner has to change what you can do or suspend you. Your password is under{" "}
              <Link href="/settings" className="underline">
                Your account
              </Link>
              .
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {person.is_active && !link && (
                <Button
                  variant="outline"
                  onClick={async () => {
                    try {
                      setLink(await api<SignInLink>(`/admin/staff/${id}/link/`, { method: "POST" }));
                    } catch (err) {
                      toast.error(err instanceof ApiError ? err.message : "Could not make a link. Try again.");
                    }
                  }}
                >
                  {person.has_joined ? "Get a link for a new password" : "Get a new sign-in link"}
                </Button>
              )}
              <ConfirmDialog
                trigger={<Button variant="outline">{person.is_active ? "Suspend" : "Reactivate"}</Button>}
                title={`${person.is_active ? "Suspend" : "Reactivate"} ${fullName(person)}?`}
                description={
                  person.is_active
                    ? "They are signed out on their next request and can't sign in until an owner reactivates them."
                    : "They can sign in again with the access they had."
                }
                confirmLabel={person.is_active ? "Suspend" : "Reactivate"}
                confirmVariant={person.is_active ? "destructive" : "default"}
                onConfirm={async () => {
                  await api(`/admin/users/${id}/${person.is_active ? "suspend" : "reactivate"}/`, { method: "POST" });
                  setLink(null);
                  await refresh();
                  toast.success(person.is_active ? "Suspended." : "Reactivated.");
                }}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {person.id !== me.id && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What {person.first_name || "they"} can do</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={save} className="grid gap-6">
              <AccessPicker value={role ?? { is_owner: person.is_owner, access: person.is_owner ? {} : person.access }} onChange={setRole} />
              {saveError && (
                <p role="alert" className="text-sm text-destructive">
                  {saveError}
                </p>
              )}
              {role && (
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy}>
                    {busy ? "Saving..." : "Save changes"}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setRole(null)}>
                    Undo
                  </Button>
                </div>
              )}
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
