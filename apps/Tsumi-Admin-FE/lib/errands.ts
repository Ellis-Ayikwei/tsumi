import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api, ApiError } from "./api";
import { formatDateTime, fullName, timeAgo } from "./format";
import { formatGhs } from "./money";
import type { AdminErrand, AdminErrandDetail, DisputeReason, ErrandType } from "./types";

export const DISPUTE_REASONS: Record<DisputeReason, string> = {
  not_delivered: "Item not delivered",
  damaged: "Item damaged or wrong",
  agent_no_show: "Runner did not show up",
  overcharged: "Asked to pay extra",
  other: "Something else",
};

export const ERRAND_TYPES: Record<ErrandType, string> = {
  delivery: "Delivery",
  pickup: "Pickup",
  shopping: "Shopping",
  custom: "Custom task",
};

/** Staff can correct an errand until the runner says it is delivered. */
export const canStillChange = ({ status }: AdminErrand) =>
  status === "open" || status === "accepted" || status === "in_progress";

/** When the errand got to where it is now. Null for a dispute, which has its own date. */
export function statusSince(errand: AdminErrand): string | null {
  switch (errand.status) {
    case "open":
      return errand.created_at;
    case "accepted":
      return errand.accepted_at;
    case "in_progress":
      return errand.started_at;
    case "delivered":
      return errand.delivered_at;
    case "completed":
      return errand.completed_at;
    case "disputed":
      return null;
    default:
      return errand.cancelled_at;
  }
}

/** Where the errand stands and what it is waiting for, in one or two sentences. */
export function whatIsHappening(errand: AdminErrand): string {
  const customer = fullName(errand.customer);
  const runner = errand.agent ? fullName(errand.agent) : "The runner";
  const since = timeAgo(statusSince(errand));
  switch (errand.status) {
    case "open":
      return `No runner has it. Posted ${since}.${errand.scheduled_for ? ` Wanted ${formatDateTime(errand.scheduled_for)}.` : ""}`;
    case "accepted":
      return `${runner} took it ${since} and hasn't started yet.`;
    case "in_progress":
      return `${runner} started it ${since}.`;
    case "delivered":
      return `${runner} finished it ${since}. ${formatGhs(errand.agent_payout_pesewas)} goes to them once ${customer} confirms.`;
    case "disputed":
      return `${formatGhs(errand.price_pesewas)} is on hold until the dispute is decided.`;
    case "completed":
      return `Finished ${formatDateTime(errand.completed_at)}. ${runner} was paid ${formatGhs(errand.agent_payout_pesewas)}.`;
    default:
      return `${customer} got ${formatGhs(errand.price_pesewas)} back on ${formatDateTime(errand.cancelled_at)}.`;
  }
}

/**
 * Acts on an errand, then shows the result on its page and on every list it is on.
 * Answers false when the errand changed meanwhile: that is said in a toast and the page
 * shows where the errand stands now. Other errors are thrown, for the dialog to show.
 */
export function useErrandAction() {
  const client = useQueryClient();
  return async (errandId: string, path: string, body: object, done: string): Promise<boolean> => {
    let changed = true;
    try {
      client.setQueryData(["errand", errandId], await api<AdminErrandDetail>(path, { method: "POST", body }));
      toast.success(done);
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409)) throw err;
      changed = false;
      toast.error(err.message);
    }
    client.invalidateQueries();
    return changed;
  };
}
