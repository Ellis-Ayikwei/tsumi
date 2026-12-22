/** GET /stats/. Already rounded down by the API; null means too small to publish. */
export interface PublicStats {
  completed_errands: number | null;
  active_runners: number | null;
  earned_by_runners_pesewas: number | null;
  // Hundredths of a star: 480 means 4.8.
  avg_rating_centi: number | null;
  cities: string[];
  as_of: string;
}

/** Null when the API is unset, slow or down, so pages leave the figures out instead of failing. */
export async function getPublicStats(): Promise<PublicStats | null> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/tsumi/api/v1/stats/`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
