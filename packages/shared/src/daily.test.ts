import { describe, expect, it } from 'vitest';
import { computeDailyAttendance, type DailyAttendanceInput, type VerificationCheck } from './daily';
import type { ApprovedException, ExceptionType } from './exceptions';
import type { AttendancePolicy, PolicySnapshot } from './policy';
import { computeDaySchedule, type DaySchedule, type ShiftTemplate } from './schedule';
import type { LatLng, PresenceSample, Site, TimeWindow } from './types';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 7, 2, 30); // 08:00 IST, Monday 2026-12-07
const centre: LatLng = { latitude: 17.62, longitude: 78.08 };
const far: LatLng = { latitude: 17.63, longitude: 78.08 }; // ~1.1 km away
const campCentre: LatLng = { latitude: 17.7, longitude: 78.08 };
const site: Site = { boundary: { kind: 'circle', center: centre, radiusMeters: 100 }, maxAccuracyMarginMeters: 50 };
const campSite: Site = { boundary: { kind: 'circle', center: campCentre, radiusMeters: 100 }, maxAccuracyMarginMeters: 50 };

const sample = (minute: number, position: LatLng, mocked = false): PresenceSample => ({
  at: T0 + minute * MIN,
  position,
  accuracyMeters: 10,
  mocked,
});

/** Readings every `step` minutes from `from` to `to` (exclusive), relative to T0. */
const every = (from: number, to: number, position: LatLng, step = 5, mocked = false) =>
  Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => sample(from + i * step, position, mocked));

const window = (from: number, to: number): TimeWindow => ({ start: T0 + from * MIN, end: T0 + to * MIN });

// Placeholder rule (≥80% full, ≥75% half) as in the client's example; the real one is admin-configured.
const policy: AttendancePolicy = {
  id: 'policy-1',
  name: 'Test policy',
  bands: [
    { label: 'Full day', minPercent: 80, credit: 1 },
    { label: 'Half day', minPercent: 75, credit: 0.5 },
    { label: 'Absent', minPercent: 0, credit: 0 },
  ],
  selfieChecksPerShift: 0,
  responseWindowMinutes: 10,
  qrRequired: false,
  maxGapMinutes: 10,
  unknownCountsAs: 'absent',
};

const snapshot = (overrides: Partial<AttendancePolicy> = {}): PolicySnapshot => ({
  policy: { ...policy, ...overrides },
  source: { assignmentId: 'a-1', level: 'orgUnit', targetId: 'batch', ancestorDistance: 0, priority: 0 },
});

/** A 100-minute shift from T0 with a 15-minute grace period. */
const scheduled = (breaks: TimeWindow[] = []): DaySchedule => ({
  status: 'scheduled',
  date: '2026-12-07',
  timeZone: 'Asia/Kolkata',
  shift: window(0, 100),
  breaks,
  lateAfter: T0 + 15 * MIN,
});

const input = (extra: Partial<DailyAttendanceInput> = {}): DailyAttendanceInput => ({
  schedule: scheduled(),
  policy: snapshot(),
  site,
  samples: every(0, 100, centre),
  ...extra,
});

const exceptionTypes: ExceptionType[] = [
  { id: 'errand', name: 'Official errand', countsAsExcused: true, usesAlternateSite: false },
  { id: 'outreach', name: 'Outreach camp', countsAsExcused: false, usesAlternateSite: true },
];

describe('computeDailyAttendance: scoring', () => {
  it('gives a full day to a student who stays all shift', () => {
    const result = computeDailyAttendance(input());
    expect(result).toMatchObject({
      date: '2026-12-07',
      status: 'present',
      percentInside: 100,
      insideSeconds: 6000,
      outsideSeconds: 0,
      unknownSeconds: 0,
      scheduledSeconds: 6000,
      credit: 1,
      flags: [],
      needsReview: false,
      override: null,
      computed: null,
    });
    expect(result.band?.label).toBe('Full day');
    expect(result.policySnapshot.policy.id).toBe('policy-1');
    expect(result.shift).toEqual(window(0, 100));
  });

  it('gives a full day at exactly 80%', () => {
    const result = computeDailyAttendance(input({ samples: [...every(0, 80, centre), ...every(80, 100, far)] }));
    expect(result.percentInside).toBe(80);
    expect(result.band?.label).toBe('Full day');
    expect(result.outsideSeconds).toBe(1200);
  });

  it('gives a half day at exactly 75%', () => {
    const result = computeDailyAttendance(input({ samples: [...every(0, 75, centre), ...every(75, 100, far)] }));
    expect(result.percentInside).toBe(75);
    expect(result).toMatchObject({ status: 'partial', credit: 0.5 });
    expect(result.band?.label).toBe('Half day');
  });

  it('marks absent just below the lowest paying band', () => {
    const result = computeDailyAttendance(input({ samples: [...every(0, 74, centre, 1), ...every(74, 100, far, 1)] }));
    expect(result.percentInside).toBe(74);
    expect(result).toMatchObject({ status: 'absent', credit: 0 });
  });

  it('counts a day reaching no band as absent', () => {
    const result = computeDailyAttendance(
      input({ policy: snapshot({ bands: [{ label: 'Full day', minPercent: 80, credit: 1 }] }), samples: every(0, 100, far) }),
    );
    expect(result).toMatchObject({ status: 'absent', credit: 0, band: null });
  });

  it('flags borderline days for review when the policy sets a margin', () => {
    const samples = [...every(0, 79, centre, 1), ...every(79, 100, far, 1)];
    const result = computeDailyAttendance(input({ samples, policy: snapshot({ reviewMarginPercent: 2 }) }));
    expect(result.band?.label).toBe('Half day');
    expect(result.flags).toContain('borderline');
    expect(result.needsReview).toBe(true);
    expect(computeDailyAttendance(input({ samples })).flags).not.toContain('borderline');
  });

  it('excludes breaks and reports them in seconds', () => {
    const samples = [...every(0, 50, centre), ...every(50, 80, far), ...every(80, 100, centre)];
    const result = computeDailyAttendance(input({ schedule: scheduled([window(50, 80)]), samples }));
    expect(result).toMatchObject({ breakSeconds: 1800, scheduledSeconds: 4200, percentInside: 100, status: 'present' });
  });
});

describe('computeDailyAttendance: days without a shift', () => {
  const holiday: DaySchedule = {
    status: 'holiday',
    date: '2026-12-07',
    holiday: { id: 'h1', date: '2026-12-07', name: 'Holiday', scope: { kind: 'global' } },
  };
  const leave: DaySchedule = { status: 'leave', date: '2026-12-07', leave: { id: 'l1', startDate: '2026-12-07', endDate: '2026-12-07' } };
  const off: DaySchedule = { status: 'not-scheduled', date: '2026-12-06', reason: 'day-of-week' };

  it.each([
    ['holiday', holiday],
    ['leave', leave],
    ['not-scheduled', off],
  ] as const)('reports %s with no credit and ignores any evidence', (status, schedule) => {
    const checks: VerificationCheck[] = [{ id: 'c', kind: 'selfie', issuedAt: T0, respondedAt: null, passed: false }];
    const result = computeDailyAttendance(input({ schedule, samples: every(0, 100, far, 5, true), checks }));
    expect(result).toMatchObject({
      status,
      percentInside: null,
      insideSeconds: 0,
      scheduledSeconds: 0,
      band: null,
      credit: null,
      flags: [],
      needsReview: false,
      shift: null,
    });
    expect(result.policySnapshot.policy.id).toBe('policy-1');
  });
});

describe('computeDailyAttendance: missing data', () => {
  it('scores an all-unknown day as absent under the strict rule, and flags it', () => {
    const result = computeDailyAttendance(input({ samples: [] }));
    expect(result).toMatchObject({ status: 'absent', percentInside: 0, unknownSeconds: 6000, credit: 0, needsReview: true });
    expect(result.flags).toEqual(['no-data']);
  });

  it('cannot judge an all-unknown day when unknown time is excluded', () => {
    const result = computeDailyAttendance(input({ samples: [], policy: snapshot({ unknownCountsAs: 'excluded' }) }));
    expect(result).toMatchObject({ status: 'insufficient-data', percentInside: null, credit: null, band: null, needsReview: true });
    expect(result.flags).toEqual(['no-data', 'insufficient-data']);
  });

  it('flags a data gap longer than the policy allows', () => {
    // Last reading at 25 vouches until 35; nothing until 60, so 25 minutes are unknown.
    const result = computeDailyAttendance(input({ samples: [...every(0, 30, centre), ...every(60, 100, centre)] }));
    expect(result.longestGapSeconds).toBe(1500);
    expect(result.flags).toContain('data-gap');
    expect(result.needsReview).toBe(true);
  });

  it('tolerates a gap within the policy limit', () => {
    // Last reading at 25 vouches until 35; next at 40: 5 minutes unknown.
    const result = computeDailyAttendance(input({ samples: [...every(0, 30, centre), ...every(40, 100, centre)] }));
    expect(result.unknownSeconds).toBe(300);
    expect(result.flags).toEqual([]);
  });
});

describe('computeDailyAttendance: verification', () => {
  const check = (id: string, kind: 'selfie' | 'qr', issuedMinute: number, respondedAfter: number | null, passed: boolean): VerificationCheck => ({
    id,
    kind,
    issuedAt: T0 + issuedMinute * MIN,
    respondedAt: respondedAfter === null ? null : T0 + (issuedMinute + respondedAfter) * MIN,
    passed,
  });

  it('raises no flag for checks passed in time', () => {
    const result = computeDailyAttendance(input({ checks: [check('1', 'selfie', 10, 2, true), check('2', 'selfie', 60, 10, true)] }));
    expect(result.flags).toEqual([]);
  });

  it('flags failed, late and unanswered checks but keeps the band', () => {
    const result = computeDailyAttendance(
      input({
        checks: [check('1', 'selfie', 10, 1, false), check('2', 'qr', 30, 11, true), check('3', 'selfie', 60, null, true)],
      }),
    );
    expect(result.flags).toEqual(['selfie-failed', 'qr-missed', 'selfie-missed']);
    expect(result).toMatchObject({ status: 'present', credit: 1, needsReview: true });
  });

  it('ignores checks issued during breaks, excused time or outside the shift', () => {
    const result = computeDailyAttendance(
      input({
        schedule: scheduled([window(40, 50)]),
        exceptions: [{ id: 'e1', typeId: 'errand', window: window(70, 80) }],
        exceptionTypes,
        checks: [check('1', 'selfie', 45, null, false), check('2', 'selfie', 75, null, false), check('3', 'selfie', 120, null, false)],
      }),
    );
    expect(result.flags).toEqual([]);
  });

  it('notes when fewer selfie checks ran than the policy asks for, without forcing review', () => {
    const result = computeDailyAttendance(input({ policy: snapshot({ selfieChecksPerShift: 3 }), checks: [check('1', 'selfie', 10, 1, true)] }));
    expect(result.flags).toEqual(['selfie-checks-incomplete']);
    expect(result.needsReview).toBe(false);
  });

  it('flags a missing QR scan when the policy requires one', () => {
    expect(computeDailyAttendance(input({ policy: snapshot({ qrRequired: true }) })).flags).toEqual(['qr-missing']);
    const scanned = computeDailyAttendance(input({ policy: snapshot({ qrRequired: true }), checks: [check('1', 'qr', 10, 1, true)] }));
    expect(scanned.flags).toEqual([]);
  });

  it('flags mock locations and never counts them as inside', () => {
    const result = computeDailyAttendance(input({ samples: [...every(0, 50, centre), ...every(50, 100, centre, 5, true)] }));
    expect(result).toMatchObject({ insideSeconds: 3000, suspectSeconds: 3000, percentInside: 50, status: 'absent', needsReview: true });
    expect(result.flags).toContain('mock-location');
  });

  it('notes a late arrival without forcing review', () => {
    const result = computeDailyAttendance(input({ samples: [...every(0, 20, far), ...every(20, 100, centre)] }));
    expect(result.firstInsideAt).toBe(T0 + 20 * MIN);
    expect(result.flags).toEqual(['late-arrival']);
    expect(result).toMatchObject({ status: 'present', needsReview: false });
  });
});

describe('computeDailyAttendance: exceptions', () => {
  it('excuses part of the shift covered by an approved exception', () => {
    // Away on an official errand from minute 60; without the exception that is 60%.
    const samples = [...every(0, 60, centre), ...every(60, 100, far)];
    expect(computeDailyAttendance(input({ samples })).percentInside).toBe(60);
    const result = computeDailyAttendance(
      input({ samples, exceptions: [{ id: 'e1', typeId: 'errand', window: window(60, 200) }], exceptionTypes }),
    );
    expect(result).toMatchObject({ excusedSeconds: 2400, scheduledSeconds: 3600, percentInside: 100, status: 'present', flags: [] });
  });

  it('judges an outreach camp against the camp boundary', () => {
    const samples = [...every(0, 30, centre), ...every(30, 100, campCentre)];
    const exceptions: ApprovedException[] = [{ id: 'e1', typeId: 'outreach', window: window(30, 100), alternateSite: campSite }];
    const result = computeDailyAttendance(input({ samples, exceptions, exceptionTypes }));
    expect(result).toMatchObject({ percentInside: 100, excusedSeconds: 0, status: 'present' });
  });

  it('marks a fully excused shift as excused with no credit', () => {
    const result = computeDailyAttendance(
      input({ samples: [], exceptions: [{ id: 'e1', typeId: 'errand', window: window(-10, 110) }], exceptionTypes }),
    );
    expect(result).toMatchObject({ status: 'excused', credit: null, band: null, percentInside: null, scheduledSeconds: 0, excusedSeconds: 6000 });
    expect(result.needsReview).toBe(false);
  });

  it('sends a day to review when an exception could not be applied', () => {
    const result = computeDailyAttendance(
      input({ exceptions: [{ id: 'e1', typeId: 'outreach', window: window(30, 60) }], exceptionTypes }),
    );
    expect(result.flags).toEqual(['exception-ignored']);
    expect(result.needsReview).toBe(true);
  });

  it('does not call a student late when the start of the shift was excused', () => {
    const samples = [...every(0, 30, far), ...every(30, 100, centre)];
    const result = computeDailyAttendance(
      input({ samples, exceptions: [{ id: 'e1', typeId: 'errand', window: window(0, 30) }], exceptionTypes }),
    );
    expect(result.flags).not.toContain('late-arrival');
    expect(result.percentInside).toBe(100);
  });
});

describe('computeDailyAttendance: manual override', () => {
  const override = {
    status: 'present' as const,
    credit: 1,
    bandLabel: 'Full day',
    reason: 'Phone battery died; ward sister confirmed attendance',
    setBy: 'admin-1',
    setAt: '2026-12-08T05:00:00Z',
  };

  it('wins over the computed result but keeps the evidence for audit', () => {
    const result = computeDailyAttendance(input({ samples: [], override }));
    expect(result).toMatchObject({ status: 'present', credit: 1, needsReview: false, unknownSeconds: 6000, percentInside: 0 });
    expect(result.band?.label).toBe('Full day');
    expect(result.flags).toEqual(['no-data', 'overridden']);
    expect(result.override).toEqual(override);
    expect(result.computed).toEqual({ status: 'absent', band: { label: 'Absent', minPercent: 0, credit: 0 }, credit: 0, needsReview: true });
  });

  it('can override a day without a shift, and leaves the band empty when no label is given', () => {
    const holiday: DaySchedule = {
      status: 'holiday',
      date: '2026-12-07',
      holiday: { id: 'h1', date: '2026-12-07', name: 'Holiday', scope: { kind: 'global' } },
    };
    const result = computeDailyAttendance(
      input({ schedule: holiday, override: { status: 'absent', credit: 0, reason: 'Made-up day missed', setBy: 'admin-1', setAt: '2026-12-08T05:00:00Z' } }),
    );
    expect(result).toMatchObject({ status: 'absent', credit: 0, band: null });
    expect(result.computed?.status).toBe('holiday');
  });
});

describe('computeDailyAttendance: night shift', () => {
  const night: ShiftTemplate = {
    id: 'night',
    startTime: '20:00',
    endTime: '08:00',
    daysOfWeek: [1],
    breaks: [{ start: '00:00', end: '00:30' }],
    lateGraceMinutes: 10,
  };

  it('scores a shift that crosses midnight from samples on both dates', () => {
    const schedule = computeDaySchedule({ template: night, date: '2026-12-07', holidays: [], leave: [], orgUnitIds: [], hospitalId: 'h' });
    if (schedule.status !== 'scheduled') throw new Error('expected scheduled');
    const start = schedule.shift.start;
    const samples: PresenceSample[] = Array.from({ length: 12 * 12 }, (_, i) => ({
      at: start + i * 5 * MIN,
      position: i < 12 * 11 ? centre : far, // leaves for the last hour (07:00–08:00 IST)
      accuracyMeters: 10,
      mocked: false,
    }));
    const result = computeDailyAttendance({ schedule, policy: snapshot(), site, samples });
    expect(result.shift).toEqual({ start: Date.UTC(2026, 11, 7, 14, 30), end: Date.UTC(2026, 11, 8, 2, 30) });
    expect(result).toMatchObject({ breakSeconds: 1800, scheduledSeconds: 41_400, insideSeconds: 37_800, outsideSeconds: 3600 });
    expect(result.percentInside).toBeCloseTo((37_800 / 41_400) * 100, 10);
    expect(result).toMatchObject({ status: 'present', credit: 1 });
  });
});
