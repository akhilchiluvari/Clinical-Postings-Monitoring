/**
 * Supabase clients for Edge Functions. The service-role client bypasses RLS (D8), so every
 * function does its own ownership checks before using it.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/** Service role: full access, no RLS. Never return its data unfiltered to a caller. */
export function serviceClient(): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), noSession);
}

/** Anon key client, used only to verify a password with signInWithPassword. A fresh one per call. */
export function anonClient(): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_ANON_KEY'), noSession);
}

export function serviceRoleKey(): string {
  return requireEnv('SUPABASE_SERVICE_ROLE_KEY');
}

/** Throws a plain Error carrying the PostgREST error, so the handler logs it and answers 500. */
export function check<T>(result: { data: T; error: { message: string; code?: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message} (${result.error.code ?? 'no code'})`);
  return result.data;
}

/** Postgres unique_violation. */
export function isUniqueViolation(error: { code?: string } | null | undefined): boolean {
  return error?.code === '23505';
}
