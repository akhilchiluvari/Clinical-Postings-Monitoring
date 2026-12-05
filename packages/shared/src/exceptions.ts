import { clipAndMerge, clipWindow } from './intervals';
import type { Site, SiteInterval, TimeWindow } from './types';

/** Admin-defined kind of exception, e.g. "Outreach camp", "Official errand" (D11). */
export interface ExceptionType {
  id: string;
  name: string;
  /** Time under the exception is excused: removed from scheduled time like a break. */
  countsAsExcused: boolean;
  /** Tracking follows the exception's alternate site instead of the posting's site. */
  usesAlternateSite: boolean;
}

/** An exception the admin scheduled or approved, for one student. Pending or rejected ones are not passed in. */
export interface ApprovedException {
  id: string;
  typeId: string;
  /** Epoch milliseconds. */
  window: TimeWindow;
  /** Required when the type uses an alternate site. */
  alternateSite?: Site;
}

export interface SiteOverride extends SiteInterval {
  exceptionId: string;
}

export type ExceptionEffect = 'excused' | 'alternate-site';

export interface AppliedException {
  exceptionId: string;
  effect: ExceptionEffect;
  /** The part of the exception inside the shift. */
  window: TimeWindow;
}

export interface IgnoredException {
  exceptionId: string;
  reason: 'unknown-type' | 'missing-alternate-site' | 'no-effect';
}

export interface ShiftExceptionPlan {
  /** Excused windows inside the shift, merged and sorted. */
  excused: TimeWindow[];
  /** Alternate-site windows inside the shift, in application order: later entries win where they overlap. */
  siteOverrides: SiteOverride[];
  applied: AppliedException[];
  /** Exceptions overlapping the shift that could not be applied; worth a review. */
  ignored: IgnoredException[];
}

export interface ApplyExceptionsInput {
  shift: TimeWindow;
  /** May include exceptions for other days; those that don't overlap the shift are skipped silently. */
  exceptions: readonly ApprovedException[];
  types: readonly ExceptionType[];
}

/**
 * Works out how approved exceptions change a shift. An exception whose type uses an alternate site
 * and that has one is judged against that site; otherwise, if its type counts as excused, the time
 * is excused. Excused time takes precedence over an alternate site where both overlap, because it
 * leaves the ratio entirely. Overlapping alternate sites: the exception starting later wins (then id).
 */
export function applyExceptions(input: ApplyExceptionsInput): ShiftExceptionPlan {
  const types = new Map(input.types.map((t) => [t.id, t]));
  const ordered = [...input.exceptions].sort(
    (a, b) => a.window.start - b.window.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const excused: TimeWindow[] = [];
  const siteOverrides: SiteOverride[] = [];
  const applied: AppliedException[] = [];
  const ignored: IgnoredException[] = [];

  for (const exception of ordered) {
    const window = clipWindow(exception.window, input.shift);
    if (!window) continue;
    const type = types.get(exception.typeId);
    if (!type) {
      ignored.push({ exceptionId: exception.id, reason: 'unknown-type' });
    } else if (type.usesAlternateSite && exception.alternateSite) {
      siteOverrides.push({ ...window, site: exception.alternateSite, exceptionId: exception.id });
      applied.push({ exceptionId: exception.id, effect: 'alternate-site', window });
    } else if (type.countsAsExcused) {
      excused.push(window);
      applied.push({ exceptionId: exception.id, effect: 'excused', window });
    } else {
      ignored.push({
        exceptionId: exception.id,
        reason: type.usesAlternateSite ? 'missing-alternate-site' : 'no-effect',
      });
    }
  }

  return { excused: clipAndMerge(excused, input.shift), siteOverrides, applied, ignored };
}
