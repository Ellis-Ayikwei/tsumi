"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/lib/api";
import { fullName } from "@/lib/format";
import { ROLES, type Role } from "@/lib/roles";
import type { SignInLink, Staff } from "@/lib/types";

import { AccessPicker } from "../access-picker";
import { SignInLinkBox } from "../sign-in-link";

export default function NewStaffPage() {
  const client = useQueryClient();
  const [person, setPerson] = useState({ first_name: "", last_name: "", email: "" });
  const [role, setRole] = useState<Role>(ROLES.Support);
  const [added, setAdded] = useState<{ staff: Staff; link: SignInLink } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const issue = (field: string) => error?.details.find((d) => d.field === field)?.issue;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setAdded(await api("/admin/staff/", { method: "POST", body: { ...person, ...role } }));
      client.invalidateQueries({ queryKey: ["staff"] });
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "unknown", "Could not add them. Try again."));
    } finally {
      setBusy(false);
    }
  }

  if (added) {
    return (
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="text-base">{fullName(added.staff)} is on the staff list</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <SignInLinkBox name={added.staff.first_name} link={added.link} />
          <Button asChild variant="outline">
            <Link href="/settings/staff">Back to staff</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="text-base">Add someone to the staff</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="first-name">First name</Label>
              <Input
                id="first-name"
                required
                maxLength={150}
                value={person.first_name}
                onChange={(e) => setPerson({ ...person, first_name: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="last-name">Last name</Label>
              <Input
                id="last-name"
                required
                maxLength={150}
                value={person.last_name}
                onChange={(e) => setPerson({ ...person, last_name: e.target.value })}
              />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="staff-email">Email</Label>
              <Input
                id="staff-email"
                type="email"
                required
                value={person.email}
                onChange={(e) => setPerson({ ...person, email: e.target.value })}
              />
              {issue("email") && (
                <p role="alert" className="text-sm text-destructive">
                  {issue("email")}
                </p>
              )}
            </div>
          </div>
          <AccessPicker value={role} onChange={setRole} />
          {error && !issue("email") && (
            <p role="alert" className="text-sm text-destructive">
              {error.message}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Adding..." : `Add ${person.first_name.trim() || "them"}`}
            </Button>
            <Button asChild variant="outline">
              <Link href="/settings/staff">Cancel</Link>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
