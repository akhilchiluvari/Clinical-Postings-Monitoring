import type { PresenceSample } from '@cpm/shared';
import * as SQLite from 'expo-sqlite';

/**
 * Local log for the background-location field test. Written from background tasks and read by
 * the test screen. Nothing leaves the phone except what the tester chooses to share.
 */

export interface StoredSample extends PresenceSample {
  /** Battery level 0–1 when the reading arrived, or null if unknown. */
  battery: number | null;
}

export interface LogEvent {
  at: number;
  kind: string;
  detail: string;
}

let db: SQLite.SQLiteDatabase | null = null;

function database(): SQLite.SQLiteDatabase {
  if (db) return db;
  db = SQLite.openDatabaseSync('field-test.db');
  db.execSync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      accuracy REAL,
      mocked INTEGER NOT NULL,
      battery REAL
    );
    CREATE INDEX IF NOT EXISTS samples_at ON samples (at);
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      kind TEXT NOT NULL,
      detail TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return db;
}

export async function recordSamples(samples: readonly StoredSample[]): Promise<void> {
  if (samples.length === 0) return;
  const d = database();
  await d.withTransactionAsync(async () => {
    for (const s of samples) {
      await d.runAsync(
        'INSERT INTO samples (at, lat, lng, accuracy, mocked, battery) VALUES (?, ?, ?, ?, ?, ?)',
        s.at,
        s.position.latitude,
        s.position.longitude,
        s.accuracyMeters,
        s.mocked ? 1 : 0,
        s.battery,
      );
    }
  });
}

export async function recordEvent(kind: string, detail = ''): Promise<void> {
  await database().runAsync('INSERT INTO events (at, kind, detail) VALUES (?, ?, ?)', Date.now(), kind, detail);
}

interface SampleRow {
  at: number;
  lat: number;
  lng: number;
  accuracy: number | null;
  mocked: number;
  battery: number | null;
}

export async function readSamples(sinceMs: number): Promise<StoredSample[]> {
  const rows = await database().getAllAsync<SampleRow>(
    'SELECT at, lat, lng, accuracy, mocked, battery FROM samples WHERE at >= ? ORDER BY at',
    sinceMs,
  );
  return rows.map((r) => ({
    at: r.at,
    position: { latitude: r.lat, longitude: r.lng },
    accuracyMeters: r.accuracy,
    mocked: r.mocked === 1,
    battery: r.battery,
  }));
}

export async function readEvents(limit: number): Promise<LogEvent[]> {
  return database().getAllAsync<LogEvent>('SELECT at, kind, detail FROM events ORDER BY at DESC LIMIT ?', limit);
}

export async function getSetting<T>(key: string): Promise<T | null> {
  const row = await database().getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row ? (JSON.parse(row.value) as T) : null;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await database().runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value),
  );
}

export async function clearLog(): Promise<void> {
  await database().execAsync('DELETE FROM samples; DELETE FROM events;');
}
