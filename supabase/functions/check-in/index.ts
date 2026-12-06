/**
 * POST /functions/v1/check-in   (verify_jwt = true; signed-in student)
 * Body: CheckInRequest. Response: CheckInResponse (HTTP 200 for accepted and rejected).
 * Env: MAX_CHECK_ACCURACY_M (placeholder default 100, "off" disables).
 */
import { CheckInRequestSchema } from '@cpm/shared';
import { requireUserId } from '../_shared/auth.ts';
import { serviceClient } from '../_shared/clients.ts';
import { handler, json, readJson } from '../_shared/http.ts';
import { presenceConfigFromEnv } from '../_shared/presence.ts';
import { checkIn } from './core.ts';
import { supabaseCheckInRepo } from './db.ts';

Deno.serve(handler(async (req) => {
  const db = serviceClient();
  const userId = await requireUserId(req, db);
  const body = await readJson(req, CheckInRequestSchema);
  const result = await checkIn(
    userId,
    body,
    supabaseCheckInRepo(db),
    presenceConfigFromEnv((name) => Deno.env.get(name)),
    Date.now,
  );
  return json(req, result);
}));
