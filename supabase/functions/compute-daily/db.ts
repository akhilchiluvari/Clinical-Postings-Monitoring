import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays } from '@cpm/shared';
import { check } from '../_shared/clients.ts';
import {
  EXCEPTION_COLUMNS,
  EXCEPTION_TYPE_COLUMNS,
  HOLIDAY_COLUMNS,
  LEAVE_COLUMNS,
  POLICY_ASSIGNMENT_COLUMNS,
  POLICY_COLUMNS,
  POSTING_COLUMNS,
  SHIFT_TEMPLATE_COLUMNS,
  SITE_COLUMNS,
  STUDENT_COLUMNS,
} from '../_shared/rows.ts';
import type { CheckRow, ComputeDailyRepo, DayDataset, SampleRow, SessionRow } from './core.ts';

const PAGE = 1000; // matches [api] max_rows in config.toml
const IN_CHUNK = 100; // ids per `in.(...)` filter, keeps URLs short
const WRITE_CHUNK = 200;

type Query = {
  range(from: number, to: number): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
};

/** Reads every row of a query in pages of PAGE. The query must have a stable order. */
async function all<T>(what: string, build: () => Query): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0;; from += PAGE) {
    const rows = check(await build().range(from, from + PAGE - 1), what) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function byIds<T>(what: string, ids: readonly string[], build: (ids: string[]) => Query): Promise<T[]> {
  const out: T[] = [];
  for (const part of chunks([...new Set(ids)], IN_CHUNK)) out.push(...(await all<T>(what, () => build(part))));
  return out;
}

export function supabaseComputeDailyRepo(db: SupabaseClient): ComputeDailyRepo {
  return {
    async loadDataset(date, studentIds) {
      const students = studentIds
        ? await byIds<DayDataset['students'][number]>(
          'students',
          studentIds,
          (ids) => db.from('students').select(STUDENT_COLUMNS).in('id', ids).order('id'),
        )
        : await all<DayDataset['students'][number]>(
          'students',
          () => db.from('students').select(STUDENT_COLUMNS).eq('status', 'active').order('id'),
        );
      const ids = students.map((s) => s.id);

      const [orgUnits, postings, holidays, policies, assignments, sites, exceptionTypes] = await Promise.all([
        all<DayDataset['orgUnits'][number]>('org units', () => db.from('org_units').select('id,parent_id').order('id')),
        all<DayDataset['postings'][number]>(
          'postings',
          () => db.from('postings').select(POSTING_COLUMNS).lte('start_date', date).gte('end_date', date).order('id'),
        ),
        all<DayDataset['holidays'][number]>(
          'holidays',
          () => db.from('holidays').select(HOLIDAY_COLUMNS).eq('date', date).order('id'),
        ),
        all<DayDataset['policies'][number]>(
          'policies',
          () => db.from('attendance_policies').select(POLICY_COLUMNS).order('id'),
        ),
        all<DayDataset['assignments'][number]>(
          'policy assignments',
          () => db.from('policy_assignments').select(POLICY_ASSIGNMENT_COLUMNS).order('id'),
        ),
        all<DayDataset['sites'][number]>('sites', () => db.from('sites').select(SITE_COLUMNS).order('id')),
        all<DayDataset['exceptionTypes'][number]>(
          'exception types',
          () => db.from('exception_types').select(EXCEPTION_TYPE_COLUMNS).order('id'),
        ),
      ]);

      const templateIds = postings.map((p) => p.shift_template_id);
      // Generous UTC range around the local date: covers night shifts and any time zone.
      const rangeStart = `${addDays(date, -1)}T00:00:00Z`;
      const rangeEnd = `${addDays(date, 3)}T00:00:00Z`;

      const [templates, leaves, exceptions, sessions, existing] = await Promise.all([
        byIds<DayDataset['templates'][number]>(
          'shift templates',
          templateIds,
          (part) => db.from('shift_templates').select(SHIFT_TEMPLATE_COLUMNS).in('id', part).order('id'),
        ),
        byIds<DayDataset['leaves'][number]>(
          'leaves',
          ids,
          (part) =>
            db.from('leaves').select(LEAVE_COLUMNS).in('student_id', part).eq('status', 'approved')
              .lte('start_date', date).gte('end_date', date).order('id'),
        ),
        all<DayDataset['exceptions'][number]>(
          'exceptions',
          () =>
            db.from('exceptions').select(EXCEPTION_COLUMNS).eq('status', 'approved')
              .lt('starts_at', rangeEnd).gt('ends_at', rangeStart).order('id'),
        ),
        byIds<SessionRow>(
          'sessions',
          ids,
          (part) =>
            db.from('shift_sessions').select('id,student_id,posting_id,site_id,tracking_until,check_in_at,check_out_at')
              .in('student_id', part).eq('shift_date', date).order('id'),
        ),
        byIds<DayDataset['existing'][number]>(
          'daily attendance',
          ids,
          (part) =>
            db.from('daily_attendance').select('student_id,policy_snapshot,review_status')
              .in('student_id', part).eq('date', date).order('id'),
        ),
      ]);

      const sessionIds = sessions.map((s) => s.id);
      const [samples, checks] = await Promise.all([
        byIds<SampleRow>(
          'samples',
          sessionIds,
          (part) =>
            db.from('location_samples').select('session_id,recorded_at,position,accuracy_m,mocked')
              .in('session_id', part).order('id'),
        ),
        byIds<CheckRow>(
          'checks',
          sessionIds,
          (part) =>
            db.from('verification_checks').select('id,session_id,kind,scheduled_at,expires_at,responded_at,outcome')
              .in('session_id', part).order('id'),
        ),
      ]);

      return {
        students,
        orgUnits,
        postings,
        templates,
        holidays,
        leaves,
        policies,
        assignments,
        sites,
        exceptionTypes,
        exceptions,
        sessions,
        samples,
        checks,
        existing,
      };
    },
    async timeoutSessions(timeouts) {
      for (const t of timeouts) {
        check(
          await db.from('shift_sessions').update({ check_out_at: t.checkOutAt, check_out_reason: 'timeout' })
            .eq('id', t.id).is('check_out_at', null),
          'timeout session',
        );
      }
    },
    async upsertDailyRows(rows) {
      for (const part of chunks(rows, WRITE_CHUNK)) {
        check(
          await db.from('daily_attendance').upsert(part, { onConflict: 'student_id,date' }),
          'upsert daily_attendance',
        );
      }
    },
    async markSummarised(sessionIds, atIso) {
      for (const part of chunks(sessionIds, IN_CHUNK)) {
        check(await db.from('shift_sessions').update({ summarised_at: atIso }).in('id', part), 'mark summarised');
      }
    },
  };
}
