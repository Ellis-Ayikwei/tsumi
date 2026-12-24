"use client";

import { useState } from "react";

import { AssignDialog } from "@/components/assign-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useCan } from "@/lib/access";
import { DISPUTE_REASONS, useErrandAction } from "@/lib/errands";
import { fullName } from "@/lib/format";
import { formatGhs } from "@/lib/money";
import type { AdminErrandDetail, DisputeReason } from "@/lib/types";

const NOTE = { label: "Note for the customer and runner", multiline: true };

/** What staff can do with the errand from where it stands now. Nothing once it is finished. */
export function ErrandActions({ errand }: { errand: AdminErrandDetail }) {
  const can = useCan();
  const act = useErrandAction();
  const { status, agent } = errand;
  const runner = agent ? fullName(agent) : "";
  const manage = can("errands", "manage");
  const waitingForRunner = status === "accepted" || status === "in_progress";

  const step = (name: string, body: object, done: string) => act(errand.id, `/admin/errands/${errand.id}/${name}/`, body, done);

  return (
    <div className="flex flex-wrap gap-2 empty:hidden">
      {manage && status === "open" && (
        <AssignDialog errand={errand} trigger={<Button>Assign a runner</Button>} />
      )}
      {manage && status === "accepted" && (
        <ConfirmDialog
          trigger={<Button>Mark as started</Button>}
          title={`Has ${runner} started?`}
          description="The customer is told their errand is under way. After this they can no longer cancel it themselves."
          confirmLabel="Mark as started"
          field={NOTE}
          onConfirm={(note) => step("start", { note }, "Marked as started.")}
        />
      )}
      {manage && status === "in_progress" && (
        <ConfirmDialog
          trigger={<Button>Mark as delivered</Button>}
          title={`Has ${runner} finished?`}
          description={`The customer is asked to confirm. ${runner} is paid after that.`}
          confirmLabel="Mark as delivered"
          field={NOTE}
          onConfirm={(note) => step("deliver", { note }, "Marked as delivered. The customer was asked to confirm.")}
        />
      )}
      {manage && status === "delivered" && (
        <ConfirmDialog
          trigger={<Button>Confirm and pay the runner</Button>}
          title={`Confirm it for ${fullName(errand.customer)}?`}
          description={`${formatGhs(errand.agent_payout_pesewas)} goes to ${runner} and ${formatGhs(errand.commission_pesewas)} to Tsumi. This cannot be undone.`}
          confirmLabel="Confirm and pay"
          field={{
            label: "How do you know it was done? (they both see this)",
            placeholder: "The customer confirmed by phone",
            required: true,
            multiline: true,
          }}
          onConfirm={(note) => step("confirm", { note }, `${runner} was paid.`)}
        />
      )}
      {manage && waitingForRunner && (
        <>
          <AssignDialog errand={errand} trigger={<Button variant="outline">Assign another runner</Button>} />
          <ConfirmDialog
            trigger={<Button variant="outline">Take it off {runner}</Button>}
            title={`Take it off ${runner}?`}
            description="Every runner can see it and accept it again. The customer's payment stays on hold."
            confirmLabel="Take it off"
            field={NOTE}
            onConfirm={(note) => step("release", { note }, "The errand is open again.")}
          />
        </>
      )}
      {can("disputes", "manage") && (status === "in_progress" || status === "delivered") && (
        <OpenDisputeDialog errand={errand} />
      )}
      {manage && (status === "open" || waitingForRunner) && (
        <ConfirmDialog
          trigger={<Button variant="outline" className="text-destructive hover:text-destructive">Cancel and refund</Button>}
          title="Cancel this errand?"
          description={`${formatGhs(errand.price_pesewas)} goes back to ${fullName(errand.customer)}'s wallet. The customer and runner are told. This cannot be undone.`}
          confirmLabel="Cancel and refund"
          confirmVariant="destructive"
          field={{ label: "Reason (they both see it)", required: true, multiline: true }}
          onConfirm={(reason) => step("cancel", { reason }, "Errand cancelled and refunded.")}
        />
      )}
    </div>
  );
}

/** For a customer or runner who called instead of using the app. */
function OpenDisputeDialog({ errand }: { errand: AdminErrandDetail }) {
  const act = useErrandAction();
  const [openedFor, setOpenedFor] = useState("customer");
  const [reason, setReason] = useState<DisputeReason>("not_delivered");

  return (
    <ConfirmDialog
      trigger={<Button variant="outline">Open a dispute</Button>}
      title="Open a dispute for them"
      description={`Holds ${formatGhs(errand.price_pesewas)} until someone decides. The customer and runner are both told.`}
      confirmLabel="Open the dispute"
      field={{ label: "What did they tell you?", required: true, multiline: true, maxLength: 2000 }}
      onConfirm={(description) =>
        act(
          errand.id,
          `/admin/errands/${errand.id}/dispute/`,
          { opened_for: openedFor, reason, description },
          "Dispute opened. The money is on hold."
        )
      }
    >
      <div className="grid gap-2">
        <Label htmlFor="opened-for">Who complained?</Label>
        <NativeSelect id="opened-for" value={openedFor} onChange={(e) => setOpenedFor(e.target.value)}>
          <option value="customer">{fullName(errand.customer)} (customer)</option>
          {errand.agent && <option value="runner">{fullName(errand.agent)} (runner)</option>}
        </NativeSelect>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="dispute-reason">What went wrong?</Label>
        <NativeSelect id="dispute-reason" value={reason} onChange={(e) => setReason(e.target.value as DisputeReason)}>
          {Object.entries(DISPUTE_REASONS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
    </ConfirmDialog>
  );
}
