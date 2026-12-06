/**
 * The summariser (D10, D11, D12): for one local date, turns each posted student's raw evidence
 * into one daily_attendance row with shared computeDailyAttendance(). Pure over a dataset that
 * db.ts loads in bulk (sized for ~300 students, D17).
 *
 * - Posting: personal beats org-unit (see _shared/posting.ts). Students with no posting covering
 *   the date get no row.
 * - Policy: an existing row's policy_snapshot is reused, so policy edits only affect future days,
 *   unless `refreshPolicy` is set (admin's explicit recompute, D11). Otherwise resolvePolicy().
 * - Site: the site the student checked in at, else the posting's site, else the hospital's
 *   first active site (by id). Only one site per day is judged (shared input takes one site).
 * - Evidence: samples from the student's sessions with shift_date = date.
 * - Sessions left open past their tracking window are closed as 'timeout'; closed sessions are
 *   marked summarised_at (raw samples then become eligible for the retention purge).
 * - Manual overrides live in the override_* columns, which this job never writes.
 */
import { z } from 'zod';
import {
  type ApprovedException,
  computeDailyAttendance,
  computeDaySchedule,
  type DailyAttendance,
  IsoDateSchema,
  orgUnitAncestry,
  type PolicySnapshot,
  type PresenceSample,
  resolvePolicy,
  type Site,
  UuidSchema,
  type VerificationCheck,
} from '@cpm/shared';
import { parsePoint } from '../_shared/geometry.ts';
import { effectivePosting } from '../_shared/posting.ts';
import {
  type ExceptionRow,
  type ExceptionTypeRow,
  type HolidayRow,
  type LeaveRow,
  type OrgUnitRow,
  type PolicyAssignmentRow,
  type PolicyRow,
  type PostingRow,
  type ShiftTemplateRow,
  type SiteRow,
  type StudentRow,
  toExceptionType,
  toHoliday,
  toLeave,
  toOrgUnit,
  toPolicy,
  toPolicyAssignment,
  toShiftTemplate,
  toSite,
} from '../_shared/rows.ts';

export const ENGINE_VERSION = 'compute-daily/1';

export const ComputeDailyRequestSchema = z.object({
  /** Local date to compute. Default: yesterday in IST. */
  date: IsoDateSchema.optional(),
  /** Limit to these students (any status). Default: every active student. */
  studentIds: z.array(UuidSchema).min(1).max(1000).optional(),
  /** Re-resolve the policy instead of reusing the snapshot already stored for the day. */
  refreshPolicy: z.boolean().optional(),
});
export type ComputeDailyRequest = z.infer<typeof ComputeDailyRequestSchema>;

export interface SessionRow {
  id: string;
  student_id: string;
  posting_id: string;
  site_id: string | null;
  tracking_until: string;
  check_in_at: string;
  check_out_at: string | null;
}

export interface SampleRow {
  session_id: string;
  recorded_at: string;
  position: unknown;
  accuracy_m: number | null;
  mocked: boolean;
}

export interface CheckRow {
  id: string;
  session_id: string;
  kind: 'selfie' | 'qr' | 'selfie_qr';
  scheduled_at: string;
  expires_at: string;
  responded_at: string | null;
  outcome: 'pending' | 'passed' | 'failed' | 'missed' | 'excused';
}

export interface ExistingDayRow {
  student_id: string;
  policy_snapshot: unknown;
  review_status: 'none' | 'pending' | 'resolved';
}

export interface DayDataset {
  students: StudentRow[];
  orgUnits: OrgUnitRow[];
  postings: PostingRow[];
  templates: ShiftTemplateRow[];
  holidays: HolidayRow[];
  leaves: LeaveRow[];
  policies: PolicyRow[];
  assignments: PolicyAssignmentRow[];
  sites: SiteRow[];
  exceptionTypes: ExceptionTypeRow[];
  exceptions: ExceptionRow[];
  sessions: SessionRow[];
  samples: SampleRow[];
  checks: CheckRow[];
  existing: ExistingDayRow[];
}

/** Columns written to public.daily_attendance (never the override_* columns). */
export interface DailyRowUpsert {
  student_id: string;
  date: string;
  posting_id: string;
  day_status: 'scheduled' | 'holiday' | 'leave' | 'excused' | 'not_scheduled';
  scheduled_seconds: number;
  inside_seconds: number;
  outside_seconds: number;
  unknown_seconds: number;
  suspect_seconds: number;
  break_seconds: number;
  excused_seconds: number;
  longest_gap_seconds: number | null;
  percent_inside: number | null;
  checks_scheduled: number;
  checks_passed: number;
  checks_failed: number;
  checks_missed: number;
  band_label: string | null;
  credit: number | null;
  flags: string[];
  review_status: 'none' | 'pending' | 'resolved';
  policy_id: string | null;
  policy_snapshot: PolicySnapshot;
  engine_version: string;
  computed_at: string;
}

export interface Skipped {
  studentId: string;
  reason: 'missing-shift-template' | 'no-policy' | 'no-site' | 'bad-data';
  detail?: string;
}

export interface BuildResult {
  rows: DailyRowUpsert[];
  skipped: Skipped[];
  notPosted: number;
  /** Open sessions whose tracking window has ended: close as 'timeout' at this time. */
  timeouts: { id: string; checkOutAt: string }[];
  /** Sessions closed (or being closed now) whose evidence is in `rows`. */
  summarisedSessionIds: string[];
}

function isPolicySnapshot(value: unknown): value is PolicySnapshot {
  const v = value as PolicySnapshot | null;
  return !!v && typeof v === 'object' && !!v.policy && Array.isArray(v.policy.bands) &&
    typeof v.policy.maxGapMinutes === 'number' && !!v.source;
}

function dayStatusColumn(status: DailyAttendance['status']): DailyRowUpsert['day_status'] {
  switch (status) {
    case 'holiday':
    case 'leave':
    case 'excused':
      return status;
    case 'not-scheduled':
      return 'not_scheduled';
    default:
      return 'scheduled';
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const NO_SITE: Site = { boundary: { kind: 'polygon', vertices: [] }, maxAccuracyMarginMeters: 0 };

function groupBy<T>(items: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export function buildDailyRows(
  ds: DayDataset,
  opts: { date: string; refreshPolicy: boolean; nowMs: number },
): BuildResult {
  const { date, nowMs } = opts;
  const computedAt = new Date(nowMs).toISOString();
  const orgUnits = ds.orgUnits.map(toOrgUnit);
  const templates = new Map(ds.templates.map((t) => [t.id, t]));
  const holidays = ds.holidays.map(toHoliday);
  const leavesByStudent = groupBy(ds.leaves, (l) => l.student_id);
  const policies = ds.policies.filter((p) => p.active).map(toPolicy);
  const assignments = ds.assignments.map(toPolicyAssignment);
  const siteRows = new Map(ds.sites.map((s) => [s.id, s]));
  const siteCache = new Map<string, Site | null>();
  const siteById = (id: string | null | undefined): Site | null => {
    if (!id) return null;
    if (!siteCache.has(id)) {
      const row = siteRows.get(id);
      let site: Site | null = null;
      try {
        site = row ? toSite(row) : null;
      } catch (error) {
        console.error('unreadable site boundary', id, error);
      }
      siteCache.set(id, site);
    }
    return siteCache.get(id) ?? null;
  };
  const exceptionTypes = ds.exceptionTypes.map(toExceptionType);
  const sessionsByStudent = groupBy(ds.sessions, (s) => s.student_id);
  const samplesBySession = groupBy(ds.samples, (s) => s.session_id);
  const checksBySession = groupBy(ds.checks, (c) => c.session_id);
  const existing = new Map(ds.existing.map((e) => [e.student_id, e]));

  const result: BuildResult = { rows: [], skipped: [], notPosted: 0, timeouts: [], summarisedSessionIds: [] };

  for (const student of ds.students) {
    const ancestry = orgUnitAncestry(orgUnits, student.batch_org_unit_id);
    const posting = effectivePosting(ds.postings, student.id, ancestry, date);
    if (!posting) {
      result.notPosted++;
      continue;
    }
    const templateRow = templates.get(posting.shift_template_id);
    if (!templateRow) {
      result.skipped.push({ studentId: student.id, reason: 'missing-shift-template' });
      continue;
    }
    const prior = existing.get(student.id);
    const snapshot = !opts.refreshPolicy && isPolicySnapshot(prior?.policy_snapshot)
      ? prior.policy_snapshot
      : resolvePolicy({
        policies,
        assignments,
        orgUnits,
        studentOrgUnitId: student.batch_org_unit_id,
        hospitalId: posting.hospital_id,
        postingId: posting.id,
      });
    if (!snapshot) {
      result.skipped.push({ studentId: student.id, reason: 'no-policy' });
      continue;
    }

    try {
      const schedule = computeDaySchedule({
        template: toShiftTemplate(templateRow),
        date,
        holidays,
        leave: (leavesByStudent.get(student.id) ?? []).map(toLeave),
        orgUnitIds: ancestry,
        hospitalId: posting.hospital_id,
        posting: { startDate: posting.start_date, endDate: posting.end_date },
      });

      const sessions = sessionsByStudent.get(student.id) ?? [];
      const firstSiteId = sessions.find((s) => s.site_id)?.site_id;
      const fallbackSiteId = ds.sites
        .filter((s) => s.hospital_id === posting.hospital_id && s.active)
        .map((s) => s.id)
        .sort()[0];
      const site = siteById(firstSiteId) ?? siteById(posting.site_id) ?? siteById(fallbackSiteId);
      if (!site && schedule.status === 'scheduled') {
        result.skipped.push({ studentId: student.id, reason: 'no-site' });
        continue;
      }

      const samples: PresenceSample[] = [];
      const checks: VerificationCheck[] = [];
      const timeouts: BuildResult['timeouts'] = [];
      const summarised: string[] = [];
      let checksScheduled = 0, checksPassed = 0, checksFailed = 0, checksMissed = 0;
      for (const session of sessions) {
        for (const s of samplesBySession.get(session.id) ?? []) {
          samples.push({
            at: Date.parse(s.recorded_at),
            position: parsePoint(s.position),
            accuracyMeters: s.accuracy_m === null ? null : Number(s.accuracy_m),
            mocked: s.mocked,
          });
        }
        for (const c of checksBySession.get(session.id) ?? []) {
          if (c.outcome === 'excused') continue;
          checksScheduled++;
          const missed = c.outcome === 'missed' || (c.outcome === 'pending' && Date.parse(c.expires_at) <= nowMs);
          if (c.outcome === 'passed') checksPassed++;
          else if (c.outcome === 'failed') checksFailed++;
          else if (missed) checksMissed++;
          if (c.outcome === 'pending' && !missed) continue; // still open: not judged yet
          const kinds: VerificationCheck['kind'][] = c.kind === 'selfie_qr' ? ['selfie', 'qr'] : [c.kind];
          for (const kind of kinds) {
            checks.push({
              id: `${c.id}:${kind}`,
              kind,
              issuedAt: Date.parse(c.scheduled_at),
              respondedAt: missed || c.responded_at === null ? null : Date.parse(c.responded_at),
              passed: c.outcome === 'passed',
            });
          }
        }
        if (session.check_out_at === null && Date.parse(session.tracking_until) <= nowMs) {
          const at = Math.max(Date.parse(session.tracking_until), Date.parse(session.check_in_at));
          timeouts.push({ id: session.id, checkOutAt: new Date(at).toISOString() });
          summarised.push(session.id);
        } else if (session.check_out_at !== null) {
          summarised.push(session.id);
        }
      }

      const exceptions: ApprovedException[] = [];
      for (const e of ds.exceptions) {
        const mine = e.student_id === student.id || (e.org_unit_id !== null && ancestry.includes(e.org_unit_id));
        if (!mine) continue;
        let alternateSite: Site | undefined = siteById(e.alternate_site_id) ?? undefined;
        if (!alternateSite && e.alternate_boundary !== null && e.alternate_accuracy_margin_m !== null) {
          alternateSite = toSite({ boundary: e.alternate_boundary, accuracy_margin_m: e.alternate_accuracy_margin_m });
        }
        exceptions.push({
          id: e.id,
          typeId: e.exception_type_id,
          window: { start: Date.parse(e.starts_at), end: Date.parse(e.ends_at) },
          alternateSite,
        });
      }

      const day = computeDailyAttendance({
        schedule,
        policy: snapshot,
        site: site ?? NO_SITE,
        samples,
        checks,
        exceptions,
        exceptionTypes,
      });

      result.rows.push({
        student_id: student.id,
        date,
        posting_id: posting.id,
        day_status: dayStatusColumn(day.status),
        scheduled_seconds: day.scheduledSeconds,
        inside_seconds: day.insideSeconds,
        outside_seconds: day.outsideSeconds,
        unknown_seconds: day.unknownSeconds,
        suspect_seconds: day.suspectSeconds,
        break_seconds: day.breakSeconds,
        excused_seconds: day.excusedSeconds,
        longest_gap_seconds: day.shift ? day.longestGapSeconds : null,
        percent_inside: day.percentInside === null ? null : round2(day.percentInside),
        checks_scheduled: checksScheduled,
        checks_passed: checksPassed,
        checks_failed: checksFailed,
        checks_missed: checksMissed,
        band_label: day.band?.label ?? null,
        credit: day.credit,
        flags: day.flags,
        review_status: prior?.review_status === 'resolved' ? 'resolved' : day.needsReview ? 'pending' : 'none',
        // The FK is "on delete set null": a snapshot can outlive its policy row.
        policy_id: ds.policies.some((p) => p.id === snapshot.policy.id) ? snapshot.policy.id : null,
        policy_snapshot: snapshot,
        engine_version: ENGINE_VERSION,
        computed_at: computedAt,
      });
      result.timeouts.push(...timeouts);
      result.summarisedSessionIds.push(...summarised);
    } catch (error) {
      result.skipped.push({
        studentId: student.id,
        reason: 'bad-data',
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return result;
}

export interface ComputeDailyRepo {
  loadDataset(date: string, studentIds: string[] | undefined): Promise<DayDataset>;
  timeoutSessions(timeouts: { id: string; checkOutAt: string }[]): Promise<void>;
  upsertDailyRows(rows: DailyRowUpsert[]): Promise<void>;
  markSummarised(sessionIds: string[], atIso: string): Promise<void>;
}

export interface ComputeDailyResult {
  date: string;
  written: number;
  notPosted: number;
  skipped: Skipped[];
  sessionsTimedOut: number;
  sessionsSummarised: number;
  engineVersion: string;
}

export async function computeDaily(
  request: ComputeDailyRequest,
  repo: ComputeDailyRepo,
  now: () => number,
  defaultDate: (nowMs: number) => string,
): Promise<ComputeDailyResult> {
  const nowMs = now();
  const date = request.date ?? defaultDate(nowMs);
  const ds = await repo.loadDataset(date, request.studentIds);
  const built = buildDailyRows(ds, { date, refreshPolicy: request.refreshPolicy ?? false, nowMs });
  if (built.timeouts.length) await repo.timeoutSessions(built.timeouts);
  if (built.rows.length) await repo.upsertDailyRows(built.rows);
  if (built.summarisedSessionIds.length) {
    await repo.markSummarised(built.summarisedSessionIds, new Date(nowMs).toISOString());
  }
  return {
    date,
    written: built.rows.length,
    notPosted: built.notPosted,
    skipped: built.skipped,
    sessionsTimedOut: built.timeouts.length,
    sessionsSummarised: built.summarisedSessionIds.length,
    engineVersion: ENGINE_VERSION,
  };
}
