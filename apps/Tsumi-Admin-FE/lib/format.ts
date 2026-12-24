import type { UserType, VehicleType } from "./types";

const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Accra",
});

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTime.format(new Date(iso)) : "-";
}

const relative = new Intl.RelativeTimeFormat("en-GB");

/** "3 hours ago". For how long something has been waiting. */
export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "-";
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (minutes === 0) return "just now";
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  if (Math.abs(minutes) < 48 * 60) return relative.format(Math.round(minutes / 60), "hour");
  return relative.format(Math.round(minutes / 60 / 24), "day");
}

/** "48 min", "3 h 20 min", "4 days". */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  return `${Math.round(minutes / 60 / 24)} days`;
}

export const PERSON_TYPES: Record<UserType, string> = { customer: "Customer", agent: "Runner", admin: "Staff" };
export const VEHICLES: Record<VehicleType, string> = { walking: "On foot", bicycle: "Bicycle", motorbike: "Motorbike", car: "Car" };

export function fullName(u: { first_name: string; last_name: string; email: string }): string {
  return `${u.first_name} ${u.last_name}`.trim() || u.email;
}

/** Whether someone's account was deleted. Their email address is then only a stand-in. */
export function isErased(u: { email: string }): boolean {
  return u.email.endsWith("@deleted.invalid");
}

/** "1 errand", "12 errands". */
export function countOf(n: number, what: string): string {
  return `${n.toLocaleString()} ${what}${n === 1 ? "" : "s"}`;
}

export function humanize(value: string): string {
  return value.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function formatRating(centi: number | null | undefined): string {
  return centi ? `${Math.trunc(centi / 100)}.${String(centi % 100).padStart(2, "0")}` : "-";
}
