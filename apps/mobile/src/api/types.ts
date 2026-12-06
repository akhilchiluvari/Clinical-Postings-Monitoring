import type {
  BindDeviceResponse,
  CheckInRequest,
  CheckInResponse,
  CheckOutRequest,
  CheckOutResponse,
  ConsentRecord,
  DailyStatus,
  EvidenceBatch,
  EvidenceBatchResult,
  ExceptionRequest,
  FirstLoginRequest,
  Grievance,
  LatLng,
} from '@cpm/shared';

/**
 * What the student app needs from the backend. `mock.ts` implements it with fake data; a Supabase
 * implementation (Auth + Edge Functions, D8) will replace it without the screens changing.
 *
 * Request/response shapes that already exist in `@cpm/shared/api` are reused as-is. The read
 * models below (today, history, consent status, requests) have no shared schema yet; they are
 * app-local until the Edge Functions settle them, then they should move to `packages/shared`.
 */

export interface AuthSession {
  accessToken: string;
  rollNumber: string;
  studentName: string;
}

export type LoginResult =
  | { status: 'signed-in'; session: AuthSession }
  /** The account still has its temporary password: go to first login (set password + bind device). */
  | { status: 'first-login-required' }
  | { status: 'rejected'; reason: 'invalid-credentials' | 'account-disabled' | 'device-not-bound' | 'device-revoked' };

export interface ConsentStatus {
  version: { id: string; label: string };
  /** Server decides from date of birth; true means a guardian must consent (D15). */
  guardianRequired: boolean;
  /** The student's current answer for this version, or null if never answered. */
  accepted: boolean | null;
}

export interface TodaySite {
  /** Geofence region id (the site id), as used in GeofenceEventUpload.regionId. */
  regionId: string;
  /** Circle approximating the site boundary for OS geofencing; the server still judges against the real polygon. */
  center: LatLng;
  radiusMeters: number;
}

export interface TodayPosting {
  postingId: string;
  hospitalName: string;
  siteName: string;
  wardName: string | null;
  shiftStart: string;
  shiftEnd: string;
  /** Check-in is accepted in [checkInOpensAt, checkInClosesAt] (shift window plus a configured margin). */
  checkInOpensAt: string;
  checkInClosesAt: string;
  /** How often the phone records a sample while tracking (from configuration, D12). */
  sampleIntervalSeconds: number;
  /** Null when the site has no boundary configured yet; the app then records samples only. */
  site: TodaySite | null;
}

export interface TodaySession {
  sessionId: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  trackingFrom: string;
  trackingUntil: string;
}

export interface TodayView {
  serverTime: string;
  /** Local (IST) date. */
  date: string;
  day: 'scheduled' | 'not-scheduled' | 'holiday' | 'leave';
  /** Holiday name or leave reason, when relevant. */
  dayNote: string | null;
  posting: TodayPosting | null;
  session: TodaySession | null;
}

export interface HistoryDay {
  date: string;
  hospitalName: string | null;
  /** Server-computed result (D10), or `pending` until the end-of-shift / nightly job has run. */
  status: DailyStatus | 'pending';
  checkedInAt: string | null;
  checkedOutAt: string | null;
  /** Presence ratio 0–1 the server computed, when available. */
  presentRatio: number | null;
  flaggedForReview: boolean;
  note: string | null;
}

export interface ExceptionType {
  id: string;
  name: string;
}

export interface StudentRequest {
  id: string;
  kind: 'exception' | 'grievance';
  title: string;
  status: 'requested' | 'approved' | 'rejected' | 'open' | 'resolved';
  createdAt: string;
}

export type ApiErrorCode = 'unauthorized' | 'invalid-request' | 'network' | 'server';

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface StudentApi {
  /** Human-readable name of the backend, shown in the UI so a mock build is never mistaken for production. */
  readonly label: string;

  login(rollNumber: string, password: string, installId: string): Promise<LoginResult>;
  /** Set the student's own password and bind this phone (D13.6, D14). */
  firstLogin(request: FirstLoginRequest): Promise<BindDeviceResponse>;
  signOut(token: string): Promise<void>;

  getConsentStatus(token: string): Promise<ConsentStatus>;
  submitConsent(token: string, record: ConsentRecord): Promise<void>;

  getToday(token: string): Promise<TodayView>;
  checkIn(token: string, request: CheckInRequest): Promise<CheckInResponse>;
  checkOut(token: string, request: CheckOutRequest): Promise<CheckOutResponse>;
  uploadEvidence(token: string, batch: EvidenceBatch): Promise<EvidenceBatchResult>;

  getHistory(token: string): Promise<HistoryDay[]>;

  listExceptionTypes(token: string): Promise<ExceptionType[]>;
  submitException(token: string, request: ExceptionRequest): Promise<StudentRequest>;
  submitGrievance(token: string, grievance: Grievance): Promise<StudentRequest>;
  listRequests(token: string): Promise<StudentRequest[]>;
}
