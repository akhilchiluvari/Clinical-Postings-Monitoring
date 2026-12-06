/**
 * POST /functions/v1/first-login   (verify_jwt = false: the student has no session yet)
 * Body: FirstLoginRequest. Response: BindDeviceResponse (HTTP 200 for every contract outcome).
 */
import { FirstLoginRequestSchema } from '@cpm/shared';
import { anonClient, serviceClient } from '../_shared/clients.ts';
import { handler, json, readJson } from '../_shared/http.ts';
import { firstLogin } from './core.ts';
import { supabaseFirstLoginRepo } from './db.ts';

Deno.serve(handler(async (req) => {
  const body = await readJson(req, FirstLoginRequestSchema);
  const result = await firstLogin(body, supabaseFirstLoginRepo(serviceClient(), anonClient), Date.now);
  return json(req, result);
}));
