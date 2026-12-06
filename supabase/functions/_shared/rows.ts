/**
 * Row shapes as selected from the tables in supabase/migrations (snake_case, PostgREST JSON),
 * and their mapping onto the types in packages/shared. Only the columns the functions use.
 */
import type {
  ApprovedLeave,
  AttendancePolicy,
  ExceptionType,
  Holiday,
  LocalBreak,
  OrgUnit,
  PolicyAssignment,
  ShiftTemplate,
  Site,
} from '@cpm/shared';
import { parsePolygon } from './geometry.ts';

export interface StudentRow {
  id: string;
  user_id: string | null;
  roll_no: string;
  status: 'active' | 'suspended' | 'graduated' | 'withdrawn';
  dob: string;
  batch_org_unit_id: string;
  account_activated_at: string | null;
}
export const STUDENT_COLUMNS = 'id,user_id,roll_no,status,dob,batch_org_unit_id,account_activated_at';

export interface DeviceRow {
  id: string;
  student_id: string;
  device_key: string;
  status: 'active' | 'revoked' | 'replaced';
  bound_at: string;
}
export const DEVICE_COLUMNS = 'id,student_id,device_key,status,bound_at';

export interface OrgUnitRow {
  id: string;
  parent_id: string | null;
}

export interface PostingRow {
  id: string;
  org_unit_id: string | null;
  student_id: string | null;
  hospital_id: string;
  site_id: string | null;
  ward_id: string | null;
  shift_template_id: string;
  start_date: string;
  end_date: string;
  created_at: string;
}
export const POSTING_COLUMNS =
  'id,org_unit_id,student_id,hospital_id,site_id,ward_id,shift_template_id,start_date,end_date,created_at';

export interface ShiftTemplateRow {
  id: string;
  start_time: string; // "HH:MM:SS"
  end_time: string;
  days_of_week: number[]; // ISO: 1 = Monday ... 7 = Sunday
  breaks: { label?: string; start: string; end: string }[];
  late_grace_minutes: number;
  tracking_margin_minutes: number;
  timezone: string;
}
export const SHIFT_TEMPLATE_COLUMNS =
  'id,start_time,end_time,days_of_week,breaks,late_grace_minutes,tracking_margin_minutes,timezone';

export interface HolidayRow {
  id: string;
  date: string;
  name: string;
  scope: 'global' | 'org_unit' | 'hospital';
  org_unit_id: string | null;
  hospital_id: string | null;
}
export const HOLIDAY_COLUMNS = 'id,date,name,scope,org_unit_id,hospital_id';

export interface LeaveRow {
  id: string;
  student_id: string;
  start_date: string;
  end_date: string;
  reason: string | null;
}
export const LEAVE_COLUMNS = 'id,student_id,start_date,end_date,reason';

export interface SiteRow {
  id: string;
  hospital_id: string;
  boundary: unknown; // hex EWKB (or GeoJSON)
  accuracy_margin_m: number;
  active: boolean;
}
export const SITE_COLUMNS = 'id,hospital_id,boundary,accuracy_margin_m,active';

export interface PolicyRow {
  id: string;
  name: string;
  bands: { label: string; min_percent: number; credit: number }[];
  selfie_checks_per_shift: number;
  response_window_minutes: number;
  qr_required: boolean;
  max_gap_minutes: number;
  unknown_counts_as: 'absent' | 'excluded';
  active: boolean;
}
export const POLICY_COLUMNS =
  'id,name,bands,selfie_checks_per_shift,response_window_minutes,qr_required,max_gap_minutes,unknown_counts_as,active';

export interface PolicyAssignmentRow {
  id: string;
  policy_id: string;
  target_type: 'org_unit' | 'hospital' | 'posting';
  org_unit_id: string | null;
  hospital_id: string | null;
  posting_id: string | null;
  priority: number;
}
export const POLICY_ASSIGNMENT_COLUMNS = 'id,policy_id,target_type,org_unit_id,hospital_id,posting_id,priority';

export interface ExceptionTypeRow {
  id: string;
  name: string;
  alternate_site_allowed: boolean;
  counts_as_excused: boolean;
}
export const EXCEPTION_TYPE_COLUMNS = 'id,name,alternate_site_allowed,counts_as_excused';

export interface ExceptionRow {
  id: string;
  exception_type_id: string;
  student_id: string | null;
  org_unit_id: string | null;
  starts_at: string;
  ends_at: string;
  alternate_site_id: string | null;
  alternate_boundary: unknown | null;
  alternate_accuracy_margin_m: number | null;
}
export const EXCEPTION_COLUMNS =
  'id,exception_type_id,student_id,org_unit_id,starts_at,ends_at,alternate_site_id,alternate_boundary,alternate_accuracy_margin_m';

// --------------------------------------------------------------------------------------------
// Mapping onto packages/shared
// --------------------------------------------------------------------------------------------

/** Postgres ISO day (1 = Mon .. 7 = Sun) to the shared convention (0 = Sun .. 6 = Sat). */
export function isoDowToJs(isoDow: number): number {
  return isoDow % 7;
}

export function toShiftTemplate(row: ShiftTemplateRow): ShiftTemplate {
  return {
    id: row.id,
    startTime: row.start_time.slice(0, 5),
    endTime: row.end_time.slice(0, 5),
    daysOfWeek: row.days_of_week.map(isoDowToJs),
    breaks: (row.breaks ?? []).map((b): LocalBreak => ({ start: b.start, end: b.end, label: b.label })),
    lateGraceMinutes: row.late_grace_minutes,
    timeZone: row.timezone,
  };
}

export function toHoliday(row: HolidayRow): Holiday {
  const scope: Holiday['scope'] = row.scope === 'org_unit'
    ? { kind: 'orgUnit', orgUnitId: row.org_unit_id! }
    : row.scope === 'hospital'
    ? { kind: 'hospital', hospitalId: row.hospital_id! }
    : { kind: 'global' };
  return { id: row.id, date: row.date, name: row.name, scope };
}

export function toLeave(row: LeaveRow): ApprovedLeave {
  return { id: row.id, startDate: row.start_date, endDate: row.end_date, reason: row.reason ?? undefined };
}

export function toOrgUnit(row: OrgUnitRow): OrgUnit {
  return { id: row.id, parentId: row.parent_id };
}

export function toSite(row: Pick<SiteRow, 'boundary' | 'accuracy_margin_m'>): Site {
  return {
    boundary: { kind: 'polygon', vertices: parsePolygon(row.boundary) },
    maxAccuracyMarginMeters: Number(row.accuracy_margin_m),
  };
}

export function toPolicy(row: PolicyRow): AttendancePolicy {
  return {
    id: row.id,
    name: row.name,
    bands: row.bands.map((b) => ({ label: b.label, minPercent: Number(b.min_percent), credit: Number(b.credit) })),
    selfieChecksPerShift: row.selfie_checks_per_shift,
    responseWindowMinutes: row.response_window_minutes,
    qrRequired: row.qr_required,
    maxGapMinutes: row.max_gap_minutes,
    unknownCountsAs: row.unknown_counts_as,
    // No column for reviewMarginPercent yet: no borderline flag until one exists.
  };
}

export function toPolicyAssignment(row: PolicyAssignmentRow): PolicyAssignment {
  const target: PolicyAssignment['target'] = row.target_type === 'org_unit'
    ? { kind: 'orgUnit', orgUnitId: row.org_unit_id! }
    : row.target_type === 'hospital'
    ? { kind: 'hospital', hospitalId: row.hospital_id! }
    : { kind: 'posting', postingId: row.posting_id! };
  return { id: row.id, policyId: row.policy_id, target, priority: row.priority };
}

export function toExceptionType(row: ExceptionTypeRow): ExceptionType {
  return {
    id: row.id,
    name: row.name,
    countsAsExcused: row.counts_as_excused,
    usesAlternateSite: row.alternate_site_allowed,
  };
}
