/** GET /stats/. Totals are already rounded down by the API; null means too small to publish. */
export interface PublicStats {
  // Tsumi's fee: 1500 is 15%. Missing from an API that is older than this site.
  commission_bps?: number;
  completed_errands: number | null;
  active_runners: number | null;
  earned_by_runners_pesewas: number | null;
  // Hundredths of a star: 480 means 4.8.
  avg_rating_centi: number | null;
  cities: string[];
  as_of: string;
}

// Cloudflare renders these pages on every visit, so each server process keeps the last answer
// for five minutes. A new fee can take that long to show, plus the hour a cached page lives.
let last: { stats: PublicStats | null; until: number } = { stats: null, until: 0 };

/** Null when the API is unset, slow or down, so pages leave the figures out instead of failing. */
export async function getPublicStats(): Promise<PublicStats | null> {
  if (Date.now() < last.until) return last.stats;
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/tsumi/api/v1/stats/`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    last = { stats: await res.json(), until: Date.now() + 5 * 60_000 };
  } catch {
    // Keeps the figures it had, and leaves the API alone for a minute so no other visitor waits for it.
    last = { ...last, until: Date.now() + 60_000 };
  }
  return last.stats;
}
