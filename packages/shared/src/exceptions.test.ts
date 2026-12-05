import { describe, expect, it } from 'vitest';
import { applyExceptions, type ApprovedException, type ExceptionType } from './exceptions';
import type { Site } from './types';

const MIN = 60_000;
const shift = { start: 0, end: 480 * MIN };
const camp: Site = {
  boundary: { kind: 'circle', center: { latitude: 17.7, longitude: 78.1 }, radiusMeters: 200 },
  maxAccuracyMarginMeters: 50,
};
const otherCamp: Site = { ...camp, boundary: { kind: 'circle', center: { latitude: 17.8, longitude: 78.1 }, radiusMeters: 200 } };

// Placeholder exception types; the admin defines the real ones.
const types: ExceptionType[] = [
  { id: 'errand', name: 'Official errand', countsAsExcused: true, usesAlternateSite: false },
  { id: 'outreach', name: 'Outreach camp', countsAsExcused: false, usesAlternateSite: true },
  { id: 'transfer', name: 'Inter-hospital transfer', countsAsExcused: true, usesAlternateSite: true },
  { id: 'note', name: 'Note only', countsAsExcused: false, usesAlternateSite: false },
];

const exception = (id: string, typeId: string, from: number, to: number, alternateSite?: Site): ApprovedException => ({
  id,
  typeId,
  window: { start: from * MIN, end: to * MIN },
  ...(alternateSite ? { alternateSite } : {}),
});

describe('applyExceptions', () => {
  it('excuses time for excused types, clipped to the shift', () => {
    const plan = applyExceptions({ shift, types, exceptions: [exception('e1', 'errand', 420, 600)] });
    expect(plan.excused).toEqual([{ start: 420 * MIN, end: 480 * MIN }]);
    expect(plan.applied).toEqual([{ exceptionId: 'e1', effect: 'excused', window: { start: 420 * MIN, end: 480 * MIN } }]);
    expect(plan.siteOverrides).toEqual([]);
  });

  it('switches to the alternate site for alternate-site types', () => {
    const plan = applyExceptions({ shift, types, exceptions: [exception('e1', 'outreach', 60, 180, camp)] });
    expect(plan.siteOverrides).toEqual([{ start: 60 * MIN, end: 180 * MIN, site: camp, exceptionId: 'e1' }]);
    expect(plan.excused).toEqual([]);
  });

  it('uses the alternate site when a type allows both and one is given, else excuses', () => {
    const plan = applyExceptions({
      shift,
      types,
      exceptions: [exception('e1', 'transfer', 0, 60, camp), exception('e2', 'transfer', 100, 160)],
    });
    expect(plan.siteOverrides.map((o) => o.exceptionId)).toEqual(['e1']);
    expect(plan.excused).toEqual([{ start: 100 * MIN, end: 160 * MIN }]);
  });

  it('merges overlapping excused windows', () => {
    const plan = applyExceptions({
      shift,
      types,
      exceptions: [exception('e1', 'errand', 10, 50), exception('e2', 'errand', 40, 90)],
    });
    expect(plan.excused).toEqual([{ start: 10 * MIN, end: 90 * MIN }]);
    expect(plan.applied).toHaveLength(2);
  });

  it('orders overlapping alternate sites so the later-starting one wins', () => {
    const plan = applyExceptions({
      shift,
      types,
      exceptions: [exception('late', 'outreach', 100, 200, otherCamp), exception('early', 'outreach', 50, 150, camp)],
    });
    expect(plan.siteOverrides.map((o) => o.exceptionId)).toEqual(['early', 'late']);
  });

  it('reports exceptions it cannot apply and skips other days silently', () => {
    const plan = applyExceptions({
      shift,
      types,
      exceptions: [
        exception('unknown', 'deleted-type', 0, 60),
        exception('no-site', 'outreach', 0, 60),
        exception('no-effect', 'note', 0, 60),
        exception('tomorrow', 'errand', 1440, 1500),
      ],
    });
    expect(plan.ignored).toEqual([
      { exceptionId: 'no-effect', reason: 'no-effect' },
      { exceptionId: 'no-site', reason: 'missing-alternate-site' },
      { exceptionId: 'unknown', reason: 'unknown-type' },
    ]);
    expect(plan.applied).toEqual([]);
  });
});
