/**
 * Check-out (D13.1, D15). Server time is used; tracking stops at check-out because the evidence
 * trigger drops readings after shift_sessions.check_out_at. Order of checks:
 *   own session -> not already closed -> bound device -> mocked fix -> fix accuracy
 *   -> inside the place checked in at -> ward QR (only if one was scanned).
 *
 * The place is the session's site, or, for a check-in at an exception's ad-hoc boundary, that
 * boundary. A session whose site was deleted can't be judged and is refused as outside-boundary.
 */
import type { CheckOutRequest, CheckOutResponse } from '@cpm/shared';
import { HttpError } from '../_shared/http.ts';
import {
  type AlternatePlace,
  alternateToPlace,
  fixProblem,
  type Place,
  placeContains,
  type PresenceConfig,
  type PresenceRepo,
  wardQrOk,
} from '../_shared/presence.ts';
import { iso } from '../_shared/time.ts';

export interface SessionForCheckOut {
  id: string;
  student_id: string;
  posting_id: string;
  site_id: string | null;
  exception_id: string | null;
  check_in_at: string;
  check_out_at: string | null;
}

export interface CloseSession {
  check_out_at: string;
  check_out_position: { latitude: number; longitude: number };
  check_out_accuracy_m: number | null;
  check_out_mocked: boolean;
  check_out_reason: 'student';
}

export interface CheckOutRepo extends PresenceRepo {
  getSession(sessionId: string): Promise<SessionForCheckOut | null>;
  /** The exception's alternate place, when the session was opened against one. */
  exceptionPlace(exceptionId: string): Promise<AlternatePlace | null>;
  postingWardId(postingId: string): Promise<string | null>;
  /** Only closes a still-open session; false when it was closed meanwhile. */
  closeSession(sessionId: string, close: CloseSession): Promise<boolean>;
}

async function placeOf(session: SessionForCheckOut, repo: CheckOutRepo): Promise<Place | null> {
  if (session.site_id) return { kind: 'site', siteId: session.site_id, exceptionId: session.exception_id };
  if (session.exception_id) {
    const alt = await repo.exceptionPlace(session.exception_id);
    return alt ? alternateToPlace(alt) : null;
  }
  return null;
}

export async function checkOut(
  userId: string,
  request: CheckOutRequest,
  repo: CheckOutRepo,
  config: PresenceConfig,
  now: () => number,
): Promise<CheckOutResponse> {
  const nowMs = now();
  const serverTime = iso(nowMs);
  const reject = (reason: Extract<CheckOutResponse, { status: 'rejected' }>['reason']): CheckOutResponse => ({
    status: 'rejected',
    reason,
    serverTime,
  });

  const student = await repo.getStudentByUserId(userId);
  if (!student) throw new HttpError(403, 'not-a-student', 'This account is not a student account.');

  const session = await repo.getSession(request.sessionId);
  if (!session || session.student_id !== student.id) return reject('session-not-found');
  if (session.check_out_at !== null) return reject('already-checked-out');

  const device = await repo.findActiveDevice(student.id, request.installId);
  if (!device) return reject('device-not-bound');

  const problem = fixProblem(request, config);
  if (problem) return reject(problem);

  const place = await placeOf(session, repo);
  if (!place || !(await placeContains(place, request, repo))) return reject('outside-boundary');

  const wardId = place.kind === 'site' && place.exceptionId === null
    ? await repo.postingWardId(session.posting_id)
    : null;
  if (!(await wardQrOk(request.wardQr, place, wardId, repo, nowMs))) return reject('ward-qr-invalid');

  const closed = await repo.closeSession(session.id, {
    check_out_at: iso(Math.max(nowMs, Date.parse(session.check_in_at))),
    check_out_position: request.position,
    check_out_accuracy_m: request.accuracyMeters,
    check_out_mocked: request.mocked,
    check_out_reason: 'student',
  });
  if (!closed) return reject('already-checked-out');
  return { status: 'accepted', sessionId: session.id, serverTime };
}
