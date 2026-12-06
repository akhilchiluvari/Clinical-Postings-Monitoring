/**
 * Caller identification. Edge Functions with verify_jwt = true are already behind the gateway's
 * JWT check; we still resolve the user through Auth (`getUser`) so a revoked session fails.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from './http.ts';
import { check } from './clients.ts';

export function bearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1]!.trim() : null;
}

/** The signed-in user's id, or HttpError 401. */
export async function requireUserId(req: Request, client: SupabaseClient): Promise<string> {
  const token = bearerToken(req);
  if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in first.');
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'unauthenticated', 'Session is invalid or expired.');
  return data.user.id;
}

/** HttpError 403 unless the user is in public.admins. */
export async function requireAdmin(req: Request, client: SupabaseClient): Promise<string> {
  const userId = await requireUserId(req, client);
  const rows = check(
    await client.from('admins').select('user_id').eq('user_id', userId).limit(1),
    'admins lookup',
  );
  if (!rows || rows.length === 0) throw new HttpError(403, 'forbidden', 'Admins only.');
  return userId;
}

/** Constant-time string comparison (length is not hidden). */
export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

/**
 * For cron/service jobs: the bearer token must be the service-role key, or the
 * `x-cron-secret` header must equal the CRON_SECRET env var (when that is set).
 */
export function requireServiceCaller(req: Request, serviceKey: string, cronSecret: string | undefined): void {
  const token = bearerToken(req);
  if (token && safeEqual(token, serviceKey)) return;
  const secret = req.headers.get('x-cron-secret');
  if (cronSecret && secret && safeEqual(secret, cronSecret)) return;
  throw new HttpError(403, 'forbidden', 'Service role or cron secret required.');
}
