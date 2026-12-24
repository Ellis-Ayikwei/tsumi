"use client";

import { usePathname } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { TabLinks } from "@/components/tab-links";
import { useMe } from "@/lib/access";

const PAGES = [
  { href: "/settings", label: "Your account" },
  { href: "/settings/staff", label: "Staff" },
  { href: "/settings/activity", label: "Activity" },
  { href: "/settings/platform", label: "Platform" },
];

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { is_owner } = useMe();
  return (
    <>
      <PageHeader title="Settings" />
      {/* Everyone else has only their own account here. */}
      {is_owner && (
        <TabLinks
          label="Settings"
          tabs={PAGES.map((page) => ({
            ...page,
            active: page.href === "/settings" ? pathname === page.href : pathname.startsWith(page.href),
          }))}
        />
      )}
      {is_owner || pathname === "/settings" ? (
        children
      ) : (
        <EmptyState title="Only an owner can open this" hint="Owners add staff and set the fee and limits." />
      )}
    </>
  );
}
