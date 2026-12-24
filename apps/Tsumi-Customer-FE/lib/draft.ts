import type { Place } from "@tsumi/ui/lib/maps";
import { parseGhsToPesewas } from "@tsumi/ui/lib/money";
import type { ErrandType, StopKind } from "@tsumi/ui/lib/types";

/** Matches TSUMI_MAX_ERRAND_STOPS on the API. */
export const MAX_STOPS = 8;

/** One place on the route. `id` keeps rows stable while stops are reordered. */
export interface DraftStop {
  id: string;
  kind: StopKind;
  place: Place | null;
  note: string;
}

export const newStop = (kind: StopKind, place: Place | null = null, note = ""): DraftStop => ({
  id: crypto.randomUUID(),
  kind,
  place,
  note,
});

/** The errand being written survives reloads and the Paystack top-up redirect. */
export interface ErrandDraft {
  clientRequestId: string;
  errandType: ErrandType;
  title: string;
  description: string;
  stops: DraftStop[]; // in route order
  price: string; // GHS text as typed; parsed to pesewas on submit
}

const DRAFT_KEY = "tsumi_errand_draft";
const RESUME_KEY = "tsumi_resume_errand";
const LAST_DROPOFF_KEY = "tsumi_last_dropoff";

// Starting prices per type, in pesewas. Customers can change them.
export const SUGGESTED_PRICE_PESEWAS: Record<ErrandType, number> = {
  pickup: 2500,
  delivery: 3000,
  shopping: 4000,
  custom: 3000,
};

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private mode or storage disabled: drafts just don't persist.
  }
}

/** Stored places are JSON; older builds stored a bare address string. */
function asPlace(raw: unknown): Place | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof (parsed as Place).address === "string") return parsed as Place;
  } catch {
    // Not JSON: a typed address.
  }
  return { address: raw, coords: null };
}

export function newDraft(errandType: ErrandType): ErrandDraft {
  return {
    clientRequestId: crypto.randomUUID(),
    errandType,
    title: "",
    description: "",
    stops: [newStop("pickup"), newStop("dropoff", asPlace(read(LAST_DROPOFF_KEY)))],
    price: String(SUGGESTED_PRICE_PESEWAS[errandType] / 100),
  };
}

// Limits for a draft handed over in the URL. Address and note match the API.
const MAX_HASH_CHARS = 48_000;
const MAX_TITLE = 200;
const MAX_DESCRIPTION = 2000;
const MAX_ADDRESS = 500;
const MAX_NOTE = 255;

/**
 * A draft from the marketing site: base64url UTF-8 JSON
 * {v:1, title, description, stops:[{kind,address,lat,lng,note}], price}.
 * Anyone can craft the link, so anything unexpected rejects the whole draft.
 */
export function parseHandoff(encoded: string): ErrandDraft | null {
  const text = (value: unknown, max: number): string => {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string") throw new Error("not text");
    return value.trim().slice(0, max);
  };
  const coordinate = (value: unknown, limit: number): number | null => {
    if (value === undefined || value === null) return null;
    if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > limit) throw new Error("bad coordinate");
    return value;
  };
  try {
    if (encoded.length > MAX_HASH_CHARS) return null;
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as Record<string, unknown> | null;
    if (data?.v !== 1) return null;
    const rawStops = data.stops ?? [];
    if (!Array.isArray(rawStops) || rawStops.length > MAX_STOPS) return null;
    const stops = rawStops.map((raw: Record<string, unknown>) => {
      const { kind } = raw;
      if (kind !== "pickup" && kind !== "dropoff") throw new Error("bad kind");
      const address = text(raw.address, MAX_ADDRESS);
      const lat = coordinate(raw.lat, 90);
      const lng = coordinate(raw.lng, 180);
      const coords = lat !== null && lng !== null ? { lat, lng } : null;
      return newStop(kind, address ? { address, coords } : null, text(raw.note, MAX_NOTE));
    });
    const price = text(data.price, 12);
    const draft = newDraft("delivery");
    return {
      ...draft,
      title: text(data.title, MAX_TITLE),
      description: text(data.description, MAX_DESCRIPTION),
      stops: stops.length ? stops : draft.stops,
      price: (parseGhsToPesewas(price) ?? 0) > 0 ? price : draft.price,
    };
  } catch {
    return null;
  }
}

export const drafts = {
  load(): ErrandDraft | null {
    const raw = read(DRAFT_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as ErrandDraft & {
        pickup?: Place | null;
        dropoff?: Place | null;
        pickupAddress?: string;
        dropoffAddress?: string;
      };
      const { pickup, dropoff, pickupAddress, dropoffAddress, ...draft } = parsed;
      // A draft without stops holds one pickup and one drop-off.
      const stops =
        Array.isArray(draft.stops) && draft.stops.length
          ? draft.stops
          : [
              newStop("pickup", pickup ?? asPlace(pickupAddress)),
              newStop("dropoff", dropoff ?? asPlace(dropoffAddress)),
            ];
      return { ...draft, stops };
    } catch {
      return null;
    }
  },
  save: (draft: ErrandDraft) => write(DRAFT_KEY, JSON.stringify(draft)),
  clear: () => write(DRAFT_KEY, null),
  rememberDropoff: (place: Place | null) => place && write(LAST_DROPOFF_KEY, JSON.stringify(place)),
  markResume: () => write(RESUME_KEY, "1"),
  takeResume(): boolean {
    const resume = read(RESUME_KEY) === "1";
    write(RESUME_KEY, null);
    return resume;
  },
};
