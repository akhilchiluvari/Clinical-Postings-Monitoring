/**
 * Pieces shared by check-in and check-out: who is calling, is this their bound phone, is the fix
 * usable, is it inside the place, is the ward QR valid. Pure helpers plus the repository
 * interface they need; the Supabase implementation is in presence_db.ts.
 */
import { isSampleInside, type PositionFix, type Site } from '@cpm/shared';
import { type StudentRow, toSite } from './rows.ts';
import { verifyWardQr, type WardSecret } from './qr.ts';

/** Where the student must be: a stored site (judged by PostGIS) or an ad-hoc exception boundary. */
export type Place =
  | { kind: 'site'; siteId: string; exceptionId: string | null }
  | { kind: 'boundary'; site: Site; exceptionId: string };

export interface PresenceRepo {
  getStudentByUserId(userId: string): Promise<StudentRow | null>;
  /** The student's active device with this install id, if any. */
  findActiveDevice(studentId: string, installId: string): Promise<{ id: string } | null>;
  /** public.site_contains(); null when the site does not exist. */
  siteContains(siteId: string, fix: PositionFix): Promise<boolean | null>;
  /** Active wards of a site (or just `wardId` when given), with their QR secrets. */
  wardSecrets(siteId: string, wardId: string | null): Promise<WardSecret[]>;
}

export interface PresenceConfig {
  /**
   * PLACEHOLDER (not a client figure): a check-in/out fix less precise than this many metres is
   * refused as `accuracy-too-low`. Null disables the check. Env MAX_CHECK_ACCURACY_M.
   */
  maxAccuracyMeters: number | null;
}

export function presenceConfigFromEnv(get: (name: string) => string | undefined): PresenceConfig {
  const raw = get('MAX_CHECK_ACCURACY_M');
  if (raw === undefined || raw.trim() === '') return { maxAccuracyMeters: DEFAULT_MAX_ACCURACY_M };
  if (raw.trim().toLowerCase() === 'off') return { maxAccuracyMeters: null };
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error('MAX_CHECK_ACCURACY_M must be a positive number or "off"');
  return { maxAccuracyMeters: n };
}

/** PLACEHOLDER until the field test (docs/field-test.md) gives a real figure. */
export const DEFAULT_MAX_ACCURACY_M = 100;

export type FixProblem = 'mocked-location' | 'accuracy-too-low';

/** A fix with no reported accuracy passes: the boundary rule then forgives no error at all. */
export function fixProblem(fix: PositionFix, config: PresenceConfig): FixProblem | null {
  if (fix.mocked) return 'mocked-location';
  if (
    config.maxAccuracyMeters !== null && fix.accuracyMeters !== null && fix.accuracyMeters > config.maxAccuracyMeters
  ) {
    return 'accuracy-too-low';
  }
  return null;
}

export async function placeContains(place: Place, fix: PositionFix, repo: PresenceRepo): Promise<boolean> {
  if (place.kind === 'site') return (await repo.siteContains(place.siteId, fix)) === true;
  return isSampleInside(
    { at: 0, position: fix.position, accuracyMeters: fix.accuracyMeters, mocked: fix.mocked },
    place.site,
  );
}

/** First place in order that contains the fix. */
export async function firstContaining(
  places: readonly Place[],
  fix: PositionFix,
  repo: PresenceRepo,
): Promise<Place | null> {
  for (const place of places) if (await placeContains(place, fix, repo)) return place;
  return null;
}

/** True when there is no payload, or the payload is valid now for one of the allowed wards. */
export async function wardQrOk(
  payload: string | undefined,
  place: Place,
  wardId: string | null,
  repo: PresenceRepo,
  nowMs: number,
): Promise<boolean> {
  if (payload === undefined) return true;
  // Ad-hoc boundaries have no wards, so no code can be valid there.
  if (place.kind !== 'site') return false;
  const wards = await repo.wardSecrets(place.siteId, wardId);
  return (await verifyWardQr(payload, wards, nowMs)) !== null;
}

/** An approved exception (type allows an alternate site) , with its place. */
export interface AlternatePlace {
  exceptionId: string;
  siteId: string | null;
  boundary: unknown | null;
  marginMeters: number | null;
}

/** An exception's place: its alternate site, or its ad-hoc boundary judged with the shared geo code. */
export function alternateToPlace(alt: AlternatePlace): Place | null {
  if (alt.siteId) return { kind: 'site', siteId: alt.siteId, exceptionId: alt.exceptionId };
  if (alt.boundary !== null && alt.marginMeters !== null) {
    try {
      return {
        kind: 'boundary',
        site: toSite({ boundary: alt.boundary, accuracy_margin_m: alt.marginMeters }),
        exceptionId: alt.exceptionId,
      };
    } catch (error) {
      console.error('unreadable exception boundary', alt.exceptionId, error);
    }
  }
  return null;
}
