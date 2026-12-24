"use client";

import type { Withdrawal } from "../lib/types";
import { ChoiceChips } from "./controls";
import { Input } from "./input";
import { Label } from "./label";

export const MOMO_NETWORKS: { value: Withdrawal["network"]; label: string }[] = [
  { value: "mtn", label: "MTN MoMo" },
  { value: "telecel", label: "Telecel Cash" },
  { value: "airteltigo", label: "AirtelTigo" },
];

export type MomoAccount = Pick<Withdrawal, "network" | "momo_number">;

/** The mobile money account that a payout goes to. */
export function MomoFields({ value, onChange }: { value: MomoAccount; onChange: (value: MomoAccount) => void }) {
  return (
    <>
      <ChoiceChips
        label="Network"
        value={value.network}
        onChange={(network) => onChange({ ...value, network })}
        options={MOMO_NETWORKS}
      />
      <div className="grid gap-1.5">
        <Label htmlFor="momo">MoMo number</Label>
        <Input
          id="momo"
          type="tel"
          required
          placeholder="024 123 4567"
          value={value.momo_number}
          onChange={(e) => onChange({ ...value, momo_number: e.target.value })}
        />
      </div>
    </>
  );
}
