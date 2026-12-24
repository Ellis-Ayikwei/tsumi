"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ApiError, type ApiClient } from "../lib/api";
import { AuthLayout } from "./auth-layout";
import { Button, buttonVariants } from "./button";
import { Input } from "./input";
import { Label } from "./label";

type Props = { client: ApiClient; time?: "day" | "night" };

const messageOf = (err: unknown) =>
  err instanceof ApiError ? (err.details[0]?.issue ?? err.message) : "Something went wrong. Try again.";

/** Asks for a reset email. Says the same thing whether or not the account exists. */
export function ForgotPasswordScreen({ client, time }: Props) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await client.requestPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      time={time}
      heading={sent ? "Check your email" : "Forgot your password?"}
      tagline={
        sent
          ? `If ${email} has a Tsumi account, a link to choose a new password is on its way. It works for one hour.`
          : "Enter the email you signed up with and we'll send you a link to choose a new one."
      }
    >
      {sent ? (
        <div className="grid gap-4 pb-8">
          <Link href="/login" className={buttonVariants({ size: "xl" })}>
            Back to sign in
          </Link>
          <Button variant="ghost" onClick={() => setSent(false)}>
            Use a different email
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-4 pb-8">
          <div className="grid gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" size="xl" disabled={busy}>
            {busy ? "Sending..." : "Send the link"}
          </Button>
          <Link href="/login" className="text-center text-sm font-medium underline">
            Back to sign in
          </Link>
        </form>
      )}
    </AuthLayout>
  );
}

/** Opened from the reset email: /reset-password#uid=...&token=... */
export function ResetPasswordScreen({ client, time }: Props) {
  // Undefined until the browser has read the link, null when the link is incomplete.
  const [link, setLink] = useState<{ uid: string; token: string } | null | undefined>();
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
      await client.resetPassword(link.uid, link.token, password);
      client.tokens.clear();
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.details.some((d) => d.field === "token")) setLink(null);
      else setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  if (link === null) {
    return (
      <AuthLayout time={time} heading="This link no longer works" tagline="Reset links work once and expire after an hour. Ask for a new one to continue.">
        <div className="grid pb-8">
          <Link href="/forgot-password" className={buttonVariants({ size: "xl" })}>
            Get a new link
          </Link>
        </div>
      </AuthLayout>
    );
  }
  if (done) {
    return (
      <AuthLayout time={time} heading="Password changed" tagline="You've been signed out on your other devices. Sign in with the new password.">
        <div className="grid pb-8">
          <Link href="/login" className={buttonVariants({ size: "xl" })}>
            Sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout time={time} heading="Choose a new password" tagline="Use at least 8 characters.">
      <form onSubmit={submit} className="grid gap-4 pb-8">
        <div className="grid gap-1.5">
          <Label htmlFor="new_password">New password</Label>
          <Input id="new_password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="xl" disabled={busy || !link}>
          {busy ? "Saving..." : "Save new password"}
        </Button>
      </form>
    </AuthLayout>
  );
}
