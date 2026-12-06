/**
 * Rotating ward QR codes (D13 layer 4). PROPOSED format; the ward display app does not exist yet
 * and must produce exactly this:
 *
 *   cpq1.<wardId>.<step>.<mac>
 *
 * step = floor(unixSeconds / wards.qr_period_seconds)
 * mac  = base64url(HMAC-SHA256(key = UTF-8 bytes of wards.qr_secret, message = "<wardId>.<step>"))
 *        truncated to its first 16 bytes (22 characters, no padding).
 *
 * A code is accepted for the current step and the one before it (clock skew / scan delay).
 */
export interface WardSecret {
  id: string;
  qr_secret: string;
  qr_period_seconds: number;
}

export interface ParsedWardQr {
  wardId: string;
  step: number;
  mac: string;
}

export function parseWardQr(payload: string): ParsedWardQr | null {
  const match = /^cpq1\.([0-9a-fA-F-]{36})\.(\d{1,12})\.([A-Za-z0-9_-]{22})$/.exec(payload.trim());
  if (!match) return null;
  return { wardId: match[1]!.toLowerCase(), step: Number(match[2]), mac: match[3]! };
}

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function wardQrMac(secret: string, wardId: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${wardId}.${step}`)));
  return base64url(sig.slice(0, 16));
}

/** Builds the payload a ward display would show at `nowMs` (used by tests and a future display app). */
export async function wardQrPayload(ward: WardSecret, nowMs: number): Promise<string> {
  const step = Math.floor(nowMs / 1000 / ward.qr_period_seconds);
  return `cpq1.${ward.id}.${step}.${await wardQrMac(ward.qr_secret, ward.id, step)}`;
}

/**
 * The id of the ward the payload is valid for, among `wards`, or null.
 * Comparison is on the MAC computed server-side, so the step in the payload is only a hint.
 */
export async function verifyWardQr(
  payload: string,
  wards: readonly WardSecret[],
  nowMs: number,
): Promise<string | null> {
  const parsed = parseWardQr(payload);
  if (!parsed) return null;
  const ward = wards.find((w) => w.id.toLowerCase() === parsed.wardId);
  if (!ward) return null;
  const current = Math.floor(nowMs / 1000 / ward.qr_period_seconds);
  if (parsed.step !== current && parsed.step !== current - 1) return null;
  const expected = await wardQrMac(ward.qr_secret, ward.id, parsed.step);
  return expected === parsed.mac ? ward.id : null;
}
