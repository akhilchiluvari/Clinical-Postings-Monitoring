/**
 * POST /functions/v1/compute-daily   (verify_jwt = false; checked here)
 * Caller: the service-role key as bearer token, or header `x-cron-secret: $CRON_SECRET`.
 * Body: { date?: "YYYY-MM-DD", studentIds?: uuid[], refreshPolicy?: boolean } (see core.ts).
 * Default date: yesterday in IST. Response: ComputeDailyResult.
 */
import { addDays, DEFAULT_TIME_ZONE } from '@cpm/shared';
import { requireServiceCaller } from '../_shared/auth.ts';
import { serviceClient, serviceRoleKey } from '../_shared/clients.ts';
import { handler, json, readJson } from '../_shared/http.ts';
import { localDate } from '../_shared/time.ts';
import { computeDaily, ComputeDailyRequestSchema } from './core.ts';
import { supabaseComputeDailyRepo } from './db.ts';

Deno.serve(handler(async (req) => {
  requireServiceCaller(req, serviceRoleKey(), Deno.env.get('CRON_SECRET'));
  const body = await readJson(req, ComputeDailyRequestSchema);
  const result = await computeDaily(
    body,
    supabaseComputeDailyRepo(serviceClient()),
    Date.now,
    (nowMs) => addDays(localDate(nowMs, DEFAULT_TIME_ZONE), -1),
  );
  return json(req, result);
}));
