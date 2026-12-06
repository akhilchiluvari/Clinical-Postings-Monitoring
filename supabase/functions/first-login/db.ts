import type { SupabaseClient } from '@supabase/supabase-js';
import { check, isUniqueViolation } from '../_shared/clients.ts';
import { DEVICE_COLUMNS, type DeviceRow, STUDENT_COLUMNS, type StudentRow } from '../_shared/rows.ts';
import type { FirstLoginRepo } from './core.ts';

/**
 * Escapes LIKE wildcards for ilike. PostgREST also treats `*` as `%` and has no escape for it,
 * so callers still filter the rows for exact (case-insensitive) equality.
 */
export function likeExact(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function supabaseFirstLoginRepo(db: SupabaseClient, anon: () => SupabaseClient): FirstLoginRepo {
  return {
    async findStudentByRollNumber(rollNumber) {
      const wanted = rollNumber.trim().toLowerCase();
      const rows = check(
        await db.from('students').select(STUDENT_COLUMNS).ilike('roll_no', likeExact(rollNumber.trim())).limit(50),
        'student lookup',
      ) as StudentRow[];
      // students_roll_no_ci_key guarantees at most one exact match.
      return rows.find((r) => r.roll_no.toLowerCase() === wanted) ?? null;
    },
    async getLoginEmail(userId) {
      const { data, error } = await db.auth.admin.getUserById(userId);
      if (error) return null;
      return data.user?.email ?? null;
    },
    async verifyPassword(email, password) {
      const client = anon();
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error || !data.session) return false;
      // Don't leave a live session behind: the app signs in itself afterwards.
      await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
      return true;
    },
    async setPassword(userId, password) {
      const { error } = await db.auth.admin.updateUserById(userId, { password });
      if (error) throw new Error(`set password: ${error.message}`);
    },
    async markActivated(studentId, atIso) {
      check(await db.from('students').update({ account_activated_at: atIso }).eq('id', studentId), 'activate');
    },
    async listDevices(studentId) {
      return check(
        await db.from('devices').select(DEVICE_COLUMNS).eq('student_id', studentId),
        'devices',
      ) as DeviceRow[];
    },
    async insertActiveDevice(studentId, device, atIso) {
      const { data, error } = await db
        .from('devices')
        .insert({
          student_id: studentId,
          device_key: device.installId,
          platform: device.platform,
          model: device.model,
          os_version: device.osVersion,
          app_version: device.appVersion,
          status: 'active',
          bound_at: atIso,
          last_seen_at: atIso,
        })
        .select(DEVICE_COLUMNS)
        .single();
      if (isUniqueViolation(error)) return null;
      if (error) throw new Error(`bind device: ${error.message}`);
      return data as DeviceRow;
    },
    async updateDeviceSeen(deviceId, device, atIso) {
      check(
        await db
          .from('devices')
          .update({
            model: device.model,
            os_version: device.osVersion,
            app_version: device.appVersion,
            last_seen_at: atIso,
          })
          .eq('id', deviceId),
        'device seen',
      );
    },
    async requestRebind(studentId, device, atIso) {
      check(
        await db
          .from('device_rebind_requests')
          .update({ status: 'cancelled', decided_at: atIso, decision_note: 'Superseded by a newer request' })
          .eq('student_id', studentId)
          .eq('status', 'requested'),
        'cancel rebind',
      );
      const { error } = await db.from('device_rebind_requests').insert({
        student_id: studentId,
        new_device_key: device.installId,
        platform: device.platform,
        model: device.model,
        requested_at: atIso,
      });
      // A concurrent request for the same student already sits there: that is the outcome we want.
      if (error && !isUniqueViolation(error)) throw new Error(`rebind request: ${error.message}`);
    },
  };
}
