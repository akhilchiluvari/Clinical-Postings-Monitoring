/**
 * POST /functions/v1/admin-create-students   (verify_jwt = true; caller must be in public.admins)
 * Body: { students: NewStudent[] } (see core.ts).
 * 200 `{ status: 'done', created, failed }` - temporary passwords are shown once, never stored.
 * 422 `{ status: 'invalid', errors }` - nothing was created.
 */
import { requireAdmin } from '../_shared/auth.ts';
import { serviceClient } from '../_shared/clients.ts';
import { handler, json, readJson } from '../_shared/http.ts';
import { createStudents, CreateStudentsRequestSchema } from './core.ts';
import { supabaseCreateStudentsRepo } from './db.ts';

Deno.serve(handler(async (req) => {
  const db = serviceClient();
  await requireAdmin(req, db);
  const body = await readJson(req, CreateStudentsRequestSchema);
  const result = await createStudents(body, supabaseCreateStudentsRepo(db));
  return json(req, result, result.status === 'invalid' ? 422 : 200);
}));
