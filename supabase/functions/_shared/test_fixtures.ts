/** Obviously fake fixtures for unit tests (mirrors supabase/seed.sql placeholders). */
import { encodeEwkbHex } from './geometry.ts';
import type { PolicyRow, PostingRow, ShiftTemplateRow, SiteRow, StudentRow } from './rows.ts';

export const IDS = {
  university: '00000000-0000-4000-8000-000000000101',
  batch: '00000000-0000-4000-8000-000000000104',
  otherBatch: '00000000-0000-4000-8000-000000000105',
  student: '00000000-0000-4000-8000-000000000201',
  user: '00000000-0000-4000-8000-0000000002aa',
  hospital: '00000000-0000-4000-8000-000000000301',
  site: '00000000-0000-4000-8000-000000000311',
  ward: '00000000-0000-4000-8000-000000000321',
  template: '00000000-0000-4000-8000-000000000401',
  nightTemplate: '00000000-0000-4000-8000-000000000402',
  batchPosting: '00000000-0000-4000-8000-000000000501',
  personalPosting: '00000000-0000-4000-8000-000000000502',
  policy: '00000000-0000-4000-8000-000000000601',
  device: '00000000-0000-4000-8000-000000000701',
  install: '11111111-1111-4111-8111-111111111111',
  otherInstall: '22222222-2222-4222-8222-222222222222',
  session: '00000000-0000-4000-8000-000000000801',
} as const;

/** ~220 m square at Null Island, closed ring (as PostGIS returns it). */
export const SQUARE = [
  { latitude: 0, longitude: 0 },
  { latitude: 0, longitude: 0.002 },
  { latitude: 0.002, longitude: 0.002 },
  { latitude: 0.002, longitude: 0 },
  { latitude: 0, longitude: 0 },
];
export const INSIDE = { latitude: 0.001, longitude: 0.001 };
export const FAR_OUTSIDE = { latitude: 0.01, longitude: 0.01 };

export const student = (over: Partial<StudentRow> = {}): StudentRow => ({
  id: IDS.student,
  user_id: IDS.user,
  roll_no: 'PLACEHOLDER-001',
  status: 'active',
  dob: '2004-01-01',
  batch_org_unit_id: IDS.batch,
  account_activated_at: '2026-11-01T00:00:00.000Z',
  ...over,
});

export const dayTemplate = (over: Partial<ShiftTemplateRow> = {}): ShiftTemplateRow => ({
  id: IDS.template,
  start_time: '09:00:00',
  end_time: '16:00:00',
  days_of_week: [1, 2, 3, 4, 5, 6], // ISO Mon-Sat
  breaks: [{ label: 'PLACEHOLDER break', start: '13:00', end: '13:45' }],
  late_grace_minutes: 10,
  tracking_margin_minutes: 15,
  timezone: 'Asia/Kolkata',
  ...over,
});

export const posting = (over: Partial<PostingRow> = {}): PostingRow => ({
  id: IDS.batchPosting,
  org_unit_id: IDS.batch,
  student_id: null,
  hospital_id: IDS.hospital,
  site_id: null,
  ward_id: IDS.ward,
  shift_template_id: IDS.template,
  start_date: '2026-12-01',
  end_date: '2026-12-31',
  created_at: '2026-11-20T00:00:00.000Z',
  ...over,
});

export const siteRow = (over: Partial<SiteRow> = {}): SiteRow => ({
  id: IDS.site,
  hospital_id: IDS.hospital,
  boundary: encodeEwkbHex({ kind: 'polygon', rings: [SQUARE] }),
  accuracy_margin_m: 25,
  active: true,
  ...over,
});

export const policyRow = (over: Partial<PolicyRow> = {}): PolicyRow => ({
  id: IDS.policy,
  name: 'PLACEHOLDER default policy',
  bands: [
    { label: 'Full day', min_percent: 80, credit: 1 },
    { label: 'Half day', min_percent: 75, credit: 0.5 },
    { label: 'Absent', min_percent: 0, credit: 0 },
  ],
  selfie_checks_per_shift: 0,
  response_window_minutes: 10,
  qr_required: false,
  max_gap_minutes: 30,
  unknown_counts_as: 'absent',
  active: true,
  ...over,
});

/** Instant of a local IST wall-clock time on a date. */
export function ist(date: string, hhmm: string): number {
  return Date.parse(`${date}T${hhmm}:00+05:30`);
}
