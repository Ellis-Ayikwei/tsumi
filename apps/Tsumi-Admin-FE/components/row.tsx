import Link from "next/link";

import { StatusBadge } from "@/components/status-badge";
import { fullName, timeAgo } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { AdminDeposit, AdminErrand, AdminWithdrawal } from "@/lib/types";

/** One line of a short list: what it is on the left, how much and where it stands on the right. */
export function Row({
  href,
  title,
  about,
  pesewas,
  status,
}: {
  href: string;
  title: string;
  about: string;
  pesewas?: number;
  status?: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex items-center gap-4 px-4 py-3 text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          <span className="block truncate text-muted-foreground">{about}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {pesewas !== undefined && <span className="tabular-nums">{formatGhs(pesewas)}</span>}
          {status && <StatusBadge status={status} />}
        </span>
      </Link>
    </li>
  );
}

export function ErrandRow({ errand }: { errand: AdminErrand }) {
  const people = errand.agent ? `${fullName(errand.customer)}, runner ${fullName(errand.agent)}` : fullName(errand.customer);
  return (
    <Row
      href={`/errands/${errand.id}`}
      title={errand.title}
      about={`${people}, ${timeAgo(errand.created_at)}`}
      pesewas={errand.price_pesewas}
      status={errand.status}
    />
  );
}

export function TopUpRow({ deposit }: { deposit: AdminDeposit }) {
  return (
    <Row
      href={`/topups?show=all&q=${encodeURIComponent(deposit.reference)}`}
      title={fullName(deposit.user)}
      about={`${deposit.reference}, ${timeAgo(deposit.created_at)}`}
      pesewas={deposit.amount_pesewas}
      status={deposit.status}
    />
  );
}

export function WithdrawalRow({ withdrawal }: { withdrawal: AdminWithdrawal }) {
  return (
    <Row
      href={`/withdrawals?status=all&user=${withdrawal.user.id}`}
      title={fullName(withdrawal.user)}
      about={`${withdrawal.momo_number && `To ${withdrawal.momo_number}, `}${timeAgo(withdrawal.created_at)}`}
      pesewas={withdrawal.amount_pesewas}
      status={withdrawal.status}
    />
  );
}
