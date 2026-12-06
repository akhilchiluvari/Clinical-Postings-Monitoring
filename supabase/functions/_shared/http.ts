/**
 * HTTP plumbing shared by every Edge Function: CORS, JSON responses, a uniform error shape and
 * request-body validation with the zod contracts from packages/shared.
 *
 * Error body: `{ "error": { "code": string, "message": string, "details"?: unknown } }`.
 * Business rejections that the contract models (e.g. CheckInResponse `rejected`) are NOT errors:
 * they are returned with HTTP 200 and the contract's own shape.
 */
import type { z } from 'zod';

/** Comma-separated list in ALLOWED_ORIGINS; `*` when unset (auth is a bearer header, not a cookie). */
function allowedOrigin(req: Request): string {
  const configured = (Deno.env.get('ALLOWED_ORIGINS') ?? '*').split(',').map((o) => o.trim()).filter(Boolean);
  if (configured.includes('*')) return '*';
  const origin = req.headers.get('origin');
  return origin && configured.includes(origin) ? origin : (configured[0] ?? '');
}

export function corsHeaders(req: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': allowedOrigin(req),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export function errorResponse(req: Request, error: HttpError): Response {
  const body: { error: { code: string; message: string; details?: unknown } } = {
    error: { code: error.code, message: error.message },
  };
  if (error.details !== undefined) body.error.details = error.details;
  return json(req, body, error.status);
}

/** Reads and validates a JSON body. Throws HttpError 400 with zod's issues on failure. */
export async function readJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, 'invalid-json', 'Request body must be JSON.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(
      400,
      'invalid-request',
      'Request body does not match the contract.',
      parsed.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })),
    );
  }
  return parsed.data;
}

/**
 * Wraps a handler: answers CORS preflight, allows only POST, turns HttpError into the error shape
 * and anything else into a 500 without leaking internals (logged server-side).
 */
export function handler(fn: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
    if (req.method !== 'POST') return errorResponse(req, new HttpError(405, 'method-not-allowed', 'Use POST.'));
    try {
      return await fn(req);
    } catch (error) {
      if (error instanceof HttpError) return errorResponse(req, error);
      console.error(error);
      return errorResponse(req, new HttpError(500, 'internal', 'Something went wrong on the server.'));
    }
  };
}
