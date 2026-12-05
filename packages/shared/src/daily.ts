import { classifyDay, type AttendanceBand } from './classify';
import { computeDwell } from './dwell';
import { applyExceptions, type ApprovedException, type ExceptionType } from './exceptions';
import { isWithinAny, overlapMs } from './intervals';
import type { PolicySnapshot } from './policy';
import type { DaySchedule } from './schedule';
import type { PresenceSample, Site, TimeWindow } from './types';

const MINUTE_MS = 60_000;

/** One random selfie or ward-QR check (D13). The server judges the response before this runs. */
export interface VerificationCheck {
  id: string;
  kind: 'selfie' | 'qr';
  /** When the prompt was issued, epoch milliseconds (server time). */
  issuedAt: number;
  /** When the student answered, or null if they never did. */
  respondedAt: number | null;
  /** Server verdict on the answer: face match above threshold, or a valid QR code. Ignored when unanswered. */
  passed: boolean;
}

export type DailyStatus =
  | 'not-scheduled'
  | 'holiday'
  | 'leave'
  /** Scheduled, but every minute of it was break or excused. */
  | 'excused'
  /** Band credit ≥ 1. */
  | 'present'
  /** Band credit between 0 and 1. */
  | 'partial'
  /** Band credit 0, or no band reached. */
  | 'absent'
  /** No judged time at all (every minute unknown with unknown time excluded). */
  | 'insufficient-data';

export type AttendanceFlag =
  | 'mock-location'
  | 'data-gap'
  | 'no-data'
  | 'insufficient-data'
  | 'selfie-missed'
  | 'selfie-failed'
  | 'selfie-checks-incomplete'
  | 'qr-missed'
  | 'qr-failed'
  | 'qr-missing'
  | 'borderline'
  | 'late-arrival'
  | 'exception-ignored'
  | 'overridden';

/** Flags that send a day to the review queue (D13). The rest are informational. */
export const REVIEW_FLAGS: ReadonlySet<AttendanceFlag> = new Set<AttendanceFlag>([
  'mock-location',
  'data-gap',
  'no-data',
  'insufficient-data',
  'selfie-missed',
  'selfie-failed',
  'qr-missed',
  'qr-failed',
  'qr-missing',
  'borderline',
  'exception-ignored',
]);

/** An admin's hand-set result for a day (D11). The reason is mandatory; the database enforces it. */
export interface ManualOverride {
  status: DailyStatus;
  credit: number | null;
  /** Label of the policy band to report, if any. */
  bandLabel?: string;
  reason: string;
  setBy: string;
  /** ISO 8601 UTC. */
  setAt: string;
}

export interface DailyAttendanceInput {
  /** From computeDaySchedule. */
  schedule: DaySchedule;
  /** From resolvePolicy, or the snapshot stored with the day when recomputing. */
  policy: PolicySnapshot;
  /** The posting's site. */
  site: Site;
  samples: readonly PresenceSample[];
  checks?: readonly VerificationCheck[];
  exceptions?: readonly ApprovedException[];
  exceptionTypes?: readonly ExceptionType[];
  override?: ManualOverride | null;
}

/** The result as computed from evidence, kept for audit when an override replaces it. */
export interface ComputedOutcome {
  status: DailyStatus;
  band: AttendanceBand | null;
  credit: number | null;
  needsReview: boolean;
}

/** One daily_attendance row (D12). Durations in seconds (D16). */
export interface DailyAttendance {
  date: string;
  status: DailyStatus;
  percentInside: number | null;
  insideSeconds: number;
  outsideSeconds: number;
  unknownSeconds: number;
  /** Time covered by mock-location readings; counted as neither inside nor outside. */
  suspectSeconds: number;
  breakSeconds: number;
  excusedSeconds: number;
  /** Shift length minus breaks and excused time. */
  scheduledSeconds: number;
  longestGapSeconds: number;
  /** UTC shift window, epoch milliseconds; null when no shift ran. */
  shift: TimeWindow | null;
  firstInsideAt: number | null;
  band: AttendanceBand | null;
  /** Days credited; null when the day isn't a working day (holiday, leave, excused, no data). */
  credit: number | null;
  flags: AttendanceFlag[];
  needsReview: boolean;
  policySnapshot: PolicySnapshot;
  override: ManualOverride | null;
  /** Evidence-based result before the override; null when there is no override. */
  computed: ComputedOutcome | null;
}

const toSeconds = (ms: number) => Math.round(ms / 1000);

function statusForCredit(credit: number): DailyStatus {
  if (credit >= 1) return 'present';
  if (credit > 0) return 'partial';
  return 'absent';
}

function isBorderline(percent: number, bands: readonly AttendanceBand[], margin: number): boolean {
  if (!(margin > 0)) return false;
  return bands.some((b) => percent < b.minPercent && percent >= b.minPercent - margin);
}

function checkFlags(
  checks: readonly VerificationCheck[],
  responseWindowMs: number,
  policy: PolicySnapshot['policy'],
): AttendanceFlag[] {
  const flags: AttendanceFlag[] = [];
  for (const check of checks) {
    const answeredInTime = check.respondedAt !== null && check.respondedAt - check.issuedAt <= responseWindowMs;
    if (!answeredInTime) flags.push(`${check.kind}-missed`);
    else if (!check.passed) flags.push(`${check.kind}-failed`);
  }
  if (checks.filter((c) => c.kind === 'selfie').length < policy.selfieChecksPerShift) flags.push('selfie-checks-incomplete');
  if (policy.qrRequired && !checks.some((c) => c.kind === 'qr')) flags.push('qr-missing');
  return flags;
}

function emptyResult(input: DailyAttendanceInput, status: DailyStatus): DailyAttendance {
  return {
    date: input.schedule.date,
    status,
    percentInside: null,
    insideSeconds: 0,
    outsideSeconds: 0,
    unknownSeconds: 0,
    suspectSeconds: 0,
    breakSeconds: 0,
    excusedSeconds: 0,
    scheduledSeconds: 0,
    longestGapSeconds: 0,
    shift: null,
    firstInsideAt: null,
    band: null,
    credit: null,
    flags: [],
    needsReview: false,
    policySnapshot: input.policy,
    override: null,
    computed: null,
  };
}

function computeFromEvidence(input: DailyAttendanceInput): DailyAttendance {
  const { schedule } = input;
  if (schedule.status !== 'scheduled') return emptyResult(input, schedule.status);

  const { policy } = input.policy;
  const { shift } = schedule;
  const plan = applyExceptions({
    shift,
    exceptions: input.exceptions ?? [],
    types: input.exceptionTypes ?? [],
  });
  const dwell = computeDwell({
    samples: input.samples,
    shift,
    breaks: schedule.breaks,
    site: input.site,
    siteOverrides: plan.siteOverrides,
    excused: plan.excused,
    maxGapMs: policy.maxGapMinutes * MINUTE_MS,
    unknownCountsAs: policy.unknownCountsAs,
  });

  const flags: AttendanceFlag[] = [];
  if (dwell.suspectMs > 0) flags.push('mock-location');
  if (plan.ignored.length > 0) flags.push('exception-ignored');

  let status: DailyStatus;
  let band: AttendanceBand | null = null;
  let credit: number | null = null;
  if (dwell.scheduledMs === 0) {
    status = 'excused';
  } else {
    if (dwell.unknownMs === dwell.scheduledMs) flags.push('no-data');
    else if (dwell.longestGapMs > policy.maxGapMinutes * MINUTE_MS) flags.push('data-gap');

    // Checks issued during breaks, excused time or outside the shift don't count for or against.
    const notJudged = [...schedule.breaks, ...plan.excused];
    const checks = (input.checks ?? []).filter(
      (c) => c.issuedAt >= shift.start && c.issuedAt < shift.end && !isWithinAny(c.issuedAt, notJudged),
    );
    flags.push(...checkFlags(checks, policy.responseWindowMinutes * MINUTE_MS, policy));

    if (dwell.percentInside === null) {
      status = 'insufficient-data';
      flags.push('insufficient-data');
    } else {
      band = classifyDay(dwell.percentInside, policy.bands);
      credit = band?.credit ?? 0;
      status = statusForCredit(credit);
      if (isBorderline(dwell.percentInside, policy.bands, policy.reviewMarginPercent ?? 0)) flags.push('borderline');
    }

    const arrivedLate = dwell.firstInsideAt !== null && dwell.firstInsideAt > schedule.lateAfter;
    const excusedEarly = plan.applied.some((a) => overlapMs(a.window, { start: shift.start, end: schedule.lateAfter + 1 }) > 0);
    if (arrivedLate && !excusedEarly) flags.push('late-arrival');
  }

  const uniqueFlags = [...new Set(flags)];
  return {
    ...emptyResult(input, status),
    percentInside: dwell.percentInside,
    insideSeconds: toSeconds(dwell.insideMs),
    outsideSeconds: toSeconds(dwell.outsideMs),
    unknownSeconds: toSeconds(dwell.unknownMs),
    suspectSeconds: toSeconds(dwell.suspectMs),
    breakSeconds: toSeconds(dwell.breakMs),
    excusedSeconds: toSeconds(dwell.excusedMs),
    scheduledSeconds: toSeconds(dwell.scheduledMs),
    longestGapSeconds: toSeconds(dwell.longestGapMs),
    shift: { ...shift },
    firstInsideAt: dwell.firstInsideAt,
    band,
    credit,
    flags: uniqueFlags,
    needsReview: uniqueFlags.some((f) => REVIEW_FLAGS.has(f)),
  };
}

/**
 * Turns one student's raw evidence for one day into the daily_attendance result (D10, D11, D13).
 * Pure: the same inputs always give the same row, so a date range can be recomputed safely.
 * A manual override replaces status, band and credit and clears the review flag, but every
 * computed figure and flag is kept, and the computed outcome is returned under `computed`.
 */
export function computeDailyAttendance(input: DailyAttendanceInput): DailyAttendance {
  const result = computeFromEvidence(input);
  const { override } = input;
  if (!override) return result;
  const bands = input.policy.policy.bands;
  return {
    ...result,
    status: override.status,
    credit: override.credit,
    band: override.bandLabel === undefined ? null : (bands.find((b) => b.label === override.bandLabel) ?? null),
    flags: [...result.flags, 'overridden'],
    needsReview: false,
    override,
    computed: { status: result.status, band: result.band, credit: result.credit, needsReview: result.needsReview },
  };
}
