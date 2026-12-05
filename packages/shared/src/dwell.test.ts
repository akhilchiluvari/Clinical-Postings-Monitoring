import { describe, expect, it } from 'vitest';
import { classifyDay, type AttendanceBand } from './classify';
import { computeDwell, type DwellInput } from './dwell';
import type { LatLng, PresenceSample } from './types';

const MIN = 60_000;
const centre: LatLng = { latitude: 17.62, longitude: 78.08 };
const far: LatLng = { latitude: 17.63, longitude: 78.08 }; // ~1.1 km away

const at = (minute: number, position: LatLng, mocked = false): PresenceSample => ({
  at: minute * MIN,
  position,
  accuracyMeters: 10,
  mocked,
});

/** Readings every 5 minutes from `from` to `to` (exclusive). */
const every5 = (from: number, to: number, position: LatLng, mocked = false) =>
  Array.from({ length: Math.ceil((to - from) / 5) }, (_, i) => at(from + i * 5, position, mocked));

const base: Omit<DwellInput, 'samples'> = {
  shift: { start: 0, end: 100 * MIN },
  breaks: [],
  site: { boundary: { kind: 'circle', center: centre, radiusMeters: 100 }, maxAccuracyMarginMeters: 50 },
  maxGapMs: 10 * MIN,
  unknownCountsAs: 'absent',
};

describe('computeDwell', () => {
  it('scores a student who never leaves at 100%', () => {
    const result = computeDwell({ ...base, samples: every5(0, 100, centre) });
    expect(result.percentInside).toBe(100);
    expect(result.unknownMs).toBe(0);
  });

  it('counts time away against the student', () => {
    const samples = [...every5(0, 70, centre), ...every5(70, 100, far)];
    const result = computeDwell({ ...base, samples });
    expect(result.insideMs).toBe(70 * MIN);
    expect(result.outsideMs).toBe(30 * MIN);
    expect(result.percentInside).toBe(70);
  });

  it('caps how long one reading vouches for, and reports the gap', () => {
    // Readings stop at minute 40; the last one covers 10 more minutes, then nothing is known.
    const result = computeDwell({ ...base, samples: every5(0, 40, centre) });
    expect(result.insideMs).toBe(45 * MIN);
    expect(result.unknownMs).toBe(55 * MIN);
    expect(result.longestGapMs).toBe(55 * MIN);
    expect(result.percentInside).toBe(45);
  });

  it('can judge only measured time when gaps are excluded', () => {
    const result = computeDwell({ ...base, unknownCountsAs: 'excluded', samples: every5(0, 40, centre) });
    expect(result.percentInside).toBe(100);
  });

  it('excludes breaks from both sides of the ratio', () => {
    // Away only during lunch (minutes 50–80), which is an approved break.
    const samples = [...every5(0, 50, centre), ...every5(50, 80, far), ...every5(80, 100, centre)];
    const result = computeDwell({ ...base, breaks: [{ start: 50 * MIN, end: 80 * MIN }], samples });
    expect(result.breakMs).toBe(30 * MIN);
    expect(result.scheduledMs).toBe(70 * MIN);
    expect(result.percentInside).toBe(100);
  });

  it('merges overlapping breaks and ignores breaks outside the shift', () => {
    const result = computeDwell({
      ...base,
      samples: every5(0, 100, centre),
      breaks: [
        { start: 10 * MIN, end: 30 * MIN },
        { start: 20 * MIN, end: 40 * MIN },
        { start: 200 * MIN, end: 300 * MIN },
      ],
    });
    expect(result.breakMs).toBe(30 * MIN);
  });

  it('never counts mock-location readings as inside', () => {
    const samples = [...every5(0, 50, centre), ...every5(50, 100, centre, true)];
    const result = computeDwell({ ...base, samples });
    expect(result.insideMs).toBe(50 * MIN);
    expect(result.suspectMs).toBe(50 * MIN);
    expect(result.percentInside).toBe(50);
  });

  it('carries a reading taken just before the shift into it', () => {
    const samples = [at(-3, centre), ...every5(5, 100, centre)];
    const result = computeDwell({ ...base, samples });
    expect(result.unknownMs).toBe(0);
    expect(result.percentInside).toBe(100);
  });

  it('handles no readings at all', () => {
    const result = computeDwell({ ...base, samples: [] });
    expect(result.unknownMs).toBe(100 * MIN);
    expect(result.percentInside).toBe(0);
    expect(computeDwell({ ...base, unknownCountsAs: 'excluded', samples: [] }).percentInside).toBeNull();
  });
});

describe('computeDwell with exceptions', () => {
  const camp: LatLng = { latitude: 17.7, longitude: 78.08 }; // ~9 km from the hospital
  const campSite = { boundary: { kind: 'circle' as const, center: camp, radiusMeters: 100 }, maxAccuracyMarginMeters: 50 };

  it('judges readings against an alternate site during its interval', () => {
    // Hospital 0–40, camp 40–80 (approved), hospital again 80–100.
    const samples = [...every5(0, 40, centre), ...every5(40, 80, camp), ...every5(80, 100, centre)];
    const result = computeDwell({ ...base, samples, siteOverrides: [{ start: 40 * MIN, end: 80 * MIN, site: campSite }] });
    expect(result.insideMs).toBe(100 * MIN);
    expect(result.percentInside).toBe(100);
    // Without the override the camp time is outside.
    expect(computeDwell({ ...base, samples }).insideMs).toBe(60 * MIN);
  });

  it('splits a reading that spans a site change', () => {
    // One reading at the hospital at minute 35 vouches until 45; the camp starts at 40.
    const samples = [...every5(0, 40, centre), ...every5(45, 100, camp)];
    const result = computeDwell({ ...base, samples, siteOverrides: [{ start: 40 * MIN, end: 100 * MIN, site: campSite }] });
    expect(result.insideMs).toBe(95 * MIN);
    expect(result.outsideMs).toBe(5 * MIN);
  });

  it('lets the later override win where overrides overlap', () => {
    const samples = every5(0, 100, camp);
    const result = computeDwell({
      ...base,
      samples,
      siteOverrides: [
        { start: 0, end: 60 * MIN, site: campSite },
        { start: 30 * MIN, end: 50 * MIN, site: base.site },
      ],
    });
    expect(result.insideMs).toBe(40 * MIN);
  });

  it('removes excused time from both sides of the ratio and reports it apart from breaks', () => {
    const samples = [...every5(0, 50, centre), ...every5(50, 100, far)];
    const result = computeDwell({
      ...base,
      samples,
      breaks: [{ start: 40 * MIN, end: 60 * MIN }],
      excused: [{ start: 50 * MIN, end: 100 * MIN }],
    });
    expect(result.breakMs).toBe(20 * MIN);
    expect(result.excusedMs).toBe(40 * MIN);
    expect(result.scheduledMs).toBe(40 * MIN);
    expect(result.percentInside).toBe(100);
  });

  it('reports when the student was first inside', () => {
    const samples = [...every5(0, 20, far), ...every5(20, 100, centre)];
    expect(computeDwell({ ...base, samples }).firstInsideAt).toBe(20 * MIN);
    expect(computeDwell({ ...base, samples: every5(0, 100, far) }).firstInsideAt).toBeNull();
  });
});

describe('classifyDay', () => {
  const bands: AttendanceBand[] = [
    { label: 'Half day', minPercent: 75, credit: 0.5 },
    { label: 'Full day', minPercent: 80, credit: 1 },
    { label: 'Absent', minPercent: 0, credit: 0 },
  ];
  it('picks the highest band reached, whatever order bands are given in', () => {
    expect(classifyDay(92, bands)?.label).toBe('Full day');
    expect(classifyDay(80, bands)?.label).toBe('Full day');
    expect(classifyDay(79.9, bands)?.label).toBe('Half day');
    expect(classifyDay(10, bands)?.label).toBe('Absent');
  });
  it('returns null for unknown percentages or when no band applies', () => {
    expect(classifyDay(null, bands)).toBeNull();
    expect(classifyDay(50, bands.slice(0, 2))).toBeNull();
  });
});
