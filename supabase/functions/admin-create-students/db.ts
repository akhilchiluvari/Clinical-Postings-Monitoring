import type { SupabaseClient } from '@supabase/supabase-js';
import { check } from '../_shared/clients.ts';
import type { CreateStudentsRepo, CustomFieldDefinition } from './core.ts';

const CHUNK = 100; // keeps PostgREST `in.(...)` URLs short

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
}

export function supabaseCreateStudentsRepo(db: SupabaseClient): CreateStudentsRepo {
  return {
    async existingRollNumbers(lowerRollNumbers) {
      // No case-insensitive `in` filter in PostgREST: fetch all roll numbers once (~300 rows, D17).
      const found = new Set<string>();
      const wanted = new Set(lowerRollNumbers);
      for (let from = 0;; from += 1000) {
        const rows = check(
          await db.from('students').select('roll_no').order('id').range(from, from + 999),
          'roll numbers',
        ) as { roll_no: string }[];
        for (const r of rows) if (wanted.has(r.roll_no.toLowerCase())) found.add(r.roll_no.toLowerCase());
        if (rows.length < 1000) break;
      }
      return found;
    },
    async activeOrgUnitIds(ids) {
      const found = new Set<string>();
      for (const part of chunks(ids)) {
        const rows = check(
          await db.from('org_units').select('id').in('id', part).eq('active', true),
          'org units',
        ) as { id: string }[];
        for (const r of rows) found.add(r.id.toLowerCase());
      }
      return found;
    },
    async activeCustomFields() {
      return check(
        await db.from('custom_field_definitions').select('key,label,field_type,options,required').eq('active', true),
        'custom fields',
      ) as CustomFieldDefinition[];
    },
    async createAuthUser(email, password, rollNumber) {
      const { data, error } = await db.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { kind: 'student' },
        user_metadata: { roll_no: rollNumber },
      });
      if (error || !data.user) throw new Error(error?.message ?? 'no user returned');
      return data.user.id;
    },
    async deleteAuthUser(userId) {
      const { error } = await db.auth.admin.deleteUser(userId);
      if (error) throw new Error(error.message);
    },
    async insertStudent(s, userId) {
      const row = check(
        await db
          .from('students')
          .insert({
            user_id: userId,
            roll_no: s.rollNumber,
            name: s.name,
            dob: s.dob,
            batch_org_unit_id: s.batchOrgUnitId,
            gender: s.gender ?? null,
            mobile: s.mobile ?? null,
            email: s.email ?? null,
            guardian_name: s.guardianName ?? null,
            guardian_relationship: s.guardianRelationship ?? null,
            guardian_mobile: s.guardianMobile ?? null,
            custom_fields: s.customFields ?? {},
          })
          .select('id')
          .single(),
        'insert student',
      ) as { id: string };
      return row.id;
    },
  };
}
