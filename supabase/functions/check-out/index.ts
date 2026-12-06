/**
 * POST /functions/v1/check-out   (verify_jwt = true; signed-in student)
 * Body: CheckOutRequest. Response: CheckOutResponse (HTTP 200 for accepted and rejected).
 */
import { CheckOutRequestSchema } from '@cpm/shared';
import { requireUserId } from '../_shared/auth.ts';
import { serviceClient } from '../_shared/clients.ts';
import { handler, json, readJson } from '../_shared/http.ts';
import { presenceConfigFromEnv } from '../_shared/presence.ts';
import { checkOut } from './core.ts';
import { supabaseCheckOutRepo } from './db.ts';

Deno.serve(handler(async (req) => {
  const db = serviceClient();
  const userId = await requireUserId(req, db);
  const body = await readJson(req, CheckOutRequestSchema);
  const result = await checkOut(
    userId,
    body,
    supabaseCheckOutRepo(db),
    presenceConfigFromEnv((name) => Deno.env.get(name)),
    Date.now,
  );
  return json(req, result);
}));
