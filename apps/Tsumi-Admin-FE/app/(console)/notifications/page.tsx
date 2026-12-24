"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Banknote, Bell, Megaphone, ShieldCheck, UserX, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { ActivityList } from "@/components/activity";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PageHeader } from "@/components/page-header";
import { PagedList } from "@/components/paged-list";
import { EmptyState } from "@/components/states";
import { TabLinks } from "@/components/tab-links";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useCan, useMe } from "@/lib/access";
import { api, ApiError } from "@/lib/api";
import { useFilters } from "@/lib/filters";
import { countOf, formatDateTime, timeAgo } from "@/lib/format";
import type { StaffAction, StaffNotification } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Each alert's icon and the page where it is dealt with. */
const KINDS: Record<string, { Icon: typeof Bell; href: string }> = {
  staff_dispute: { Icon: AlertTriangle, href: "/disputes" },
  staff_kyc: { Icon: ShieldCheck, href: "/agents" },
  staff_withdrawal: { Icon: Banknote, href: "/withdrawals" },
  staff_topup: { Icon: Wallet, href: "/topups" },
  staff_deletion: { Icon: UserX, href: "/users?state=leaving" },
};

const AUDIENCES = { customer: "Every customer", agent: "Every runner" };

function AnnouncementDialog() {
  const client = useQueryClient();
  // The API sends each id once, so a second press, or a retry after a lost answer, reaches nobody twice.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [audience, setAudience] = useState<keyof typeof AUDIENCES>("customer");
  const [title, setTitle] = useState("");

  return (
    <ConfirmDialog
      trigger={
        <Button>
          <Megaphone /> Write to everyone
        </Button>
      }
      title="Write to everyone"
      description="It shows up under notifications in their app. It can't be taken back."
      confirmLabel={`Send to ${AUDIENCES[audience].toLowerCase()}`}
      ready={Boolean(title.trim())}
      field={{ label: "Message", required: true, multiline: true, maxLength: 1000 }}
      onConfirm={async (body) => {
        const { people } = await api<{ people: number }>("/admin/announcements/", {
          method: "POST",
          body: { id, audience, title: title.trim(), body },
        });
        toast.success(`On its way to ${countOf(people, audience === "customer" ? "customer" : "runner")}.`);
        client.invalidateQueries({ queryKey: ["announcements"] });
        setTitle("");
        setId(crypto.randomUUID());
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="audience">Who should get it?</Label>
        <NativeSelect id="audience" value={audience} onChange={(e) => setAudience(e.target.value as keyof typeof AUDIENCES)}>
          {Object.entries(AUDIENCES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="announcement-title">Title</Label>
        <Input
          id="announcement-title"
          required
          maxLength={200}
          placeholder="Closed on Friday"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
    </ConfirmDialog>
  );
}

export default function NotificationsPage() {
  const router = useRouter();
  const client = useQueryClient();
  const can = useCan();
  const { get, set } = useFilters();
  const { unread_notifications: unread } = useMe();
  const writesToAll = can("announcements", "manage");
  const sent = writesToAll && get("view") === "sent";
  const page = get("page");

  const markRead = async (path: string) => {
    try {
      await api(`/notifications/${path}/`, { method: "POST" });
      client.invalidateQueries({ queryKey: ["me"] });
      client.invalidateQueries({ queryKey: ["notifications"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not mark it as read. Try again.");
    }
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        actions={
          <>
            {unread > 0 && !sent && (
              <Button variant="outline" onClick={() => markRead("read-all")}>
                Mark all as read
              </Button>
            )}
            {writesToAll && <AnnouncementDialog />}
          </>
        }
      />
      {writesToAll && (
        <TabLinks
          label="Notifications"
          tabs={[
            { href: "/notifications", label: "For you", active: !sent },
            { href: "/notifications?view=sent", label: "Sent to everyone", active: sent },
          ]}
        />
      )}
      {sent ? (
        <PagedList<StaffAction>
          name="announcements"
          path="/admin/announcements/"
          params={{ page }}
          onPage={(next) => set({ page: next })}
          empty={<EmptyState title="Nothing was sent to everyone yet" />}
        >
          {(announcements) => (
            <Card>
              <CardContent className="p-4 sm:p-6">
                <ActivityList actions={announcements} />
              </CardContent>
            </Card>
          )}
        </PagedList>
      ) : (
        <PagedList<StaffNotification>
          name="notifications"
          path="/notifications/"
          params={{ page }}
          onPage={(next) => set({ page: next })}
          // In the key, so a new one, which the menu's check every minute finds, shows up here too.
          version={unread}
          empty={<EmptyState title="Nothing yet" hint="New disputes, withdrawals, runners' IDs and top-up problems are announced here." />}
        >
          {(notifications) => (
            <ul className="divide-y rounded-xl border bg-card">
              {notifications.map((n) => {
                const { Icon, href } = KINDS[n.kind] ?? { Icon: Bell, href: null };
                const to = n.errand ? `/errands/${n.errand}` : href;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.read_at) markRead(`${n.id}/read`);
                        if (to) router.push(to);
                      }}
                      className="flex w-full items-start gap-4 px-4 py-4 text-left hover:bg-accent"
                    >
                      <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", n.read_at && "text-muted-foreground")} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block", n.read_at ? "text-muted-foreground" : "font-medium")}>
                          {n.title}
                          {!n.read_at && <span className="sr-only"> (new)</span>}
                        </span>
                        {n.body && <span className="block break-words text-sm text-muted-foreground">{n.body}</span>}
                      </span>
                      <time dateTime={n.created_at} title={formatDateTime(n.created_at)} className="shrink-0 text-sm text-muted-foreground">
                        {timeAgo(n.created_at)}
                      </time>
                      <span aria-hidden className={cn("mt-2 h-2 w-2 shrink-0 rounded-full", !n.read_at && "bg-destructive")} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </PagedList>
      )}
    </>
  );
}
