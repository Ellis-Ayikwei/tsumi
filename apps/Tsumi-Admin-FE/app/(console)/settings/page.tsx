"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMe } from "@/lib/access";
import { api, ApiError } from "@/lib/api";
import { fullName } from "@/lib/format";
import { AREAS, LEVELS } from "@/lib/roles";

function ChangePassword() {
  const [form, setForm] = useState({ current_password: "", new_password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/change-password/", { method: "POST", body: form });
      setForm({ current_password: "", new_password: "" });
      toast.success("Password changed.");
    } catch (err) {
      setError(err instanceof ApiError ? (err.details[0]?.issue ?? err.message) : "Could not change it. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Change your password</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="current-password">Current password</Label>
            <Input
              id="current-password"
              type="password"
              required
              autoComplete="current-password"
              value={form.current_password}
              onChange={(e) => setForm({ ...form, current_password: e.target.value })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="new-password">New password (at least 8 characters)</Label>
            <Input
              id="new-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={form.new_password}
              onChange={(e) => setForm({ ...form, new_password: e.target.value })}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy} className="justify-self-start">
            {busy ? "Saving..." : "Change password"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export default function AccountPage() {
  const me = useMe();
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{fullName(me)}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="break-all">{me.email}</p>
          {me.is_owner ? (
            <p className="text-muted-foreground">You are an owner: you can do everything, and manage staff and the platform.</p>
          ) : (
            <>
              <dl className="space-y-2">
                {AREAS.map(({ area, label }) => {
                  const level = me.access[area];
                  return (
                    <div key={area} className="flex justify-between gap-4">
                      <dt className={level ? undefined : "text-muted-foreground"}>{label}</dt>
                      <dd className={level ? "font-medium" : "text-muted-foreground"}>{level ? LEVELS[level] : "No access"}</dd>
                    </div>
                  );
                })}
              </dl>
              <p className="text-muted-foreground">An owner can change what you can do.</p>
            </>
          )}
        </CardContent>
      </Card>
      <ChangePassword />
    </div>
  );
}
