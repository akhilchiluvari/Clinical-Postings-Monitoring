/**
 * Time helpers. Timestamps are stored in UTC (ISO 8601) and shown in IST (D16).
 * Calendar dates and shift times are IST wall-clock values.
 */
import type { IsoDate } from '../data/types';

export const IST_TIME_ZONE = 'Asia/Kolkata';

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const isoDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's date in IST as `YYYY-MM-DD`. */
export function todayIst(now: Date = new Date()): IsoDate {
  return isoDateFormatter.format(now);
}

/** Adds whole days to a `YYYY-MM-DD` date (calendar arithmetic, no time zone involved). */
export function addDays(date: IsoDate, days: number): IsoDate {
  const [y, m, d] = date.split('-').map(Number);
  const utc = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

/** Formats a `YYYY-MM-DD` date for display, e.g. "05 Dec 2026". */
export function formatIsoDate(date: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number);
  // Noon UTC is the same calendar day in IST.
  return dateFormatter.format(new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 6, 30)));
}

/** Formats a UTC ISO timestamp in IST. */
export function formatTimestampIst(iso: string): string {
  return `${dateTimeFormatter.format(new Date(iso))} IST`;
}

export function formatNowIst(now: Date = new Date()): string {
  return formatTimestampIst(now.toISOString());
}

/** `HH:mm` → minutes since midnight. */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** `HH:mm` → "9:00 AM". */
export function formatTimeOfDay(time: string): string {
  const minutes = timeToMinutes(time);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
