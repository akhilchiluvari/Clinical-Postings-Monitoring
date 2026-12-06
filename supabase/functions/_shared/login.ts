/**
 * Roll-number login (D14). Supabase Auth needs an email, so each student account gets a synthetic,
 * undeliverable address under the reserved `.invalid` TLD (RFC 2606):
 *
 *   <encoded roll number>@students.invalid
 *
 * Encoding: lower-case the trimmed roll number; keep `a-z`, `0-9` and `-`; write every other
 * UTF-8 byte as `_` + two lower-case hex digits ("23/N 81" -> "23_2fn_2081").
 * The mapping is reversible and case-insensitive, matching the unique index on lower(roll_no).
 *
 * The app must apply the same mapping before signInWithPassword. It belongs in packages/shared
 * (not editable from here); until then keep the copies identical.
 */
export const STUDENT_EMAIL_DOMAIN = 'students.invalid';

export function rollNumberToEmail(rollNumber: string): string {
  const bytes = new TextEncoder().encode(rollNumber.trim().toLowerCase());
  let local = '';
  for (const byte of bytes) {
    const ch = String.fromCharCode(byte);
    local += /[a-z0-9-]/.test(ch) && byte < 0x80 ? ch : `_${byte.toString(16).padStart(2, '0')}`;
  }
  return `${local}@${STUDENT_EMAIL_DOMAIN}`;
}

const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/**
 * A one-time password for the admin to hand over. Unambiguous characters only, always at least
 * one letter and one digit. Uses crypto randomness with rejection sampling (no modulo bias).
 */
export function generateTemporaryPassword(length = 12, random: (n: number) => Uint8Array = randomBytes): string {
  const max = 256 - (256 % TEMP_PASSWORD_ALPHABET.length);
  for (;;) {
    let out = '';
    while (out.length < length) {
      for (const b of random(length * 2)) {
        if (b < max && out.length < length) out += TEMP_PASSWORD_ALPHABET[b % TEMP_PASSWORD_ALPHABET.length];
      }
    }
    if (/[A-Za-z]/.test(out) && /[0-9]/.test(out)) return out;
  }
}

function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

/** Whole years between a date of birth and a local date, both "YYYY-MM-DD". */
export function ageOn(dob: string, onDate: string): number {
  const [by, bm, bd] = dob.split('-').map(Number) as [number, number, number];
  const [y, m, d] = onDate.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
