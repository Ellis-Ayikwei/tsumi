"use client";

import { ChevronRight, Eye, EyeOff, KeyRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ApiError, type ApiClient } from "../lib/api";
import { Button } from "./button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "./drawer";
import { Input } from "./input";
import { Label } from "./label";

const FIELDS = [
  { name: "current_password", label: "Current password", autoComplete: "current-password" },
  { name: "new_password", label: "New password (8 characters or more)", autoComplete: "new-password" },
] as const;

const EMPTY = { current_password: "", new_password: "" };

/** "Change password" profile row and its bottom sheet. */
export function ChangePasswordSheet({ client }: { client: ApiClient }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [shown, setShown] = useState<Partial<Record<keyof typeof EMPTY, boolean>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const toggle = (next: boolean) => {
    setOpen(next);
    // Passwords never outlive the sheet.
    if (!next) {
      setForm(EMPTY);
      setShown({});
      setErrors({});
    }
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const missing: Record<string, string> = {};
    if (!form.current_password) missing.current_password = "Enter your current password.";
    if (form.new_password.length < 8) missing.new_password = "Use at least 8 characters.";
    setErrors(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    try {
      await client.api("/auth/change-password/", { method: "POST", body: form });
      toast.success("Password changed.");
      toggle(false);
    } catch (err) {
      const found: Record<string, string> = {};
      if (err instanceof ApiError) {
        for (const { field, issue } of err.details) if (field in EMPTY) found[field] ??= issue;
      }
      if (!Object.keys(found).length) {
        found.form = err instanceof ApiError ? err.message : "Could not change your password. Try again.";
      }
      setErrors(found);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open={open} onOpenChange={toggle}>
      <DrawerTrigger asChild>
        <button type="button" className="flex w-full items-center gap-3 px-5 py-4 text-left">
          <KeyRound className="h-5 w-5 text-muted-foreground" aria-hidden />
          <span className="flex-1">Change password</span>
          <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
        </button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Change password</DrawerTitle>
          <DrawerDescription>You stay signed in on this device.</DrawerDescription>
        </DrawerHeader>
        <form onSubmit={submit} noValidate>
          <div className="grid gap-3 px-5 py-2">
            {FIELDS.map(({ name, label, autoComplete }) => (
              <div key={name} className="grid gap-1.5">
                <Label htmlFor={name}>{label}</Label>
                <div className="relative">
                  <Input
                    id={name}
                    type={shown[name] ? "text" : "password"}
                    autoComplete={autoComplete}
                    autoCapitalize="none"
                    spellCheck={false}
                    className="h-12 rounded-xl pr-12"
                    value={form[name]}
                    aria-invalid={Boolean(errors[name])}
                    aria-describedby={errors[name] ? `${name}-error` : undefined}
                    onChange={(e) => setForm({ ...form, [name]: e.target.value })}
                  />
                  <button
                    type="button"
                    aria-label={`${shown[name] ? "Hide" : "Show"} ${name === "new_password" ? "new" : "current"} password`}
                    onClick={() => setShown({ ...shown, [name]: !shown[name] })}
                    className="absolute right-1 top-1 flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent"
                  >
                    {shown[name] ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors[name] && (
                  <p id={`${name}-error`} role="alert" className="text-sm text-destructive">
                    {errors[name]}
                  </p>
                )}
              </div>
            ))}
            {errors.form && (
              <p role="alert" className="text-sm text-destructive">
                {errors.form}
              </p>
            )}
          </div>
          <DrawerFooter>
            <Button type="submit" size="xl" disabled={busy}>
              {busy ? "Saving..." : "Change password"}
            </Button>
          </DrawerFooter>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
