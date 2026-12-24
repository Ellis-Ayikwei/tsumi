import type { Access, Area, Level } from "./types";

export const LEVELS: Record<Level, string> = { see: "Can look", manage: "Can look and act" };

/** Every area an owner can open to staff. The last two are for acting only: there is nothing in them to look at. */
export const AREAS: { area: Area; label: string; hint: string; levels: Level[] }[] = [
  { area: "errands", label: "Errands", hint: "Post and correct errands, assign runners, cancel and refund", levels: ["see", "manage"] },
  { area: "disputes", label: "Disputes", hint: "Read the chat of a disputed errand and decide who gets the money", levels: ["see", "manage"] },
  { area: "runners", label: "Runners", hint: "See runners' ID photos, verify them or take it back", levels: ["see", "manage"] },
  { area: "users", label: "Users", hint: "People's accounts and reviews: correct details, write to them, suspend them", levels: ["see", "manage"] },
  { area: "money", label: "Payments", hint: "Top-ups, withdrawals and the ledger", levels: ["see", "manage"] },
  { area: "service_areas", label: "Service areas", hint: "Where errands can be posted", levels: ["see", "manage"] },
  { area: "balances", label: "Correct a balance", hint: "Add money to a wallet or take it out by hand", levels: ["manage"] },
  { area: "announcements", label: "Write to everyone", hint: "Send a message to every customer or every runner", levels: ["manage"] },
];

export interface Role {
  is_owner: boolean;
  access: Access;
}

/** Ready-made choices. Picking one fills in the areas; nothing else remembers it. */
export const ROLES: Record<string, Role> = {
  Support: {
    is_owner: false,
    access: { errands: "manage", disputes: "manage", users: "manage", runners: "see", money: "see" },
  },
  Operations: {
    is_owner: false,
    access: {
      errands: "manage",
      disputes: "manage",
      runners: "manage",
      users: "manage",
      money: "see",
      service_areas: "manage",
      announcements: "manage",
    },
  },
  Finance: {
    is_owner: false,
    access: { errands: "see", disputes: "see", users: "see", money: "manage", balances: "manage" },
  },
  Owner: { is_owner: true, access: {} },
};

/** The ready-made choice this matches, or "Custom". */
export function roleName({ is_owner, access }: Role): string {
  if (is_owner) return "Owner";
  const match = Object.entries(ROLES).find(
    ([, role]) => !role.is_owner && AREAS.every(({ area }) => role.access[area] === access[area])
  );
  return match?.[0] ?? (Object.keys(access).length ? "Custom" : "No access");
}
