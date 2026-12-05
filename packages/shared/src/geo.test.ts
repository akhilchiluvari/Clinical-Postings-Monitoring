import { describe, expect, it } from 'vitest';
import { haversineMeters, isPointInPolygon, isSampleInside, signedDistanceToBoundary } from './geo';
import type { LatLng, Site } from './types';

// A ~200 m square somewhere in Sangareddy district (illustrative, not a real hospital).
const origin: LatLng = { latitude: 17.62, longitude: 78.08 };
const metersNorth = (p: LatLng, m: number): LatLng => ({ ...p, latitude: p.latitude + m / 111_195 });
const metersEast = (p: LatLng, m: number): LatLng => ({
  ...p,
  longitude: p.longitude + m / (111_195 * Math.cos((p.latitude * Math.PI) / 180)),
});
const square: LatLng[] = [
  origin,
  metersEast(origin, 200),
  metersNorth(metersEast(origin, 200), 200),
  metersNorth(origin, 200),
];
const centre = metersNorth(metersEast(origin, 100), 100);

describe('haversineMeters', () => {
  it('is zero for the same point', () => {
    expect(haversineMeters(origin, origin)).toBe(0);
  });
  it('measures 1 km north to within a metre', () => {
    expect(haversineMeters(origin, metersNorth(origin, 1000))).toBeCloseTo(1000, 0);
  });
});

describe('isPointInPolygon', () => {
  it('finds the centre inside and a far point outside', () => {
    expect(isPointInPolygon(centre, square)).toBe(true);
    expect(isPointInPolygon(metersEast(origin, 500), square)).toBe(false);
  });
  it('rejects degenerate polygons', () => {
    expect(isPointInPolygon(centre, square.slice(0, 2))).toBe(false);
  });
});

describe('signedDistanceToBoundary', () => {
  it('is negative inside a polygon and positive outside', () => {
    expect(signedDistanceToBoundary(centre, { kind: 'polygon', vertices: square })).toBeCloseTo(-100, 0);
    const outside = metersEast(metersNorth(origin, 100), 230);
    expect(signedDistanceToBoundary(outside, { kind: 'polygon', vertices: square })).toBeCloseTo(30, 0);
  });
  it('works for circles', () => {
    const boundary = { kind: 'circle', center: origin, radiusMeters: 100 } as const;
    expect(signedDistanceToBoundary(metersNorth(origin, 150), boundary)).toBeCloseTo(50, 0);
  });
});

describe('isSampleInside', () => {
  const site: Site = { boundary: { kind: 'polygon', vertices: square }, maxAccuracyMarginMeters: 40 };
  const justOutside = metersEast(metersNorth(origin, 100), 225); // 25 m beyond the east edge

  it('forgives a reading within its own accuracy of the edge', () => {
    expect(isSampleInside({ at: 0, position: justOutside, accuracyMeters: 30, mocked: false }, site)).toBe(true);
  });
  it('does not forgive more than the site margin, however poor the accuracy', () => {
    const farOutside = metersEast(metersNorth(origin, 100), 260); // 60 m out
    expect(isSampleInside({ at: 0, position: farOutside, accuracyMeters: 500, mocked: false }, site)).toBe(false);
  });
  it('gives no forgiveness when accuracy is unknown', () => {
    expect(isSampleInside({ at: 0, position: justOutside, accuracyMeters: null, mocked: false }, site)).toBe(false);
  });
});
