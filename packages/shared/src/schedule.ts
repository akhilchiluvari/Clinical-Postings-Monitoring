import type { TimeWindow } from './types';

/** IST. Shift templates store local wall-clock times in this zone unless they say otherwise. */
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** A break inside a shift, as local wall-clock times "HH:MM". */
export interface LocalBreak {
  start: string;
  end: string;
  label?: string;
}

/** D11 shift template. Times are local wall-clock "HH:MM" (24-hour) in `timeZone`. */
export interface ShiftTemplate {
  id: string;
  startTime: string;
  /** May be earlier than `startTime`: the shift then ends the next day (night duty). Equal means 24 hours. */
  endTime: string;
  /** Days the shift runs, 0 = Sunday … 6 = Saturday (JS getDay / Postgres `dow`). A night shift belongs to the day it starts. */
  daysOfWeek: readonly number[];
  breaks: readonly LocalBreak[];
  /** Minutes after the start a student may still arrive without being marked late. */
  lateGraceMinutes: number;
  /** IANA time zone. Defaults to DEFAULT_TIME_ZONE. */
  timeZone?: string;
}

export type HolidayScope =
  | { kind: 'global' }
  | { kind: 'orgUnit'; orgUnitId: string }
  | { kind: 'hospital'; hospitalId: string };

export interface Holiday {
  id: string;
  /** Local date "YYYY-MM-DD". */
  date: string;
  name: string;
  scope: HolidayScope;
}

/** Approved leave for one student, whole local days, both ends inclusive. Pending/rejected leave is not passed in. */
export interface ApprovedLeave {
  id: string;
  startDate: string;
  endDate: string;
  reason?: string;
}

export interface DayScheduleInput {
  template: ShiftTemplate;
  /** Local date "YYYY-MM-DD" on which the shift would start. */
  date: string;
  holidays: readonly Holiday[];
  /** The student's approved leave. */
  leave: readonly ApprovedLeave[];
  /** The student's unit and all its ancestors (see orgUnitAncestry), for org-unit holidays. */
  orgUnitIds: readonly string[];
  /** Hospital of the posting, for hospital holidays. */
  hospitalId: string;
  /** Posting date range, both ends inclusive. Days outside it are not scheduled. */
  posting?: { startDate: string; endDate: string };
}

interface ScheduledDay {
  status: 'scheduled';
  date: string;
  timeZone: string;
  /** UTC window of the shift, epoch milliseconds. */
  shift: TimeWindow;
  /** Breaks clipped to the shift, sorted, epoch milliseconds. */
  breaks: TimeWindow[];
  /** Arriving after this instant (shift start + grace) counts as late. */
  lateAfter: number;
}

export type DaySchedule =
  | { status: 'not-scheduled'; date: string; reason: 'day-of-week' | 'outside-posting' }
  | { status: 'holiday'; date: string; holiday: Holiday }
  | { status: 'leave'; date: string; leave: ApprovedLeave }
  | ScheduledDay;

export type DayStatus = DaySchedule['status'];

interface LocalDate {
  year: number;
  month: number;
  day: number;
}

/** Parses "YYYY-MM-DD", rejecting impossible dates like 2026-02-30. */
export function parseLocalDate(date: string): LocalDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day) {
      return { year, month, day };
    }
  }
  throw new RangeError(`Invalid date "${date}", expected YYYY-MM-DD`);
}

/** Parses "HH:MM" (00:00–23:59) into minutes after midnight. */
export function parseLocalTime(time: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (match) {
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours < 24 && minutes < 60) return hours * 60 + minutes;
  }
  throw new RangeError(`Invalid time "${time}", expected HH:MM`);
}

/** 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(date: string): number {
  const { year, month, day } = parseLocalDate(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** The local date `days` after `date`. */
export function addDays(date: string, days: number): string {
  const { year, month, day } = parseLocalDate(date);
  return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Fallback when the runtime's Intl can't resolve a zone. Only zones with no daylight saving belong
 * here: India has used a fixed +05:30 with no DST since 1945.
 */
const FIXED_OFFSET_MINUTES: Readonly<Record<string, number>> = {
  'Asia/Kolkata': 330,
  'Asia/Calcutta': 330,
  UTC: 0,
  'Etc/UTC': 0,
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function intlOffsetMinutes(timeZone: string, atUtcMs: number): number | null {
  try {
    let formatter = formatters.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour12: false,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      });
      formatters.set(timeZone, formatter);
    }
    const parts = formatter.formatToParts(new Date(atUtcMs));
    const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
    const wallClockAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
    const offset = Math.round((wallClockAsUtc - Math.floor(atUtcMs / 1000) * 1000) / MINUTE_MS);
    return Number.isFinite(offset) ? offset : null;
  } catch {
    return null;
  }
}

/**
 * Offset of `timeZone` from UTC at an instant, in minutes (IST = +330). Uses Intl so zones with
 * daylight saving work; falls back to a fixed table if the runtime lacks time-zone data.
 * Throws RangeError for a zone it can't resolve.
 */
export function timeZoneOffsetMinutes(timeZone: string, atUtcMs: number): number {
  const offset = intlOffsetMinutes(timeZone, atUtcMs) ?? FIXED_OFFSET_MINUTES[timeZone];
  if (offset === undefined) throw new RangeError(`Unknown time zone "${timeZone}"`);
  return offset;
}

/**
 * Converts a local date and minutes-after-midnight in `timeZone` to epoch milliseconds.
 * In a DST gap or overlap the result follows the offset in force just after the change.
 */
export function localToUtc(date: string, minutesAfterMidnight: number, timeZone: string): number {
  const { year, month, day } = parseLocalDate(date);
  const wallClockAsUtc = Date.UTC(year, month - 1, day) + minutesAfterMidnight * MINUTE_MS;
  const firstGuess = wallClockAsUtc - timeZoneOffsetMinutes(timeZone, wallClockAsUtc) * MINUTE_MS;
  const corrected = timeZoneOffsetMinutes(timeZone, firstGuess);
  return wallClockAsUtc - corrected * MINUTE_MS;
}

/** A local start/end pair as a UTC window; an end at or before the start rolls to the next day. */
function localWindow(date: string, start: string, end: string, timeZone: string): TimeWindow {
  const startMinutes = parseLocalTime(start);
  const endMinutes = parseLocalTime(end);
  const endDate = endMinutes <= startMinutes ? addDays(date, 1) : date;
  return { start: localToUtc(date, startMinutes, timeZone), end: localToUtc(endDate, endMinutes, timeZone) };
}

/** UTC shift window and breaks for a template on a date, ignoring holidays and leave. */
export function shiftWindowFor(template: ShiftTemplate, date: string): Omit<ScheduledDay, 'status' | 'date'> {
  const timeZone = template.timeZone ?? DEFAULT_TIME_ZONE;
  const shift = localWindow(date, template.startTime, template.endTime, timeZone);
  const breaks: TimeWindow[] = [];
  // A break's wall-clock times may fall on the start date or, for night duty, the next one.
  for (const b of template.breaks) {
    for (const offset of [0, 1]) {
      const window = localWindow(addDays(date, offset), b.start, b.end, timeZone);
      const start = Math.max(window.start, shift.start);
      const end = Math.min(window.end, shift.end);
      if (end > start) breaks.push({ start, end });
    }
  }
  breaks.sort((a, b) => a.start - b.start);
  return { timeZone, shift, breaks, lateAfter: shift.start + template.lateGraceMinutes * MINUTE_MS };
}

function holidayApplies(holiday: Holiday, input: DayScheduleInput): boolean {
  if (holiday.date !== input.date) return false;
  switch (holiday.scope.kind) {
    case 'global':
      return true;
    case 'orgUnit':
      return input.orgUnitIds.includes(holiday.scope.orgUnitId);
    case 'hospital':
      return holiday.scope.hospitalId === input.hospitalId;
  }
}

/**
 * What a student's day looks like before any evidence: not scheduled, a holiday, on leave, or a
 * scheduled shift with its UTC window. Checked in that order, so a holiday on a non-working day
 * stays "not-scheduled" and leave falling on a holiday doesn't use up leave.
 * Holidays and leave are matched on the shift's start date.
 */
export function computeDaySchedule(input: DayScheduleInput): DaySchedule {
  const { date, template } = input;
  parseLocalDate(date);
  if (input.posting && (date < input.posting.startDate || date > input.posting.endDate)) {
    return { status: 'not-scheduled', date, reason: 'outside-posting' };
  }
  if (!template.daysOfWeek.includes(dayOfWeek(date))) {
    return { status: 'not-scheduled', date, reason: 'day-of-week' };
  }
  const holiday = input.holidays.find((h) => holidayApplies(h, input));
  if (holiday) return { status: 'holiday', date, holiday };
  const leave = input.leave.find((l) => l.startDate <= date && date <= l.endDate);
  if (leave) return { status: 'leave', date, leave };
  return { status: 'scheduled', date, ...shiftWindowFor(template, date) };
}
