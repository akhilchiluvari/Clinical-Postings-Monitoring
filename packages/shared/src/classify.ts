/** One step of an admin-defined attendance scale, e.g. "Full day from 80%". */
export interface AttendanceBand {
  label: string;
  /** Lowest percentage (inclusive) that earns this band. */
  minPercent: number;
  /** Days of attendance credited, e.g. 1 for full day, 0.5 for half day, 0 for absent. */
  credit: number;
}

/**
 * Picks the highest band the percentage reaches. Bands may be given in any order.
 * Returns null when the percentage reaches none of them or is unknown.
 */
export function classifyDay(
  percentInside: number | null,
  bands: readonly AttendanceBand[],
): AttendanceBand | null {
  if (percentInside === null) return null;
  const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
  return sorted.find((band) => percentInside >= band.minPercent) ?? null;
}
