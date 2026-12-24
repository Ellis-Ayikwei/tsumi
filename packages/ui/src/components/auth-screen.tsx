"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { ApiError, type ApiClient } from "../lib/api";
import { AuthLayout } from "./auth-layout";
import { Button } from "./button";
import { Input } from "./input";
import { Label } from "./label";
import { SiteLink } from "./site-link";

/** The page that asked for signing in (see SessionGate). Anything but a path on this site is ignored. */
function nextPage(): string {
  const next = new URLSearchParams(window.location.search).get("next") ?? "";
  return /^\/(?![/\\])/.test(next) ? next : "/";
}

/** Login and sign-up screen shared by the customer and agent apps. */
export function AuthScreen({
  client,
  mode,
  userType,
  heading,
  tagline,
  wrongTypeMessage,
}: {
  client: ApiClient;
  mode: "login" | "signup";
  userType: "customer" | "agent";
  heading: string;
  tagline: string;
  wrongTypeMessage: string;
}) {
  const router = useRouter();
  const [form, setForm] = useState({ first_name: "", last_name: "", email: "", phone_number: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Says when the account is deleted, for someone who can still keep it.
  const [leaving, setLeaving] = useState<string | null>(null);
  const time = userType === "agent" ? "night" : "day";
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value });

  async function submit(keepAccount = false) {
    setBusy(true);
    setError(null);
    try {
      const user =
        mode === "login"
          ? await client.login(form.email, form.password, keepAccount)
          : await client.register({ ...form, phone_number: form.phone_number || undefined, user_type: userType });
      if (user.user_type !== userType) {
        await client.logout();
        setLeaving(null);
        setError(wrongTypeMessage);
        return;
      }
      if (keepAccount) toast.success("Your account is back.");
      router.replace(keepAccount ? "/" : nextPage());
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Something went wrong. Try again.";
      const canKeep = err instanceof ApiError && err.meta.can_keep;
      setLeaving(canKeep ? message : null);
      setError(canKeep ? null : message);
    } finally {
      setBusy(false);
    }
  }

  const field = (id: keyof typeof form, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={form[id]} onChange={set(id)} {...props} />
    </div>
  );

  if (leaving) {
    return (
      <AuthLayout time={time} heading="Keep your account?" tagline={leaving}>
        <div className="grid gap-3 pb-8">
          <Button size="xl" disabled={busy} onClick={() => void submit(true)}>
            {busy ? "Please wait..." : "Keep my account"}
          </Button>
          <Button
            size="xl"
            variant="ghost"
            onClick={() => {
              setLeaving(null);
              setForm({ ...form, password: "" });
            }}
          >
            Not now
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout time={time} heading={heading} tagline={tagline}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="grid gap-4 pb-8"
      >
        {mode === "signup" && (
          <div className="grid grid-cols-2 gap-3">
            {field("first_name", "First name", { required: true, autoComplete: "given-name" })}
            {field("last_name", "Last name", { required: true, autoComplete: "family-name" })}
          </div>
        )}
        {field("email", "Email", { type: "email", required: true, autoComplete: "username" })}
        {mode === "signup" &&
          field("phone_number", "Phone", {
            type: "tel",
            placeholder: "024 123 4567",
            autoComplete: "tel",
            required: userType === "agent",
          })}
        {field("password", "Password", {
          type: "password",
          required: true,
          minLength: mode === "signup" ? 8 : undefined,
          autoComplete: mode === "signup" ? "new-password" : "current-password",
        })}
        {mode === "login" && (
          <Link href="/forgot-password" className="justify-self-end text-sm font-medium underline">
            Forgot password?
          </Link>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {mode === "signup" && (
          <p className="text-sm text-muted-foreground">
            By creating an account you agree to our <SiteLink page="terms">Terms</SiteLink> and{" "}
            <SiteLink page="privacy">Privacy policy</SiteLink>.
          </p>
        )}
        <Button type="submit" size="xl" disabled={busy}>
          {busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          {mode === "login" ? (
            <>
              New here?{" "}
              <Link href="/signup" className="font-medium text-foreground underline">
                Create an account
              </Link>
            </>
          ) : (
            <>
              Have an account?{" "}
              <Link href="/login" className="font-medium text-foreground underline">
                Sign in
              </Link>
            </>
          )}
        </p>
      </form>
    </AuthLayout>
  );
}
