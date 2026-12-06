/**
 * Dashboard-side shapes of the D11 configuration model.
 *
 * These mirror what the Supabase tables will hold. Anything the attendance computation needs
 * (bands, policies, policy assignments, shift templates, holidays, exception types, geometry)
 * comes from `@cpm/shared`, so the app, the dashboard and the server agree on it. The
 * dashboard only adds display fields (names, sort order) on top.
 */
import type {
  ApprovedLeave as SharedApprovedLeave,
  AttendanceBand,
  AttendancePolicy,
  ExceptionType as SharedExceptionType,
  Holiday,
  HolidayScope,
  LatLng,
  LocalBreak,
  OrgUnit as SharedOrgUnit,
  PolicyAssignment,
  PolicyTarget,
  ShiftTemplate as SharedShiftTemplate,
  SiteBoundary,
} from '@cpm/shared';

export type {
  AttendanceBand,
  AttendancePolicy,
  Holiday,
  HolidayScope,
  LatLng,
  LocalBreak,
  PolicyAssignment,
  PolicyTarget,
  SiteBoundary,
};

export type Id = string;

/** Calendar date in IST, `YYYY-MM-DD`. */
export type IsoDate = string;

/** Wall-clock time of day in IST, `HH:mm` (24-hour). */
export type TimeOfDay = string;

/** 0 = Sunday … 6 = Saturday. */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

interface Entity {
  id: Id;
}

/** Any admin-defined unit: university, college, department, program, batch, … */
export interface OrgUnit extends SharedOrgUnit {
  /** Free-text type label chosen by the admin (e.g. "College", "Batch"). */
  type: string;
  name: string;
  /** Position among siblings. */
  sortOrder: number;
}

export interface Hospital extends Entity {
  name: string;
  address: string;
  notes: string;
}

/** A campus or building of a hospital. Students must be inside its boundary. */
export interface Site extends Entity {
  hospitalId: Id;
  name: string;
  /** Null until the admin draws one on the map. */
  boundary: SiteBoundary | null;
  /** Largest GPS error forgiven at the edge, in metres. */
  maxAccuracyMarginMeters: number;
}

export interface Ward extends Entity {
  siteId: Id;
  name: string;
  /**
   * The QR secret itself is generated and kept on the server (Edge Function); the dashboard
   * only learns when it was last rotated.
   */
  qrSecretRotatedAt: string | null;
}

/** A shift template with a display name. Times are IST wall-clock `HH:MM`. */
export interface ShiftTemplate extends SharedShiftTemplate {
  name: string;
}

export type PostingTarget = { kind: 'orgUnit'; orgUnitId: Id } | { kind: 'student'; studentId: Id };

export interface Posting extends Entity {
  target: PostingTarget;
  hospitalId: Id;
  wardId: Id | null;
  startDate: IsoDate;
  endDate: IsoDate;
  shiftTemplateId: Id;
}

/** An exception type plus whether students may request it themselves in the app. */
export interface ExceptionType extends SharedExceptionType {
  studentCanRequest: boolean;
}

/** Approved leave for one student: whole IST days, both ends inclusive. */
export interface StudentLeave extends SharedApprovedLeave {
  studentId: Id;
  reason: string;
}

export type ExceptionRequestStatus = 'requested' | 'approved' | 'rejected';

/** A request (or admin-scheduled exception) for a student or a whole batch / org unit. */
export interface ExceptionRequest extends Entity {
  target: PostingTarget;
  typeId: Id;
  /** UTC ISO-8601 timestamp (D16); displayed in IST. */
  startsAt: string;
  /** UTC ISO-8601 timestamp (D16); displayed in IST. */
  endsAt: string;
  reason: string;
  status: ExceptionRequestStatus;
  /** UTC ISO-8601 time of the last approve / reject, null while requested. */
  decidedAt: string | null;
}

export type CustomFieldType = 'text' | 'number' | 'date' | 'select';

export interface CustomFieldDef extends Entity {
  /** Stable key used in imports and stored values. */
  key: string;
  label: string;
  type: CustomFieldType;
  /** Choices for `select` fields. */
  options: string[];
  required: boolean;
}

export interface Student extends Entity {
  rollNumber: string;
  fullName: string;
  /** Usually a batch, but any org unit is allowed. */
  orgUnitId: Id;
  dateOfBirth: IsoDate | null;
  phone: string;
  email: string;
  status: 'active' | 'inactive';
  /** Values keyed by `CustomFieldDef.key`. */
  custom: Record<string, string>;
}

/** Every collection the dashboard reads and writes. */
export interface CollectionMap {
  orgUnits: OrgUnit;
  hospitals: Hospital;
  sites: Site;
  wards: Ward;
  shiftTemplates: ShiftTemplate;
  postings: Posting;
  policies: AttendancePolicy;
  policyAssignments: PolicyAssignment;
  holidays: Holiday;
  exceptionTypes: ExceptionType;
  leaves: StudentLeave;
  exceptionRequests: ExceptionRequest;
  customFields: CustomFieldDef;
  students: Student;
}

export type CollectionName = keyof CollectionMap;
