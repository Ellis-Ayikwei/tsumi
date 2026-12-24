import Link from "next/link";

import { cn } from "@/lib/utils";

/** Pages or views that belong together, as links under their shared heading. */
export function TabLinks({ label, tabs }: { label: string; tabs: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="mb-6 flex gap-5 overflow-x-auto border-b text-sm sm:gap-6">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.active ? "page" : undefined}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 py-3 md:py-2",
            tab.active ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
