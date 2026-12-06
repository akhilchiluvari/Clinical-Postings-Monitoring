/**
 * Check-in (D13.1, D15). Server time is the only clock that counts; the phone's clientTime is
 * stored for diagnostics. Order of checks (first failure is returned):
 *   bound device -> mocked fix -> fix accuracy -> consent -> posting/shift window
 *   -> open session -> inside the site boundary -> ward QR (only if one was scanned).
 *
 * Shift window: check-in is accepted from (shift start - tracking margin) until shift end.
 * Tracking (D15) then runs from (shift start - margin) to (shift end + margin); the margin is the
 * shift template's tracking_margin_minutes. Lateness is not refused here: the late-entry grace
 * only feeds the `late-arrival` flag when the day is computed.
 */
import {
  addDays,
  type CheckInRequest,
  type CheckInResponse,
  computeDaySchedule,
  DEFAULT_TIME_ZONE,
  type TimeWindow,
} from '@cpm/shared';
import { ageOn } from '../_shared/login.ts';
import { effectivePosting } from '../_shared/posting.ts';
import {
  type AlternatePlace,
  alternateToPlace,
  firstContaining,
  fixProblem,
  type Place,
  type PresenceConfig,
  type PresenceRepo,
  wardQrOk,
} from '../_shared/presence.ts';
import {
  type HolidayRow,
  type LeaveRow,
  type PostingRow,
  type ShiftTemplateRow,
  type StudentRow,
  toHoliday,
  toLeave,
  toShiftTemplate,
} from '../_shared/rows.ts';
import { HttpError } from '../_shared/http.ts';
import { iso, localDate } from '../_shared/time.ts';

const MINUTE_MS = 60_000;

export interface ScheduleContext {
  /** The student's batch followed by each ancestor unit. */
  ancestry: string[];
  /** Postings for the student or any unit in `ancestry`, overlapping the candidate dates. */
  postings: PostingRow[];
  templates: ShiftTemplateRow[];
  holidays: HolidayRow[];
  leaves: LeaveRow[];
}

export interface ActiveConsent {
  givenByGuardian: boolean;
  /** The consent version is published and not retired. */
  versionCurrent: boolean;
}

export interface OpenSession {
  id: string;
  check_in_at: string;
  tracking_until: string;
}

export interface NewSession {
  student_id: string;
  posting_id: string;
  device_id: string;
  site_id: string | null;
  exception_id: string | null;
  shift_date: string;
  scheduled_start: string;
  scheduled_end: string;
  tracking_from: string;
  tracking_until: string;
  check_in_at: string;
  check_in_position: { latitude: number; longitude: number };
  check_in_accuracy_m: number | null;
  check_in_mocked: boolean;
  client_check_in_at: string;
}

export interface CheckInRepo extends PresenceRepo {
  activeConsents(studentId: string): Promise<ActiveConsent[]>;
  loadSchedule(student: StudentRow, fromDate: string, toDate: string): Promise<ScheduleContext>;
  getOpenSession(studentId: string): Promise<OpenSession | null>;
  /** Closes a session whose tracking window has passed (check_out_reason = 'timeout'). */
  closeStaleSession(sessionId: string, checkOutAtIso: string): Promise<void>;
  activeSiteIds(hospitalId: string): Promise<string[]>;
  alternatePlaces(studentId: string, ancestry: string[], atIso: string): Promise<AlternatePlace[]>;
  /** Returns null when the one-open-session unique index refused the insert. */
  insertSession(session: NewSession): Promise<{ id: string } | null>;
}

// ---------------------------------------------------------------------------------------------
// Pure parts
// ---------------------------------------------------------------------------------------------

/**
 * Adults need an active consent on a current version. A student under 18 (D15) needs an active
 * consent given by a guardian. Age is taken on today's date in IST.
 */
export function hasRequiredConsent(consents: readonly ActiveConsent[], minor: boolean): boolean {
  return consents.some((c) => c.versionCurrent && (!minor || c.givenByGuardian));
}

export type ShiftMatch =
  | {
    kind: 'ok';
    posting: PostingRow;
    date: string;
    shift: TimeWindow;
    tracking: TimeWindow;
  }
  | { kind: 'not-scheduled' }
  | { kind: 'outside-shift-window' };

/**
 * Finds the shift the student may check in to right now for `postingId`. Candidate dates are the
 * day before, the day of and the day after `nowMs` (UTC), which covers night shifts and any zone.
 * `not-scheduled` unless the posting has a shift starting on the local today (shift time zone).
 */
export function matchShift(
  ctx: ScheduleContext,
  studentId: string,
  postingId: string,
  nowMs: number,
): ShiftMatch {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const templates = new Map(ctx.templates.map((t) => [t.id, t]));
  const holidays = ctx.holidays.map(toHoliday);
  const leave = ctx.leaves.map(toLeave);
  let sawScheduledDay = false;
  for (const date of [addDays(today, -1), today, addDays(today, 1)]) {
    const posting = effectivePosting(ctx.postings, studentId, ctx.ancestry, date);
    if (!posting || posting.id !== postingId) continue;
    const row = templates.get(posting.shift_template_id);
    if (!row) continue;
    const day = computeDaySchedule({
      template: toShiftTemplate(row),
      date,
      holidays,
      leave,
      orgUnitIds: ctx.ancestry,
      hospitalId: posting.hospital_id,
      posting: { startDate: posting.start_date, endDate: posting.end_date },
    });
    if (day.status !== 'scheduled') continue;
    // "Outside the window" only when the shift is on the student's local today; otherwise the
    // neighbouring days' shifts would turn a day off into a window error.
    if (date === localDate(nowMs, day.timeZone)) sawScheduledDay = true;
    const margin = row.tracking_margin_minutes * MINUTE_MS;
    if (nowMs >= day.shift.start - margin && nowMs < day.shift.end) {
      return {
        kind: 'ok',
        posting,
        date,
        shift: day.shift,
        tracking: { start: day.shift.start - margin, end: day.shift.end + margin },
      };
    }
  }
  return sawScheduledDay ? { kind: 'outside-shift-window' } : { kind: 'not-scheduled' };
}

// ---------------------------------------------------------------------------------------------
// The use case
// ---------------------------------------------------------------------------------------------

export async function checkIn(
  userId: string,
  request: CheckInRequest,
  repo: CheckInRepo,
  config: PresenceConfig,
  now: () => number,
): Promise<CheckInResponse> {
  const nowMs = now();
  const serverTime = iso(nowMs);
  const reject = (
    reason: Extract<CheckInResponse, { status: 'rejected' }>['reason'],
    sessionId?: string,
  ): CheckInResponse => (sessionId
    ? { status: 'rejected', reason, serverTime, sessionId }
    : { status: 'rejected', reason, serverTime });

  const student = await repo.getStudentByUserId(userId);
  if (!student) throw new HttpError(403, 'not-a-student', 'This account is not a student account.');
  if (student.status !== 'active') throw new HttpError(403, 'account-disabled', 'This student account is not active.');

  const device = await repo.findActiveDevice(student.id, request.installId);
  if (!device) return reject('device-not-bound');

  const problem = fixProblem(request, config);
  if (problem) return reject(problem);

  const minor = ageOn(student.dob, localDate(nowMs, DEFAULT_TIME_ZONE)) < 18;
  if (!hasRequiredConsent(await repo.activeConsents(student.id), minor)) return reject('consent-missing');

  const today = new Date(nowMs).toISOString().slice(0, 10);
  const ctx = await repo.loadSchedule(student, addDays(today, -1), addDays(today, 1));
  const match = matchShift(ctx, student.id, request.postingId, nowMs);
  if (match.kind !== 'ok') return reject(match.kind);

  const open = await repo.getOpenSession(student.id);
  if (open) {
    if (Date.parse(open.tracking_until) <= nowMs) {
      const closeAt = Math.max(Date.parse(open.tracking_until), Date.parse(open.check_in_at));
      await repo.closeStaleSession(open.id, iso(closeAt));
    } else {
      return reject('already-checked-in', open.id);
    }
  }

  const { posting } = match;
  const siteIds = posting.site_id ? [posting.site_id] : await repo.activeSiteIds(posting.hospital_id);
  const places: Place[] = siteIds.map((siteId) => ({ kind: 'site', siteId, exceptionId: null }));
  for (const alt of await repo.alternatePlaces(student.id, ctx.ancestry, serverTime)) {
    const place = alternateToPlace(alt);
    if (place) places.push(place);
  }
  const place = await firstContaining(places, request, repo);
  if (!place) return reject('outside-boundary');

  const wardId = place.kind === 'site' && place.exceptionId === null ? posting.ward_id : null;
  if (!(await wardQrOk(request.wardQr, place, wardId, repo, nowMs))) return reject('ward-qr-invalid');

  const inserted = await repo.insertSession({
    student_id: student.id,
    posting_id: posting.id,
    device_id: device.id,
    site_id: place.kind === 'site' ? place.siteId : null,
    exception_id: place.exceptionId,
    shift_date: match.date,
    scheduled_start: iso(match.shift.start),
    scheduled_end: iso(match.shift.end),
    tracking_from: iso(match.tracking.start),
    tracking_until: iso(match.tracking.end),
    check_in_at: serverTime,
    check_in_position: request.position,
    check_in_accuracy_m: request.accuracyMeters,
    check_in_mocked: request.mocked,
    client_check_in_at: request.clientTime,
  });
  if (!inserted) {
    const raced = await repo.getOpenSession(student.id);
    return reject('already-checked-in', raced?.id);
  }
  return {
    status: 'accepted',
    sessionId: inserted.id,
    serverTime,
    trackingFrom: iso(match.tracking.start),
    trackingUntil: iso(match.tracking.end),
  };
}
