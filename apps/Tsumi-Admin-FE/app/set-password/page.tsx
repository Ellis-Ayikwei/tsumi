"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { AuthShell } from "@tsumi/ui/components/auth-shell";
import { Logo } from "@tsumi/ui/components/logo";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, choosePassword } from "@/lib/api";
import type { SignInLink } from "@/lib/types";

/** Opened from the link an owner sends: /admin/set-password#uid=...&token=... */
export default function SetPasswordPage() {
  // Undefined until the browser has read the link, null when it doesn't work.
  const [link, setLink] = useState<SignInLink | null | undefined>();
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const uid = params.get("uid");
    const token = params.get("token");
    setLink(uid && token ? { uid, token } : null);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!link) return;
    setBusy(true);
    setError(null);
    try {
      await choosePassword(link, password);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.details.some((d) => d.field === "token")) setLink(null);
      else setError(err instanceof ApiError ? (err.details[0]?.issue ?? err.message) : "Could not save it. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const [heading, tagline] =
    link === null
      ? ["This link no longer works", "It works once, for one hour. Ask an owner for a new one."]
      : done
        ? ["Password saved", "Sign in with your email and the new password."]
        : ["Choose your password", "You need it each time you sign in to the Tsumi admin."];

  return (
    <AuthShell time="night">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-12">
        <p className="flex items-baseline gap-2 text-xl">
          <Logo className="h-6 w-auto" /> <span className="text-muted-foreground">Admin</span>
        </p>
        <h1 className="mt-10 text-3xl font-bold tracking-tight">{heading}</h1>
        <p className="mb-8 mt-2 text-muted-foreground">{tagline}</p>
        {done || link === null ? (
          <Button asChild>
            <Link href="/login">Go to sign in</Link>
          </Button>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="new-password">Password (at least 8 characters)</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy || !link}>
              {busy ? "Saving..." : "Save password"}
            </Button>
          </form>
        )}
      </div>
    </AuthShell>
  );
}
