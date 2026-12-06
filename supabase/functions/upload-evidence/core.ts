/**
 * Batched evidence upload (D12, D15). Only the caller's own session is accepted. Counting:
 * - outsideWindow: recorded before tracking_from, or after min(tracking_until, check_out_at).
 *   Same rule as the evidence_before_insert trigger, which also drops these rows itself.
 * - duplicates: repeated inside this batch, or already stored (insert ... on conflict do nothing).
 * - accepted: newly stored.
 * Server time: received_at is stamped by the trigger. Timestamps are normalised to ms precision.
 */
import type { EvidenceBatch, EvidenceBatchResult, EvidenceCounts } from '@cpm/shared';
import { HttpError } from '../_shared/http.ts';
import { canonicalIso, iso } from '../_shared/time.ts';

export interface SessionWindow {
  id: string;
  student_id: string;
  site_id: string | null;
  tracking_from: string;
  tracking_until: string;
  check_out_at: string | null;
}

export interface SampleInsert {
  session_id: string;
  student_id: string;
  recorded_at: string;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  mocked: boolean;
}

export interface GeofenceInsert {
  session_id: string;
  student_id: string;
  site_id: string | null;
  event_type: 'enter' | 'exit';
  recorded_at: string;
}

export interface EvidenceRepo {
  studentIdForUser(userId: string): Promise<string | null>;
  getSession(sessionId: string): Promise<SessionWindow | null>;
  /** Which of these ids are sites (geofence region ids may also be exception ids). */
  existingSiteIds(ids: string[]): Promise<Set<string>>;
  /** Inserts with ON CONFLICT DO NOTHING; returns how many rows were actually stored. */
  insertSamples(rows: SampleInsert[]): Promise<number>;
  insertGeofenceEvents(rows: GeofenceInsert[]): Promise<number>;
}

interface Partitioned<T> {
  rows: T[];
  outsideWindow: number;
  batchDuplicates: number;
}

export function partition<T>(
  items: readonly T[],
  timeOf: (item: T) => string,
  keyOf: (item: T, canonicalTime: string) => string,
  window: { from: number; until: number },
): Partitioned<T & { canonicalTime: string }> {
  const seen = new Set<string>();
  const rows: (T & { canonicalTime: string })[] = [];
  let outsideWindow = 0;
  let batchDuplicates = 0;
  for (const item of items) {
    const canonicalTime = canonicalIso(timeOf(item));
    const at = Date.parse(canonicalTime);
    if (at < window.from || at > window.until) {
      outsideWindow++;
      continue;
    }
    const key = keyOf(item, canonicalTime);
    if (seen.has(key)) {
      batchDuplicates++;
      continue;
    }
    seen.add(key);
    rows.push({ ...item, canonicalTime });
  }
  return { rows, outsideWindow, batchDuplicates };
}

function counts(p: Partitioned<unknown>, stored: number): EvidenceCounts {
  return {
    accepted: stored,
    duplicates: p.batchDuplicates + (p.rows.length - stored),
    outsideWindow: p.outsideWindow,
  };
}

export async function uploadEvidence(
  userId: string,
  batch: EvidenceBatch,
  repo: EvidenceRepo,
  now: () => number,
): Promise<EvidenceBatchResult> {
  const studentId = await repo.studentIdForUser(userId);
  if (!studentId) throw new HttpError(403, 'not-a-student', 'This account is not a student account.');
  const session = await repo.getSession(batch.sessionId);
  if (!session || session.student_id !== studentId) {
    throw new HttpError(404, 'session-not-found', 'No such session for this student.');
  }

  const until = Math.min(
    Date.parse(session.tracking_until),
    session.check_out_at ? Date.parse(session.check_out_at) : Number.POSITIVE_INFINITY,
  );
  const window = { from: Date.parse(session.tracking_from), until };

  const samples = partition(batch.samples, (s) => s.recordedAt, (_s, t) => t, window);
  const events = partition(batch.geofenceEvents, (e) => e.occurredAt, (e, t) => `${e.type}|${t}`, window);

  const regionIds = [...new Set(events.rows.map((e) => e.regionId.toLowerCase()))];
  const siteIds = regionIds.length ? await repo.existingSiteIds(regionIds) : new Set<string>();

  const storedSamples = samples.rows.length === 0 ? 0 : await repo.insertSamples(samples.rows.map((s) => ({
    session_id: session.id,
    student_id: studentId,
    recorded_at: s.canonicalTime,
    latitude: s.latitude,
    longitude: s.longitude,
    accuracy_m: s.accuracyMeters,
    mocked: s.mocked,
  })));
  const storedEvents = events.rows.length === 0 ? 0 : await repo.insertGeofenceEvents(events.rows.map((e) => ({
    session_id: session.id,
    student_id: studentId,
    // Region ids that are exception ids (alternate boundaries) have no column to go in: stored as null.
    site_id: siteIds.has(e.regionId.toLowerCase()) ? e.regionId.toLowerCase() : null,
    event_type: e.type,
    recorded_at: e.canonicalTime,
  })));

  return {
    sessionId: session.id,
    serverTime: iso(now()),
    samples: counts(samples, storedSamples),
    geofenceEvents: counts(events, storedEvents),
  };
}
