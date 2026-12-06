import type { SupabaseClient } from '@supabase/supabase-js';
import { check } from '../_shared/clients.ts';
import { pointEwkt } from '../_shared/geometry.ts';
import type { EvidenceRepo, SessionWindow } from './core.ts';

export function supabaseEvidenceRepo(db: SupabaseClient): EvidenceRepo {
  return {
    async studentIdForUser(userId) {
      const rows = check(await db.from('students').select('id').eq('user_id', userId).limit(1), 'student') as {
        id: string;
      }[];
      return rows[0]?.id ?? null;
    },
    async getSession(sessionId) {
      const rows = check(
        await db
          .from('shift_sessions')
          .select('id,student_id,site_id,tracking_from,tracking_until,check_out_at')
          .eq('id', sessionId)
          .limit(1),
        'session',
      ) as SessionWindow[];
      return rows[0] ?? null;
    },
    async existingSiteIds(ids) {
      const rows = check(await db.from('sites').select('id').in('id', ids), 'sites') as { id: string }[];
      return new Set(rows.map((r) => r.id.toLowerCase()));
    },
    async insertSamples(rows) {
      const stored = check(
        await db
          .from('location_samples')
          .upsert(
            rows.map((r) => ({
              session_id: r.session_id,
              student_id: r.student_id,
              recorded_at: r.recorded_at,
              position: pointEwkt({ latitude: r.latitude, longitude: r.longitude }),
              accuracy_m: r.accuracy_m,
              mocked: r.mocked,
            })),
            { onConflict: 'session_id,recorded_at', ignoreDuplicates: true },
          )
          .select('id'),
        'insert samples',
      ) as { id: number }[] | null;
      return stored?.length ?? 0;
    },
    async insertGeofenceEvents(rows) {
      const stored = check(
        await db
          .from('geofence_events')
          .upsert(rows, { onConflict: 'session_id,event_type,recorded_at', ignoreDuplicates: true })
          .select('id'),
        'insert geofence events',
      ) as { id: number }[] | null;
      return stored?.length ?? 0;
    },
  };
}
