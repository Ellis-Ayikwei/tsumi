"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { fullName } from "@/lib/format";
import type { AdminErrand, UserRef } from "@/lib/types";

/** Write to one person. With an errand, the message opens that errand in their app. */
export function MessageDialog({ user, errand, trigger }: { user: UserRef; errand?: AdminErrand; trigger: React.ReactNode }) {
  const client = useQueryClient();
  const [title, setTitle] = useState(errand?.title ?? "");
  return (
    <ConfirmDialog
      trigger={trigger}
      title={`Write to ${fullName(user)}`}
      description="They get it under notifications in the app, and by email. They can't reply to it."
      confirmLabel="Send"
      ready={Boolean(title.trim())}
      field={{ label: "Message", required: true, multiline: true, maxLength: 1000 }}
      onConfirm={async (body) => {
        await api(`/admin/users/${user.id}/message/`, { method: "POST", body: { title, body, errand: errand?.id ?? null } });
        toast.success(`Sent to ${fullName(user)}.`);
        client.invalidateQueries({ queryKey: ["activity"] });
        setTitle(errand?.title ?? "");
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="message-title">Title</Label>
        <Input id="message-title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
    </ConfirmDialog>
  );
}
