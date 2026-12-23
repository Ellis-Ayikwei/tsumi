"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";

import { Briefcase, Route, User, Wallet } from "@tsumi/ui/components/icons";
import { MobileShell } from "@tsumi/ui/components/mobile-shell";
import { RealtimeProvider } from "@tsumi/ui/components/realtime";
import { SessionGate } from "@tsumi/ui/components/session-gate";
import type { Errand, Page } from "@tsumi/ui/lib/types";

import { api, client, realtimeUrl } from "@/lib/client";
import { ACTIVE_STATUSES } from "@/lib/jobs";

function Shell({ children }: { children: React.ReactNode }) {
  const active = useQuery({
    queryKey: ["jobs", "mine", "active-count"],
    queryFn: () => api<Page<Errand>>(`/errands/?scope=mine&status=${ACTIVE_STATUSES}&page_size=1`),
    refetchInterval: 30_000,
  });
  // The text box takes the bottom of a chat.
  const inChat = usePathname().endsWith("/chat");
  return (
    <MobileShell
      nav={inChat ? undefined : [
        { href: "/", label: "Jobs", Icon: Briefcase },
        { href: "/active", label: "Active", Icon: Route, badge: active.data?.count },
        { href: "/earnings", label: "Earnings", Icon: Wallet },
        { href: "/profile", label: "Profile", Icon: User },
      ]}
    >
      {children}
    </MobileShell>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionGate
      client={client}
      requiredType="agent"
      wrongTypeMessage="This is the Tsumi Runner app. Customers use the Tsumi app to post errands."
    >
      <RealtimeProvider client={client} url={realtimeUrl} audience="agent">
        <Shell>{children}</Shell>
      </RealtimeProvider>
    </SessionGate>
  );
}
