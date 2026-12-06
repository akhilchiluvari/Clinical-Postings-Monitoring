import type { SupabaseClient } from '@supabase/supabase-js';
import { check } from '../_shared/clients.ts';
import { pointEwkt } from '../_shared/geometry.ts';
import { supabasePresenceRepo } from '../_shared/presence_db.ts';
import { EXCEPTION_COLUMNS, type ExceptionRow } from '../_shared/rows.ts';
import type { CheckOutRepo, SessionForCheckOut } from './core.ts';

export function supabaseCheckOutRepo(db: SupabaseClient): CheckOutRepo {
  return {
    ...supabasePresenceRepo(db),
    async getSession(sessionId) {
      const rows = check(
        await db
          .from('shift_sessions')
          .select('id,student_id,posting_id,site_id,exception_id,check_in_at,check_out_at')
          .eq('id', sessionId)
          .limit(1),
        'session',
      ) as SessionForCheckOut[];
      return rows[0] ?? null;
    },
    async exceptionPlace(exceptionId) {
      const rows = check(
        await db.from('exceptions').select(EXCEPTION_COLUMNS).eq('id', exceptionId).limit(1),
        'exception',
      ) as ExceptionRow[];
      const r = rows[0];
      return r
        ? {
          exceptionId: r.id,
          siteId: r.alternate_site_id,
          boundary: r.alternate_boundary,
          marginMeters: r.alternate_accuracy_margin_m,
        }
        : null;
    },
    async postingWardId(postingId) {
      const rows = check(
        await db.from('postings').select('ward_id').eq('id', postingId).limit(1),
        'posting',
      ) as { ward_id: string | null }[];
      return rows[0]?.ward_id ?? null;
    },
    async closeSession(sessionId, close) {
      const rows = check(
        await db
          .from('shift_sessions')
          .update({ ...close, check_out_position: pointEwkt(close.check_out_position) })
          .eq('id', sessionId)
          .is('check_out_at', null)
          .select('id'),
        'close session',
      ) as { id: string }[];
      return rows.length === 1;
    },
  };
}
