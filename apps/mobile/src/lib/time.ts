import { DEFAULT_TIME_ZONE, localToUtc, parseLocalTime, timeZoneOffsetMinutes } from '@cpm/shared';

/**
 * Display helpers. Timestamps travel as UTC ISO strings and are shown in IST (D16).
 * Formatting is done by hand from the zone offset so it doesn't depend on Hermes' Intl locale data.
 */

const MINUTE_MS = 60_000;

function shifted(ms: number, timeZone = DEFAULT_TIME_ZONE): Date {
  return new Date(ms + timeZoneOffsetMinutes(timeZone, ms) * MINUTE_MS);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date "YYYY-MM-DD" in IST. */
export function localDate(ms: number = Date.now()): string {
  return shifted(ms).toISOString().slice(0, 10);
}

/** "08:05" in IST. */
export function formatTime(value: string | number): string {
  const d = shifted(typeof value === 'number' ? value : Date.parse(value));
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Sun 6 Dec 2026" for a local date "YYYY-MM-DD". */
export function formatLocalDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** IST wall-clock date + "HH:MM" → UTC ISO string. Throws RangeError on malformed input. */
export function localToIso(date: string, time: string): string {
  return new Date(localToUtc(date, parseLocalTime(time), DEFAULT_TIME_ZONE)).toISOString();
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / MINUTE_MS));
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
