"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Banknote,
  BarChart3,
  Bell,
  Bike,
  BookOpen,
  CirclePause,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Package,
  Search,
  Settings,
  Star,
  Users,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Logo } from "@tsumi/ui/components/logo";
import { RunnerLoader } from "@tsumi/ui/components/runner-loader";

import { SearchDialog } from "@/components/search-dialog";
import { ErrorState, LoadingRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MeProvider } from "@/lib/access";
import { api, ApiError, logout, tokens } from "@/lib/api";
import { fullName } from "@/lib/format";
import type { Area, Me, Queue } from "@/lib/types";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  Icon: typeof Users;
  // Only for staff who may open one of these. Without it everyone has the item.
  areas?: Area[];
  // The number beside it: what is waiting for a person there.
  queue?: Queue | "notifications";
}

const NAV: NavItem[][] = [
  [
    { href: "/", label: "Overview", Icon: LayoutDashboard },
    { href: "/notifications", label: "Notifications", Icon: Bell, queue: "notifications" },
    { href: "/reports", label: "Reports", Icon: BarChart3, areas: ["errands", "money", "users"] },
  ],
  [
    { href: "/errands", label: "Errands", Icon: Package, areas: ["errands"], queue: "errands" },
    { href: "/disputes", label: "Disputes", Icon: AlertTriangle, areas: ["disputes"], queue: "disputes" },
    { href: "/agents", label: "Runners", Icon: Bike, areas: ["runners"], queue: "runners" },
    { href: "/reviews", label: "Reviews", Icon: Star, areas: ["users"] },
  ],
  [
    { href: "/topups", label: "Top-ups", Icon: Wallet, areas: ["money"], queue: "topups" },
    { href: "/withdrawals", label: "Withdrawals", Icon: Banknote, areas: ["money"], queue: "withdrawals" },
    { href: "/ledger", label: "Ledger", Icon: BookOpen, areas: ["money"] },
  ],
  [
    { href: "/users", label: "Users", Icon: Users, areas: ["users"] },
    { href: "/service-areas", label: "Service areas", Icon: MapIcon, areas: ["service_areas"] },
    { href: "/settings", label: "Settings", Icon: Settings },
  ],
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const client = useQueryClient();
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const present = Boolean(tokens.access());
    setHasToken(present);
    if (!present) router.replace("/login");
  }, [router]);

  // Asked again every minute, so new work and changed access show up on any page.
  const { data: me, error, refetch } = useQuery({
    queryKey: ["me"],
    queryFn: () => api<Me>("/admin/me/"),
    enabled: hasToken === true,
    refetchInterval: 60_000,
  });
  const notStaff = error instanceof ApiError && error.status === 403;

  useEffect(() => {
    if (notStaff) {
      tokens.clear();
      router.replace("/login");
    }
  }, [notStaff, router]);

  if (!me || notStaff) {
    return (
      <div role="status" className="flex min-h-screen items-center justify-center p-4">
        {error && !notStaff ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : (
          <>
            <RunnerLoader className="h-24" />
            <span className="sr-only">Loading</span>
          </>
        )}
      </div>
    );
  }

  const counts: Partial<Record<Queue | "notifications", number>> = {
    ...me.waiting,
    notifications: me.unread_notifications,
  };
  const waiting = Object.values(me.waiting).reduce((sum, n) => sum + n, 0);
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const closeMenu = () => setMenuOpen(false);
  const canSearch = (["errands", "money", "users"] as const).some((area) => me.access[area]);

  const brand = (
    <Link href="/" onClick={closeMenu} className="flex items-center gap-1.5 text-lg font-bold tracking-tight">
      <Logo className="h-4 w-auto" /> <span className="font-normal text-muted-foreground">Admin</span>
    </Link>
  );

  // Shown beside the page from 768px, and in a panel behind the menu button on phones.
  const sidebar = (
    <>
      <div className="flex px-5 py-4">{brand}</div>
      {canSearch && (
        <div className="px-2 pb-4">
          <button
            type="button"
            onClick={() => {
              closeMenu();
              setSearching(true);
            }}
            className="flex h-11 w-full items-center gap-3 rounded-md border bg-background px-3 text-sm text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:h-9"
          >
            <Search className="h-4 w-4" aria-hidden />
            <span className="flex-1 text-left">Search</span>
            <kbd className="hidden rounded border px-1.5 font-sans text-xs md:block">/</kbd>
          </button>
        </div>
      )}
      <nav className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pb-2">
        {NAV.map((group, i) => {
          const items = group.filter(({ areas }) => !areas || areas.some((area) => me.access[area]));
          if (items.length === 0) return null;
          return (
            <div key={i} className="grid gap-0.5">
              {items.map(({ href, label, Icon, queue }) => {
                const count = queue ? (counts[queue] ?? 0) : 0;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={closeMenu}
                    aria-current={isActive(href) ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-3 text-sm transition-colors hover:bg-accent md:py-2",
                      isActive(href) && "bg-accent font-medium"
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    <span className="flex-1">{label}</span>
                    {count > 0 && (
                      <span className="rounded-full bg-primary px-2 text-xs leading-5 text-primary-foreground">
                        {count}
                        <span className="sr-only"> waiting</span>
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="flex items-center gap-2 border-t px-5 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{fullName(me)}</p>
          <p className="text-xs text-muted-foreground">{me.is_owner ? "Owner" : "Staff"}</p>
        </div>
        <Button
          variant="ghost"
          className="h-11 w-11 p-0 md:h-9 md:w-9"
          aria-label="Log out"
          title="Log out"
          onClick={async () => {
            await logout();
            router.replace("/login");
            client.clear(); // the next person to sign in here starts from nothing
          }}
        >
          <LogOut />
        </Button>
      </div>
    </>
  );

  return (
    <MeProvider value={me}>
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
            <div className="flex-1">{brand}</div>
            {canSearch && (
              <Button variant="ghost" className="h-11 w-11 p-0 [&_svg]:size-5" aria-label="Search" onClick={() => setSearching(true)}>
                <Search />
              </Button>
            )}
            <Button asChild variant="ghost" className="relative h-11 w-11 p-0 [&_svg]:size-5">
              <Link
                href="/notifications"
                aria-label={me.unread_notifications ? `Notifications, ${me.unread_notifications} new` : "Notifications"}
              >
                <Bell />
                {me.unread_notifications > 0 && (
                  <span aria-hidden className="absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-destructive" />
                )}
              </Link>
            </Button>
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
        <main className="min-w-0 flex-1 px-4 py-6 md:px-8">
          {me.errands_paused && (
            <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
              <CirclePause className="h-5 w-5 shrink-0" aria-hidden />
              <p className="min-w-0 flex-1 basis-60">
                <span className="font-medium">No new errands can be posted.</span> Customers read: &quot;{me.errands_paused}&quot;
              </p>
              {me.is_owner && (
                <Link href="/settings/platform" className="font-medium underline">
                  Change this
                </Link>
              )}
            </div>
          )}
          {/* Pages read their filters from the address, which Next.js wants inside a boundary. */}
          <Suspense fallback={<LoadingRows />}>{children}</Suspense>
        </main>
        {canSearch && <SearchDialog open={searching} onOpenChange={setSearching} />}
      </div>
    </MeProvider>
  );
}
