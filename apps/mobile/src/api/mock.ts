import {
  BindDeviceResponseSchema,
  CheckInRequestSchema,
  CheckInResponseSchema,
  CheckOutRequestSchema,
  CheckOutResponseSchema,
  ConsentRecordSchema,
  EvidenceBatchResultSchema,
  EvidenceBatchSchema,
  ExceptionRequestSchema,
  FirstLoginRequestSchema,
  GrievanceSchema,
  addDays,
  dayOfWeek,
  shiftWindowFor,
  type BindDeviceResponse,
  type CheckInResponse,
  type CheckOutResponse,
  type ShiftTemplate,
} from '@cpm/shared';
import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';

import { formatLocalDate, localDate } from '@/lib/time';

import {
  ApiError,
  type ConsentStatus,
  type ExceptionType,
  type HistoryDay,
  type LoginResult,
  type StudentApi,
  type StudentRequest,
  type TodayPosting,
  type TodaySite,
  type TodayView,
} from './types';

/**
 * MOCK backend. Everything here is clearly fake placeholder data: no real hospital, shift time,
 * coordinate or student. It behaves like the server would (validates requests with the shared zod
 * schemas, uses its own clock, decides check-in eligibility) so the app flow can be built and
 * tested before the Supabase Edge Functions exist. State lives in a local SQLite file so it
 * survives app restarts; it never leaves the phone.
 */

const MINUTE_MS = 60_000;

/** Placeholder configuration. In production all of this comes from admin configuration (D2, D11). */
export const MOCK_CONFIG = {
  hospitalName: '[Placeholder] Partner Hospital A',
  siteName: '[Placeholder] Main building',
  wardName: null as string | null,
  postingId: '00000000-0000-4000-8000-0000000000a1',
  shift: {
    id: 'placeholder-shift',
    startTime: '08:00',
    endTime: '14:00',
    daysOfWeek: [1, 2, 3, 4, 5, 6],
    breaks: [],
    lateGraceMinutes: 15,
  } satisfies ShiftTemplate,
  /** Check-in accepted this long before the shift starts and until this long after it ends. */
  checkInMarginMinutes: 15,
  /** Tracking may continue this long past the shift end, then stops (D15). */
  trackingMarginMinutes: 15,
  sampleIntervalSeconds: 300,
  /** A fix less precise than this is rejected as `accuracy-too-low`. */
  maxAccuracyMeters: 100,
  /** No real coordinates are known yet (OPEN_QUESTIONS), so no geofence and no boundary check in the mock. */
  site: null as TodaySite | null,
  consentVersion: { id: '00000000-0000-4000-8000-0000000000c1', label: '1.0 (draft)' },
  exceptionTypes: [
    { id: '00000000-0000-4000-8000-0000000000e1', name: '[Placeholder] Leave' },
    { id: '00000000-0000-4000-8000-0000000000e2', name: '[Placeholder] Off-site duty / outreach camp' },
    { id: '00000000-0000-4000-8000-0000000000e3', name: '[Placeholder] Official errand' },
  ] satisfies ExceptionType[],
  latencyMs: 300,
};

/** Fake accounts for trying the flow. Shown on the login screen in mock mode. */
export const MOCK_ACCOUNTS = [
  { rollNumber: 'TEST-001', temporaryPassword: 'welcome1', name: 'Test Student (adult)', isMinor: false },
  { rollNumber: 'TEST-002', temporaryPassword: 'welcome2', name: 'Test Student (minor)', isMinor: true },
] as const;

interface MockStudent {
  rollNumber: string;
  name: string;
  temporaryPassword: string;
  password: string | null;
  isMinor: boolean;
  disabled: boolean;
  boundInstallId: string | null;
}

interface MockSession {
  id: string;
  rollNumber: string;
  date: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  trackingFrom: string;
  trackingUntil: string;
  /** Evidence keys already received, for idempotent uploads. */
  evidenceKeys: string[];
  samplesAccepted: number;
  eventsAccepted: number;
}

interface MockState {
  students: Record<string, MockStudent>;
  tokens: Record<string, string>;
  consents: Record<string, { versionId: string; accepted: boolean; at: string }>;
  sessions: MockSession[];
  requests: Record<string, StudentRequest[]>;
  /** Dev tool: today's shift moved to an arbitrary window so check-in can be tried at any hour. */
  shiftOverride: { date: string; start: number; end: number } | null;
}

function initialState(): MockState {
  const students: Record<string, MockStudent> = {};
  for (const a of MOCK_ACCOUNTS) {
    students[a.rollNumber.toUpperCase()] = {
      rollNumber: a.rollNumber,
      name: a.name,
      temporaryPassword: a.temporaryPassword,
      password: null,
      isMinor: a.isMinor,
      disabled: false,
      boundInstallId: null,
    };
  }
  return { students, tokens: {}, consents: {}, sessions: [], requests: {}, shiftOverride: null };
}

// --- persistence ----------------------------------------------------------------------------

let db: SQLite.SQLiteDatabase | null = null;
let cached: MockState | null = null;

function database(): SQLite.SQLiteDatabase {
  if (db) return db;
  db = SQLite.openDatabaseSync('mock-server.db');
  db.execSync('CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL);');
  return db;
}

async function load(): Promise<MockState> {
  if (cached) return cached;
  const row = await database().getFirstAsync<{ json: string }>('SELECT json FROM state WHERE id = 1');
  cached = row ? (JSON.parse(row.json) as MockState) : initialState();
  return cached;
}

async function save(state: MockState): Promise<void> {
  cached = state;
  await database().runAsync(
    'INSERT INTO state (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json',
    JSON.stringify(state),
  );
}

// --- helpers ----------------------------------------------------------------------------------

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const nowIso = () => new Date().toISOString();

/** Minimal structural view of a zod schema, so the app needn't depend on zod directly. */
interface Schema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: { issues: { message: string }[] } };
}

function parse<T>(schema: Schema<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError('invalid-request', result.error.issues.map((i) => i.message).join(' '));
  }
  return result.data;
}

async function studentFor(token: string): Promise<{ state: MockState; student: MockStudent }> {
  const state = await load();
  const roll = state.tokens[token];
  const student = roll ? state.students[roll] : undefined;
  if (!student || student.disabled) throw new ApiError('unauthorized', 'Your session has ended. Please sign in again.');
  return { state, student };
}

function todayWindow(state: MockState, date: string): { start: number; end: number } | null {
  if (state.shiftOverride?.date === date) return state.shiftOverride;
  if (!MOCK_CONFIG.shift.daysOfWeek.includes(dayOfWeek(date))) return null;
  return shiftWindowFor(MOCK_CONFIG.shift, date).shift;
}

function postingFor(window: { start: number; end: number }): TodayPosting {
  const margin = MOCK_CONFIG.checkInMarginMinutes * MINUTE_MS;
  return {
    postingId: MOCK_CONFIG.postingId,
    hospitalName: MOCK_CONFIG.hospitalName,
    siteName: MOCK_CONFIG.siteName,
    wardName: MOCK_CONFIG.wardName,
    shiftStart: new Date(window.start).toISOString(),
    shiftEnd: new Date(window.end).toISOString(),
    checkInOpensAt: new Date(window.start - margin).toISOString(),
    checkInClosesAt: new Date(window.end + margin).toISOString(),
    sampleIntervalSeconds: MOCK_CONFIG.sampleIntervalSeconds,
    site: MOCK_CONFIG.site,
  };
}

function hasConsent(state: MockState, student: MockStudent): boolean {
  const c = state.consents[student.rollNumber.toUpperCase()];
  return c?.versionId === MOCK_CONFIG.consentVersion.id && c.accepted;
}

// --- implementation ---------------------------------------------------------------------------

export function createMockApi(): StudentApi {
  const respond = async <T>(work: () => Promise<T>): Promise<T> => {
    await delay(MOCK_CONFIG.latencyMs);
    return work();
  };

  return {
    label: 'MOCK backend (fake data)',

    login: (rollNumber, password, installId) =>
      respond(async (): Promise<LoginResult> => {
        const state = await load();
        const student = state.students[rollNumber.trim().toUpperCase()];
        if (!student) return { status: 'rejected', reason: 'invalid-credentials' };
        if (student.disabled) return { status: 'rejected', reason: 'account-disabled' };
        if (student.password === null) {
          return password === student.temporaryPassword
            ? { status: 'first-login-required' }
            : { status: 'rejected', reason: 'invalid-credentials' };
        }
        if (password !== student.password) return { status: 'rejected', reason: 'invalid-credentials' };
        if (student.boundInstallId !== installId) return { status: 'rejected', reason: 'device-not-bound' };
        const token = Crypto.randomUUID();
        state.tokens[token] = student.rollNumber.toUpperCase();
        await save(state);
        return {
          status: 'signed-in',
          session: { accessToken: token, rollNumber: student.rollNumber, studentName: student.name },
        };
      }),

    firstLogin: (request) =>
      respond(async (): Promise<BindDeviceResponse> => {
        const r = parse(FirstLoginRequestSchema, request);
        const state = await load();
        const student = state.students[r.rollNumber.toUpperCase()];
        const serverTime = nowIso();
        let response: BindDeviceResponse;
        if (!student || r.temporaryPassword !== student.temporaryPassword) {
          response = { status: 'rejected', reason: 'invalid-credentials', serverTime };
        } else if (student.disabled) {
          response = { status: 'rejected', reason: 'account-disabled', serverTime };
        } else if (student.password !== null) {
          response = { status: 'rejected', reason: 'already-activated', serverTime };
        } else if (student.boundInstallId !== null && student.boundInstallId !== r.device.installId) {
          response = { status: 'pending-approval', serverTime };
        } else {
          student.password = r.newPassword;
          student.boundInstallId = r.device.installId;
          await save(state);
          response = { status: 'bound', deviceId: Crypto.randomUUID(), boundAt: serverTime, serverTime };
        }
        return BindDeviceResponseSchema.parse(response);
      }),

    signOut: (token) =>
      respond(async () => {
        const state = await load();
        delete state.tokens[token];
        await save(state);
      }),

    getConsentStatus: (token) =>
      respond(async (): Promise<ConsentStatus> => {
        const { state, student } = await studentFor(token);
        const c = state.consents[student.rollNumber.toUpperCase()];
        return {
          version: MOCK_CONFIG.consentVersion,
          guardianRequired: student.isMinor,
          accepted: c?.versionId === MOCK_CONFIG.consentVersion.id ? c.accepted : null,
        };
      }),

    submitConsent: (token, record) =>
      respond(async () => {
        const { state, student } = await studentFor(token);
        const r = parse(ConsentRecordSchema, record);
        if (r.consentVersionId !== MOCK_CONFIG.consentVersion.id) {
          throw new ApiError('invalid-request', 'This consent version is no longer current. Reload and read it again.');
        }
        if (r.accepted && student.isMinor && !r.givenByGuardian) {
          throw new ApiError('invalid-request', 'You are under 18, so a parent or guardian must give this consent.');
        }
        state.consents[student.rollNumber.toUpperCase()] = { versionId: r.consentVersionId, accepted: r.accepted, at: nowIso() };
        await save(state);
      }),

    getToday: (token) =>
      respond(async (): Promise<TodayView> => {
        const { state, student } = await studentFor(token);
        const date = localDate();
        const window = todayWindow(state, date);
        const session = [...state.sessions].reverse().find((s) => s.rollNumber === student.rollNumber && s.date === date);
        return {
          serverTime: nowIso(),
          date,
          day: window ? 'scheduled' : 'not-scheduled',
          dayNote: window ? null : 'No posting shift today (placeholder schedule: Mon–Sat).',
          posting: window ? postingFor(window) : null,
          session: session
            ? {
                sessionId: session.id,
                checkedInAt: session.checkedInAt,
                checkedOutAt: session.checkedOutAt,
                trackingFrom: session.trackingFrom,
                trackingUntil: session.trackingUntil,
              }
            : null,
        };
      }),

    checkIn: (token, request) =>
      respond(async (): Promise<CheckInResponse> => {
        const { state, student } = await studentFor(token);
        const r = parse(CheckInRequestSchema, request);
        const now = Date.now();
        const serverTime = new Date(now).toISOString();
        const date = localDate(now);
        const window = todayWindow(state, date);
        const reject = (reason: Extract<CheckInResponse, { status: 'rejected' }>['reason'], sessionId?: string) =>
          CheckInResponseSchema.parse({ status: 'rejected', reason, serverTime, sessionId });

        if (!hasConsent(state, student)) return reject('consent-missing');
        if (student.boundInstallId !== r.installId) return reject('device-not-bound');
        if (!window || r.postingId !== MOCK_CONFIG.postingId) return reject('not-scheduled');
        const open = state.sessions.find((s) => s.rollNumber === student.rollNumber && s.checkedOutAt === null);
        if (open) return reject('already-checked-in', open.id);
        const margin = MOCK_CONFIG.checkInMarginMinutes * MINUTE_MS;
        if (now < window.start - margin || now > window.end + margin) return reject('outside-shift-window');
        if (r.mocked) return reject('mocked-location');
        if (r.accuracyMeters === null || r.accuracyMeters > MOCK_CONFIG.maxAccuracyMeters) return reject('accuracy-too-low');
        // Boundary check skipped: the mock has no real site boundary (MOCK_CONFIG.site is null).

        const session: MockSession = {
          id: Crypto.randomUUID(),
          rollNumber: student.rollNumber,
          date,
          checkedInAt: serverTime,
          checkedOutAt: null,
          trackingFrom: serverTime,
          trackingUntil: new Date(window.end + MOCK_CONFIG.trackingMarginMinutes * MINUTE_MS).toISOString(),
          evidenceKeys: [],
          samplesAccepted: 0,
          eventsAccepted: 0,
        };
        state.sessions.push(session);
        await save(state);
        return CheckInResponseSchema.parse({
          status: 'accepted',
          sessionId: session.id,
          serverTime,
          trackingFrom: session.trackingFrom,
          trackingUntil: session.trackingUntil,
        });
      }),

    checkOut: (token, request) =>
      respond(async (): Promise<CheckOutResponse> => {
        const { state, student } = await studentFor(token);
        const r = parse(CheckOutRequestSchema, request);
        const serverTime = nowIso();
        const reject = (reason: Extract<CheckOutResponse, { status: 'rejected' }>['reason']) =>
          CheckOutResponseSchema.parse({ status: 'rejected', reason, serverTime });
        const session = state.sessions.find((s) => s.id === r.sessionId && s.rollNumber === student.rollNumber);
        if (!session) return reject('session-not-found');
        if (session.checkedOutAt !== null) return reject('already-checked-out');
        if (student.boundInstallId !== r.installId) return reject('device-not-bound');
        if (r.mocked) return reject('mocked-location');
        // Check-out is not refused for poor accuracy or position in the mock; the server's rule is an open question.
        session.checkedOutAt = serverTime;
        await save(state);
        return CheckOutResponseSchema.parse({ status: 'accepted', sessionId: session.id, serverTime });
      }),

    uploadEvidence: (token, batch) =>
      respond(async () => {
        const { state, student } = await studentFor(token);
        const b = parse(EvidenceBatchSchema, batch);
        const session = state.sessions.find((s) => s.id === b.sessionId && s.rollNumber === student.rollNumber);
        if (!session) throw new ApiError('invalid-request', 'Unknown session.');
        const from = Date.parse(session.trackingFrom);
        const until = Math.min(
          Date.parse(session.trackingUntil),
          session.checkedOutAt ? Date.parse(session.checkedOutAt) : Number.POSITIVE_INFINITY,
        );
        const seen = new Set(session.evidenceKeys);
        const count = (items: { key: string; at: string }[]) => {
          const c = { accepted: 0, duplicates: 0, outsideWindow: 0 };
          for (const item of items) {
            const at = Date.parse(item.at);
            if (at < from || at > until) c.outsideWindow += 1;
            else if (seen.has(item.key)) c.duplicates += 1;
            else {
              seen.add(item.key);
              c.accepted += 1;
            }
          }
          return c;
        };
        const samples = count(b.samples.map((s) => ({ key: `s:${s.recordedAt}`, at: s.recordedAt })));
        const geofenceEvents = count(
          b.geofenceEvents.map((e) => ({ key: `g:${e.occurredAt}:${e.type}`, at: e.occurredAt })),
        );
        // The mock keeps only counts and dedupe keys, never the coordinates.
        session.evidenceKeys = [...seen];
        session.samplesAccepted += samples.accepted;
        session.eventsAccepted += geofenceEvents.accepted;
        await save(state);
        return EvidenceBatchResultSchema.parse({ sessionId: session.id, serverTime: nowIso(), samples, geofenceEvents });
      }),

    getHistory: (token) =>
      respond(async (): Promise<HistoryDay[]> => {
        const { state, student } = await studentFor(token);
        const today = localDate();
        const days: HistoryDay[] = [];
        const own = state.sessions.filter((s) => s.rollNumber === student.rollNumber);
        for (const date of [...new Set(own.map((s) => s.date))].sort().reverse()) {
          const sessions = own.filter((s) => s.date === date);
          const samples = sessions.reduce((n, s) => n + s.samplesAccepted, 0);
          days.push({
            date,
            hospitalName: MOCK_CONFIG.hospitalName,
            status: 'pending',
            checkedInAt: sessions[0]?.checkedInAt ?? null,
            checkedOutAt: sessions[sessions.length - 1]?.checkedOutAt ?? null,
            presentRatio: null,
            flaggedForReview: false,
            note: `Result is computed by the server after the shift. Mock received ${samples} location sample(s).`,
          });
        }
        // Clearly fake examples so the list layout can be checked.
        const samples: { offset: number; status: HistoryDay['status']; ratio: number | null; flagged: boolean }[] = [
          { offset: -7, status: 'present', ratio: 0.92, flagged: false },
          { offset: -8, status: 'partial', ratio: 0.77, flagged: true },
          { offset: -9, status: 'absent', ratio: 0.1, flagged: false },
          { offset: -10, status: 'holiday', ratio: null, flagged: false },
        ];
        for (const s of samples) {
          days.push({
            date: addDays(today, s.offset),
            hospitalName: s.status === 'holiday' ? null : MOCK_CONFIG.hospitalName,
            status: s.status,
            checkedInAt: null,
            checkedOutAt: null,
            presentRatio: s.ratio,
            flaggedForReview: s.flagged,
            note: 'Sample data (mock).',
          });
        }
        return days;
      }),

    listExceptionTypes: (token) =>
      respond(async () => {
        await studentFor(token);
        return MOCK_CONFIG.exceptionTypes;
      }),

    submitException: (token, request) =>
      respond(async () => {
        const { state, student } = await studentFor(token);
        const r = parse(ExceptionRequestSchema, request);
        const type = MOCK_CONFIG.exceptionTypes.find((t) => t.id === r.exceptionTypeId);
        if (!type) throw new ApiError('invalid-request', 'Unknown exception type.');
        const item: StudentRequest = {
          id: Crypto.randomUUID(),
          kind: 'exception',
          title: `${type.name}: ${formatLocalDate(localDate(Date.parse(r.startsAt)))} – ${formatLocalDate(localDate(Date.parse(r.endsAt)))}`,
          status: 'requested',
          createdAt: nowIso(),
        };
        const key = student.rollNumber.toUpperCase();
        state.requests[key] = [item, ...(state.requests[key] ?? [])];
        await save(state);
        return item;
      }),

    submitGrievance: (token, grievance) =>
      respond(async () => {
        const { state, student } = await studentFor(token);
        const g = parse(GrievanceSchema, grievance);
        const item: StudentRequest = {
          id: Crypto.randomUUID(),
          kind: 'grievance',
          title: g.subject,
          status: 'open',
          createdAt: nowIso(),
        };
        const key = student.rollNumber.toUpperCase();
        state.requests[key] = [item, ...(state.requests[key] ?? [])];
        await save(state);
        return item;
      }),

    listRequests: (token) =>
      respond(async () => {
        const { state, student } = await studentFor(token);
        return state.requests[student.rollNumber.toUpperCase()] ?? [];
      }),
  };
}

// --- dev tools (mock only) ----------------------------------------------------------------------

/** Moves today's placeholder shift so it started 5 minutes ago and lasts `minutes`. */
export async function mockMoveShiftToNow(minutes = 120): Promise<void> {
  const state = await load();
  const start = Date.now() - 5 * MINUTE_MS;
  state.shiftOverride = { date: localDate(), start, end: start + minutes * MINUTE_MS };
  await save(state);
}

/** Ends today's placeholder shift 1 minute from now, to see tracking stop at shift end (D15). */
export async function mockEndShiftSoon(): Promise<void> {
  const state = await load();
  const end = Date.now() + MINUTE_MS;
  state.shiftOverride = { date: localDate(), start: Math.min(end - 60 * MINUTE_MS, state.shiftOverride?.start ?? end), end };
  for (const s of state.sessions) {
    if (s.checkedOutAt === null) s.trackingUntil = new Date(end).toISOString();
  }
  await save(state);
}

/** Wipes the mock server: accounts return to their temporary passwords and unbound phones. */
export async function mockReset(): Promise<void> {
  await save(initialState());
}
