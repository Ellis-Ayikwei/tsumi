import { NewMessages } from "@tsumi/ui/components/chat-link";
import { StatusBadge } from "@tsumi/ui/components/status-badge";
import { StopMarker } from "@tsumi/ui/components/stop-marker";
import { formatDateTime, humanize } from "@tsumi/ui/lib/format";
import { formatGhs } from "@tsumi/ui/lib/money";
import type { Errand } from "@tsumi/ui/lib/types";

// Agent-facing wording for statuses.
export const AGENT_STATUS_LABELS: Record<string, string> = {
  open: "Open",
  accepted: "Accepted, not started",
  in_progress: "In progress",
  delivered: "Waiting for customer",
  completed: "Paid",
};

/** Payout first: it's what an agent scans for. */
export function JobCard({ job, showStatus = false }: { job: Errand; showStatus?: boolean }) {
  return (
    <div className="space-y-3 rounded-3xl border bg-card p-4 text-left shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{humanize(job.errand_type)}</p>
          <p className="truncate font-semibold">{job.title}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xl font-bold tabular-nums text-brand">{formatGhs(job.agent_payout_pesewas)}</p>
          <p className="text-[11px] text-muted-foreground">you earn</p>
        </div>
      </div>
      <div className="text-sm">
        {job.pickup_address && (
          <div className="flex gap-3">
            <StopMarker kind="pickup" center={14} first last={!job.dropoff_address} />
            <p className="truncate py-1">{job.pickup_address}</p>
          </div>
        )}
        {job.dropoff_address && (
          <div className="flex gap-3">
            <StopMarker kind="dropoff" center={14} first={!job.pickup_address} last />
            <p className="truncate py-1">{job.dropoff_address}</p>
          </div>
        )}
        {job.stops.length > 2 && (
          <p className="pl-6 text-xs text-muted-foreground">
            +{job.stops.length - 2} more {job.stops.length - 2 === 1 ? "stop" : "stops"} on the way
          </p>
        )}
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        {showStatus ? <StatusBadge status={job.status} labels={AGENT_STATUS_LABELS} /> : <span>Posted {formatDateTime(job.created_at)}</span>}
        <span>{job.customer.display_name}</span>
      </div>
      <NewMessages count={job.unread_messages} />
    </div>
  );
}
