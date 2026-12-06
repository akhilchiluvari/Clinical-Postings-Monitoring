import type { SupabaseClient } from '@supabase/supabase-js';
import { check, isUniqueViolation } from '../_shared/clients.ts';
import { pointEwkt } from '../_shared/geometry.ts';
import { supabasePresenceRepo } from '../_shared/presence_db.ts';
import {
  EXCEPTION_COLUMNS,
  type ExceptionRow,
  HOLIDAY_COLUMNS,
  type HolidayRow,
  LEAVE_COLUMNS,
  type LeaveRow,
  POSTING_COLUMNS,
  type PostingRow,
  SHIFT_TEMPLATE_COLUMNS,
  type ShiftTemplateRow,
} from '../_shared/rows.ts';
import type { CheckInRepo } from './core.ts';

/** Batch and ancestor units of a student, nearest first (public.org_unit_ancestors). */
export async function ancestryOf(db: SupabaseClient, orgUnitId: string): Promise<string[]> {
  const rows = check(
    await db.rpc('org_unit_ancestors', { p_org_unit_id: orgUnitId }),
    'org_unit_ancestors',
  ) as { org_unit_id: string; depth: number }[];
  return [...rows].sort((a, b) => a.depth - b.depth).map((r) => r.org_unit_id);
}

/** PostgREST `in.(...)` list; uuids need no quoting. */
function inList(ids: readonly string[]): string {
  return `(${ids.join(',')})`;
}

export function supabaseCheckInRepo(db: SupabaseClient): CheckInRepo {
  return {
    ...supabasePresenceRepo(db),
    async activeConsents(studentId) {
      const rows = check(
        await db
          .from('consents')
          .select('given_by_guardian,consent_versions(published_at,retired_at)')
          .eq('student_id', studentId)
          .is('withdrawn_at', null),
        'consents',
      ) as unknown as {
        given_by_guardian: boolean;
        consent_versions: { published_at: string | null; retired_at: string | null } | null;
      }[];
      const nowMs = Date.now();
      return rows.map((r) => ({
        givenByGuardian: r.given_by_guardian,
        versionCurrent: !!r.consent_versions?.published_at &&
          Date.parse(r.consent_versions.published_at) <= nowMs &&
          (!r.consent_versions.retired_at || Date.parse(r.consent_versions.retired_at) > nowMs),
      }));
    },
    async loadSchedule(student, fromDate, toDate) {
      const ancestry = await ancestryOf(db, student.batch_org_unit_id);
      const postings = check(
        await db
          .from('postings')
          .select(POSTING_COLUMNS)
          .or(`student_id.eq.${student.id},org_unit_id.in.${inList(ancestry)}`)
          .lte('start_date', toDate)
          .gte('end_date', fromDate),
        'postings',
      ) as PostingRow[];
      const templateIds = [...new Set(postings.map((p) => p.shift_template_id))];
      const hospitalIds = [...new Set(postings.map((p) => p.hospital_id))];
      const templates = templateIds.length === 0 ? [] : check(
        await db.from('shift_templates').select(SHIFT_TEMPLATE_COLUMNS).in('id', templateIds).eq('active', true),
        'shift templates',
      ) as ShiftTemplateRow[];
      const holidays = check(
        await db
          .from('holidays')
          .select(HOLIDAY_COLUMNS)
          .gte('date', fromDate)
          .lte('date', toDate)
          .or(
            [
              'scope.eq.global',
              `org_unit_id.in.${inList(ancestry)}`,
              ...(hospitalIds.length ? [`hospital_id.in.${inList(hospitalIds)}`] : []),
            ].join(','),
          ),
        'holidays',
      ) as HolidayRow[];
      const leaves = check(
        await db
          .from('leaves')
          .select(LEAVE_COLUMNS)
          .eq('student_id', student.id)
          .eq('status', 'approved')
          .lte('start_date', toDate)
          .gte('end_date', fromDate),
        'leaves',
      ) as LeaveRow[];
      return { ancestry, postings, templates, holidays, leaves };
    },
    async getOpenSession(studentId) {
      const rows = check(
        await db
          .from('shift_sessions')
          .select('id,check_in_at,tracking_until')
          .eq('student_id', studentId)
          .is('check_out_at', null)
          .limit(1),
        'open session',
      ) as { id: string; check_in_at: string; tracking_until: string }[];
      return rows[0] ?? null;
    },
    async closeStaleSession(sessionId, checkOutAtIso) {
      check(
        await db
          .from('shift_sessions')
          .update({ check_out_at: checkOutAtIso, check_out_reason: 'timeout' })
          .eq('id', sessionId)
          .is('check_out_at', null),
        'close stale session',
      );
    },
    async activeSiteIds(hospitalId) {
      const rows = check(
        await db.from('sites').select('id').eq('hospital_id', hospitalId).eq('active', true).order('name'),
        'sites',
      ) as { id: string }[];
      return rows.map((r) => r.id);
    },
    async alternatePlaces(studentId, ancestry, atIso) {
      const rows = check(
        await db
          .from('exceptions')
          .select(`${EXCEPTION_COLUMNS},exception_types!inner(alternate_site_allowed)`)
          .eq('status', 'approved')
          .eq('exception_types.alternate_site_allowed', true)
          .or(`student_id.eq.${studentId},org_unit_id.in.${inList(ancestry)}`)
          .lte('starts_at', atIso)
          .gt('ends_at', atIso),
        'exceptions',
      ) as unknown as ExceptionRow[];
      return rows.map((r) => ({
        exceptionId: r.id,
        siteId: r.alternate_site_id,
        boundary: r.alternate_boundary,
        marginMeters: r.alternate_accuracy_margin_m,
      }));
    },
    async insertSession(session) {
      const { data, error } = await db
        .from('shift_sessions')
        .insert({ ...session, check_in_position: pointEwkt(session.check_in_position) })
        .select('id')
        .single();
      if (isUniqueViolation(error)) return null;
      if (error) throw new Error(`insert session: ${error.message}`);
      return data as { id: string };
    },
  };
}
