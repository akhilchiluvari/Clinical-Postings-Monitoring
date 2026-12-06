import { timeZoneOffsetMinutes } from '@cpm/shared';

/** Local calendar date "YYYY-MM-DD" of an instant in an IANA zone. */
export function localDate(atMs: number, timeZone: string): string {
  return new Date(atMs + timeZoneOffsetMinutes(timeZone, atMs) * 60_000).toISOString().slice(0, 10);
}

export function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** Normalises any ISO date-time to the canonical `toISOString()` form (ms precision, Z). */
export function canonicalIso(value: string): string {
  return new Date(Date.parse(value)).toISOString();
}
