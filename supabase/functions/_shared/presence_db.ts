import type { SupabaseClient } from '@supabase/supabase-js';
import { check } from './clients.ts';
import type { PresenceRepo } from './presence.ts';
import type { WardSecret } from './qr.ts';
import { STUDENT_COLUMNS, type StudentRow } from './rows.ts';

export function supabasePresenceRepo(db: SupabaseClient): PresenceRepo {
  return {
    async getStudentByUserId(userId) {
      const rows = check(
        await db.from('students').select(STUDENT_COLUMNS).eq('user_id', userId).limit(1),
        'student',
      ) as StudentRow[];
      return rows[0] ?? null;
    },
    async findActiveDevice(studentId, installId) {
      const rows = check(
        await db
          .from('devices')
          .select('id,device_key')
          .eq('student_id', studentId)
          .eq('status', 'active'),
        'device',
      ) as { id: string; device_key: string }[];
      const match = rows.find((d) => d.device_key.toLowerCase() === installId.toLowerCase());
      return match ? { id: match.id } : null;
    },
    async siteContains(siteId, fix) {
      const result = check(
        await db.rpc('site_contains', {
          p_site_id: siteId,
          p_lat: fix.position.latitude,
          p_lng: fix.position.longitude,
          p_accuracy_m: fix.accuracyMeters,
        }),
        'site_contains',
      ) as boolean | null;
      return result;
    },
    async wardSecrets(siteId, wardId) {
      // Service role is not subject to the column privileges that hide qr_secret from clients.
      let query = db.from('wards').select('id,qr_secret,qr_period_seconds').eq('site_id', siteId).eq('active', true);
      if (wardId) query = query.eq('id', wardId);
      return check(await query, 'wards') as WardSecret[];
    },
  };
}
