"use client";

import Link from "next/link";

import { useCan } from "@/lib/access";
import { fullName } from "@/lib/format";
import type { UserRef } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Someone's name, which opens their page for staff who may see it. */
export function PersonLink({ user, className }: { user: UserRef; className?: string }) {
  const can = useCan();
  if (!can("users")) return <span className={className}>{fullName(user)}</span>;
  return (
    <Link
      href={`/users/${user.id}`}
      className={cn("underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground", className)}
      // In a row that opens something else when it is clicked.
      onClick={(e) => e.stopPropagation()}
    >
      {fullName(user)}
    </Link>
  );
}
