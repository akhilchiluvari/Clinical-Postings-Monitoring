import type { GeofenceEventType, GeofenceEventUpload, LocationSampleUpload } from '@cpm/shared';
import * as SQLite from 'expo-sqlite';

/**
 * Offline evidence queue for real shifts (D12): background tasks append here, the uploader sends
 * it in EvidenceBatch chunks and deletes what the server acknowledged. Separate from the field-test
 * log (`field-test.db`) so the two never mix.
 */

export interface TrackingState {
  sessionId: string;
  /** Epoch ms; tracking must stop here at the latest (D15). */
  trackingUntil: number;
  regionId: string | null;
  startedAt: number;
}

let db: SQLite.SQLiteDatabase | null = null;

function database(): SQLite.SQLiteDatabase {
  if (db) return db;
  db = SQLite.openDatabaseSync('evidence.db');
  db.execSync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      recorded_at INTEGER NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      accuracy REAL,
      mocked INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS samples_session ON samples (session_id, recorded_at);
    CREATE TABLE IF NOT EXISTS geofence_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      occurred_at INTEGER NOT NULL,
      type TEXT NOT NULL,
      region_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tracking (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      session_id TEXT NOT NULL,
      tracking_until INTEGER NOT NULL,
      region_id TEXT,
      started_at INTEGER NOT NULL
    );
  `);
  return db;
}

export interface QueuedSample {
  recordedAt: number;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  mocked: boolean;
}

export async function enqueueSamples(sessionId: string, samples: readonly QueuedSample[]): Promise<void> {
  if (samples.length === 0) return;
  const d = database();
  await d.withTransactionAsync(async () => {
    for (const s of samples) {
      await d.runAsync(
        'INSERT INTO samples (session_id, recorded_at, lat, lng, accuracy, mocked) VALUES (?, ?, ?, ?, ?, ?)',
        sessionId,
        s.recordedAt,
        s.latitude,
        s.longitude,
        s.accuracyMeters,
        s.mocked ? 1 : 0,
      );
    }
  });
}

export async function enqueueGeofenceEvent(
  sessionId: string,
  occurredAt: number,
  type: GeofenceEventType,
  regionId: string,
): Promise<void> {
  await database().runAsync(
    'INSERT INTO geofence_events (session_id, occurred_at, type, region_id) VALUES (?, ?, ?, ?)',
    sessionId,
    occurredAt,
    type,
    regionId,
  );
}

export interface PendingChunk {
  sessionId: string;
  sampleIds: number[];
  eventIds: number[];
  samples: LocationSampleUpload[];
  geofenceEvents: GeofenceEventUpload[];
}

/** The oldest queued evidence for one session, up to the batch limits. Null when the queue is empty. */
export async function nextChunk(maxSamples: number, maxEvents: number): Promise<PendingChunk | null> {
  const d = database();
  const first = await d.getFirstAsync<{ session_id: string }>(
    `SELECT session_id FROM (
       SELECT session_id, MIN(recorded_at) AS t FROM samples GROUP BY session_id
       UNION ALL
       SELECT session_id, MIN(occurred_at) AS t FROM geofence_events GROUP BY session_id
     ) ORDER BY t LIMIT 1`,
  );
  if (!first) return null;
  const sessionId = first.session_id;
  const sampleRows = await d.getAllAsync<{
    id: number;
    recorded_at: number;
    lat: number;
    lng: number;
    accuracy: number | null;
    mocked: number;
  }>('SELECT id, recorded_at, lat, lng, accuracy, mocked FROM samples WHERE session_id = ? ORDER BY recorded_at LIMIT ?', sessionId, maxSamples);
  const eventRows = await d.getAllAsync<{ id: number; occurred_at: number; type: string; region_id: string }>(
    'SELECT id, occurred_at, type, region_id FROM geofence_events WHERE session_id = ? ORDER BY occurred_at LIMIT ?',
    sessionId,
    maxEvents,
  );
  return {
    sessionId,
    sampleIds: sampleRows.map((r) => r.id),
    eventIds: eventRows.map((r) => r.id),
    samples: sampleRows.map((r) => ({
      latitude: r.lat,
      longitude: r.lng,
      recordedAt: new Date(r.recorded_at).toISOString(),
      // Android may report a negative accuracy when unknown; treat that as "not reported".
      accuracyMeters: r.accuracy !== null && r.accuracy >= 0 ? r.accuracy : null,
      mocked: r.mocked === 1,
    })),
    geofenceEvents: eventRows.map((r) => ({
      occurredAt: new Date(r.occurred_at).toISOString(),
      type: r.type === 'exit' ? 'exit' : 'enter',
      regionId: r.region_id,
    })),
  };
}

export async function deleteUploaded(chunk: Pick<PendingChunk, 'sampleIds' | 'eventIds'>): Promise<void> {
  const d = database();
  await d.withTransactionAsync(async () => {
    for (const id of chunk.sampleIds) await d.runAsync('DELETE FROM samples WHERE id = ?', id);
    for (const id of chunk.eventIds) await d.runAsync('DELETE FROM geofence_events WHERE id = ?', id);
  });
}

/** Drop a chunk the server permanently refused (e.g. invalid), so it can't block the queue forever. */
export const discardChunk = deleteUploaded;

export async function pendingCounts(): Promise<{ samples: number; events: number }> {
  const d = database();
  const s = await d.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM samples');
  const e = await d.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM geofence_events');
  return { samples: s?.n ?? 0, events: e?.n ?? 0 };
}

export async function readTrackingState(): Promise<TrackingState | null> {
  const row = await database().getFirstAsync<{
    session_id: string;
    tracking_until: number;
    region_id: string | null;
    started_at: number;
  }>('SELECT session_id, tracking_until, region_id, started_at FROM tracking WHERE id = 1');
  return row
    ? { sessionId: row.session_id, trackingUntil: row.tracking_until, regionId: row.region_id, startedAt: row.started_at }
    : null;
}

export async function writeTrackingState(state: TrackingState | null): Promise<void> {
  const d = database();
  if (!state) {
    await d.runAsync('DELETE FROM tracking WHERE id = 1');
    return;
  }
  await d.runAsync(
    `INSERT INTO tracking (id, session_id, tracking_until, region_id, started_at) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET session_id = excluded.session_id, tracking_until = excluded.tracking_until,
       region_id = excluded.region_id, started_at = excluded.started_at`,
    state.sessionId,
    state.trackingUntil,
    state.regionId,
    state.startedAt,
  );
}
