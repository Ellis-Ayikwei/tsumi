"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Banknote,
  BookOpen,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Package,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@tsumi/ui/components/logo";
import { RunnerLoader } from "@tsumi/ui/components/runner-loader";

import { Button } from "@/components/ui/button";
import { Dialog, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { api, logout, tokens } from "@/lib/api";
import type { AdminStats, SessionUser } from "@/lib/types";
import { cn } from "@/lib/utils";

type CountKey = "kyc" | "disputes" | "withdrawals";

const NAV: { href: string; label: string; Icon: typeof Users; count?: CountKey }[] = [
  { href: "/", label: "Overview", Icon: LayoutDashboard },
  { href: "/agents", label: "KYC review", Icon: ShieldCheck, count: "kyc" },
  { href: "/errands", label: "Errands", Icon: Package },
  { href: "/disputes", label: "Disputes", Icon: AlertTriangle, count: "disputes" },
  { href: "/withdrawals", label: "Withdrawals", Icon: Banknote, count: "withdrawals" },
  { href: "/users", label: "Users", Icon: Users },
  { href: "/service-areas", label: "Service areas", Icon: MapIcon },
  { href: "/ledger", label: "Ledger", Icon: BookOpen },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const present = Boolean(tokens.access());
    setHasToken(present);
    if (!present) router.replace("/login");
  }, [router]);

  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<SessionUser>("/auth/user/"),
    enabled: hasToken === true,
  });
  // Queue counts in the sidebar, so work waiting elsewhere is visible from every page.
  const stats = useQuery({
    queryKey: ["stats"],
    queryFn: () => api<AdminStats>("/admin/stats/"),
    enabled: me.data?.is_staff === true,
    refetchInterval: 60_000,
  });

  useEffect(() => {
    if (me.data && !me.data.is_staff) {
      tokens.clear();
      router.replace("/login");
    }
  }, [me.data, router]);

  if (!hasToken || !me.data?.is_staff) {
    return (
      <div role="status" className="flex min-h-screen items-center justify-center">
        <RunnerLoader className="h-24" />
        <span className="sr-only">Loading</span>
      </div>
    );
  }

  const counts: Record<CountKey, number> = {
    kyc: stats.data?.agents_pending_kyc ?? 0,
    disputes: stats.data?.open_disputes ?? 0,
    withdrawals: stats.data?.pending_withdrawals.count ?? 0,
  };

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const waiting = counts.kyc + counts.disputes + counts.withdrawals;
  const closeMenu = () => setMenuOpen(false);

  const brand = (
    <Link href="/" onClick={closeMenu} className="flex items-center gap-1.5 text-lg font-bold tracking-tight">
      <Logo className="h-4 w-auto" /> <span className="font-normal text-muted-foreground">Admin</span>
    </Link>
  );

  // Shown beside the page from 768px, and in a panel behind the menu button on phones.
  const sidebar = (
    <>
      <div className="flex px-4 py-4">{brand}</div>
      <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-2">
        {NAV.map(({ href, label, Icon, count }) => (
          <Link
            key={href}
            href={href}
            onClick={closeMenu}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-md px-3 py-3 text-sm transition-colors hover:bg-accent md:py-2",
              isActive(href) && "bg-accent font-medium"
            )}
          >
            <Icon className="h-4 w-4" aria-hidden />
            <span className="flex-1">{label}</span>
            {count && counts[count] > 0 && (
              <span className="rounded-full bg-primary px-2 text-xs text-primary-foreground">{counts[count]}</span>
            )}
          </Link>
        ))}
      </nav>
      <div className="px-4 py-4 text-xs text-muted-foreground">
        <p className="truncate">{me.data.email}</p>
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 h-11 px-0 md:h-8"
          onClick={async () => {
            await logout();
            router.replace("/login");
          }}
        >
          <LogOut /> Log out
        </Button>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background px-2 md:hidden">
          <DialogTrigger asChild>
            <Button
              variant="ghost"
              className="relative h-11 w-11 p-0 [&_svg]:size-5"
              aria-label={waiting ? `Open menu, ${waiting} waiting for you` : "Open menu"}
            >
              <Menu />
              {waiting > 0 && (
                <span className="absolute right-0 top-0 min-w-5 rounded-full bg-primary px-1 text-center text-xs leading-5 text-primary-foreground">
                  {waiting}
                </span>
              )}
            </Button>
          </DialogTrigger>
          {brand}
        </header>
        <DialogPortal>
          <DialogOverlay className="bg-black/50" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r bg-background shadow-lg duration-200 data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=open]:animate-in"
          >
            <DialogTitle className="sr-only">Menu</DialogTitle>
            {sidebar}
            <DialogPrimitive.Close
              aria-label="Close menu"
              className="absolute right-1 top-1.5 flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          </DialogPrimitive.Content>
        </DialogPortal>
      </Dialog>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-muted/30 md:flex">{sidebar}</aside>
      <main className="flex-1 px-4 py-6 md:px-8">{children}</main>
    </div>
  );
}
