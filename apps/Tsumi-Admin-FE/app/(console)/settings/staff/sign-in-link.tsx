"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SignInLink } from "@/lib/types";

/** The link a staff member chooses their password with. Tsumi doesn't send it, the owner does. */
export function SignInLinkBox({ name, link }: { name: string; link: SignInLink }) {
  const [copied, setCopied] = useState(false);
  // After the #, so the link's secret stays out of server logs.
  const url = `${window.location.origin}/admin/set-password#${new URLSearchParams({ ...link })}`;
  return (
    <div className="grid gap-2">
      <Label htmlFor="sign-in-link">Send this link to {name}</Label>
      <div className="flex gap-2">
        <Input id="sign-in-link" readOnly value={url} onFocus={(e) => e.target.select()} className="font-mono" />
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        They choose their password with it. It works once, for one hour, and anyone who has it can use it, so send it only to them.
      </p>
    </div>
  );
}
