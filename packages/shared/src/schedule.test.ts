import { describe, expect, it } from 'vitest';
import {
  addDays,
  computeDaySchedule,
  dayOfWeek,
  localToUtc,
  parseLocalDate,
  parseLocalTime,
  timeZoneOffsetMinutes,
  type DayScheduleInput,
  type ShiftTemplate,
} from './schedule';

const iso = (ms: number) => new Date(ms).toISOString();

// Placeholder shift times for tests only; real ones are configured by the admin.
const dayShift: ShiftTemplate = {
  id: 'day',
  startTime: '08:00',
  endTime: '16:00',
  daysOfWeek: [1, 2, 3, 4, 5, 6],
  breaks: [{ start: '13:00', end: '14:00', label: 'Lunch' }],
  lateGraceMinutes: 15,
};

const nightShift: ShiftTemplate = {
  id: 'night',
  startTime: '20:00',
  endTime: '08:00',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  breaks: [
    { start: '23:30', end: '00:30' },
    { start: '03:00', end: '03:15' },
  ],
  lateGraceMinutes: 10,
};

const base: DayScheduleInput = {
  template: dayShift,
  date: '2026-12-07', // a Monday
  holidays: [],
  leave: [],
  orgUnitIds: ['batch', 'program', 'uni'],
  hospitalId: 'hosp-1',
};

describe('date and time helpers', () => {
  it('parses and validates dates and times', () => {
    expect(parseLocalDate('2026-12-07')).toEqual({ year: 2026, month: 12, day: 7 });
    expect(() => parseLocalDate('2026-02-30')).toThrow(RangeError);
    expect(() => parseLocalDate('7/12/2026')).toThrow(RangeError);
    expect(parseLocalTime('20:30')).toBe(1230);
    expect(() => parseLocalTime('24:00')).toThrow(RangeError);
    expect(() => parseLocalTime('8:00')).toThrow(RangeError);
  });

  it('knows weekdays and rolls over month and year ends', () => {
    expect(dayOfWeek('2026-12-07')).toBe(1);
    expect(dayOfWeek('2026-12-06')).toBe(0);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('takes the offset from the time zone, not a constant', () => {
    expect(timeZoneOffsetMinutes('Asia/Kolkata', Date.UTC(2026, 6, 1))).toBe(330);
    expect(timeZoneOffsetMinutes('UTC', Date.UTC(2026, 6, 1))).toBe(0);
    // A zone with daylight saving proves the offset is looked up per instant.
    expect(timeZoneOffsetMinutes('Europe/London', Date.UTC(2026, 0, 15))).toBe(0);
    expect(timeZoneOffsetMinutes('Europe/London', Date.UTC(2026, 6, 15))).toBe(60);
    expect(() => timeZoneOffsetMinutes('Not/AZone', 0)).toThrow(RangeError);
  });

  it('converts local wall-clock time to UTC', () => {
    expect(iso(localToUtc('2026-12-07', 8 * 60, 'Asia/Kolkata'))).toBe('2026-12-07T02:30:00.000Z');
    expect(iso(localToUtc('2026-12-07', 2 * 60, 'Asia/Kolkata'))).toBe('2026-12-06T20:30:00.000Z');
    expect(iso(localToUtc('2026-07-01', 9 * 60, 'Europe/London'))).toBe('2026-07-01T08:00:00.000Z');
  });
});

describe('computeDaySchedule', () => {
  it('computes the UTC shift window, breaks and late cut-off in IST by default', () => {
    const day = computeDaySchedule(base);
    if (day.status !== 'scheduled') throw new Error(`expected scheduled, got ${day.status}`);
    expect(day.timeZone).toBe('Asia/Kolkata');
    expect(iso(day.shift.start)).toBe('2026-12-07T02:30:00.000Z');
    expect(iso(day.shift.end)).toBe('2026-12-07T10:30:00.000Z');
    expect(day.breaks.map((b) => [iso(b.start), iso(b.end)])).toEqual([
      ['2026-12-07T07:30:00.000Z', '2026-12-07T08:30:00.000Z'],
    ]);
    expect(iso(day.lateAfter)).toBe('2026-12-07T02:45:00.000Z');
  });

  it('runs a night shift into the next day, with breaks on either side of midnight', () => {
    const day = computeDaySchedule({ ...base, template: nightShift });
    if (day.status !== 'scheduled') throw new Error(`expected scheduled, got ${day.status}`);
    expect(iso(day.shift.start)).toBe('2026-12-07T14:30:00.000Z'); // 20:00 IST Monday
    expect(iso(day.shift.end)).toBe('2026-12-08T02:30:00.000Z'); // 08:00 IST Tuesday
    expect(day.breaks.map((b) => [iso(b.start), iso(b.end)])).toEqual([
      ['2026-12-07T18:00:00.000Z', '2026-12-07T19:00:00.000Z'], // 23:30–00:30 IST
      ['2026-12-07T21:30:00.000Z', '2026-12-07T21:45:00.000Z'], // 03:00–03:15 IST Tuesday
    ]);
  });

  it('treats equal start and end as a 24-hour duty', () => {
    const day = computeDaySchedule({ ...base, template: { ...dayShift, endTime: '08:00', breaks: [] } });
    if (day.status !== 'scheduled') throw new Error(`expected scheduled, got ${day.status}`);
    expect(day.shift.end - day.shift.start).toBe(24 * 3_600_000);
  });

  it('honours a non-default time zone on the template', () => {
    const day = computeDaySchedule({ ...base, template: { ...dayShift, timeZone: 'UTC' } });
    if (day.status !== 'scheduled') throw new Error(`expected scheduled, got ${day.status}`);
    expect(iso(day.shift.start)).toBe('2026-12-07T08:00:00.000Z');
  });

  it('is not scheduled on days the template does not run', () => {
    expect(computeDaySchedule({ ...base, date: '2026-12-06' })).toEqual({
      status: 'not-scheduled',
      date: '2026-12-06',
      reason: 'day-of-week',
    });
  });

  it('is not scheduled outside the posting dates', () => {
    const posting = { startDate: '2026-12-08', endDate: '2026-12-31' };
    expect(computeDaySchedule({ ...base, posting })).toMatchObject({ status: 'not-scheduled', reason: 'outside-posting' });
    expect(computeDaySchedule({ ...base, posting, date: '2026-12-08' }).status).toBe('scheduled');
    expect(computeDaySchedule({ ...base, posting, date: '2026-12-31' }).status).toBe('scheduled');
  });

  it('applies global, own-hospital and own-org-unit holidays', () => {
    const global = { id: 'h1', date: '2026-12-07', name: 'Holiday', scope: { kind: 'global' } } as const;
    const hospital = { id: 'h2', date: '2026-12-07', name: 'Hospital day', scope: { kind: 'hospital', hospitalId: 'hosp-1' } } as const;
    const program = { id: 'h3', date: '2026-12-07', name: 'Program break', scope: { kind: 'orgUnit', orgUnitId: 'program' } } as const;
    for (const holiday of [global, hospital, program]) {
      expect(computeDaySchedule({ ...base, holidays: [holiday] })).toMatchObject({ status: 'holiday', holiday: { id: holiday.id } });
    }
  });

  it('ignores holidays for another hospital, another org unit or another date', () => {
    const day = computeDaySchedule({
      ...base,
      holidays: [
        { id: 'h1', date: '2026-12-07', name: 'Other hospital', scope: { kind: 'hospital', hospitalId: 'hosp-2' } },
        { id: 'h2', date: '2026-12-07', name: 'Other batch', scope: { kind: 'orgUnit', orgUnitId: 'other-batch' } },
        { id: 'h3', date: '2026-12-08', name: 'Tomorrow', scope: { kind: 'global' } },
      ],
    });
    expect(day.status).toBe('scheduled');
  });

  it('marks approved leave, inclusive of both ends', () => {
    const leave = [{ id: 'l1', startDate: '2026-12-05', endDate: '2026-12-07' }];
    expect(computeDaySchedule({ ...base, leave })).toMatchObject({ status: 'leave', leave: { id: 'l1' } });
    expect(computeDaySchedule({ ...base, leave, date: '2026-12-08' }).status).toBe('scheduled');
  });

  it('lets a holiday win over leave, and a day off win over both', () => {
    const holidays = [{ id: 'h1', date: '2026-12-07', name: 'Holiday', scope: { kind: 'global' } } as const];
    const leave = [{ id: 'l1', startDate: '2026-12-01', endDate: '2026-12-10' }];
    expect(computeDaySchedule({ ...base, holidays, leave }).status).toBe('holiday');
    expect(computeDaySchedule({ ...base, holidays, leave, date: '2026-12-06' }).status).toBe('not-scheduled');
  });

  it('matches a night shift’s holiday on the date it starts', () => {
    const holidays = [{ id: 'h1', date: '2026-12-08', name: 'Tuesday holiday', scope: { kind: 'global' } } as const];
    expect(computeDaySchedule({ ...base, template: nightShift, holidays }).status).toBe('scheduled');
    expect(computeDaySchedule({ ...base, template: nightShift, holidays, date: '2026-12-08' }).status).toBe('holiday');
  });
});
