import type { LatLng, PresenceSample, Site, SiteBoundary } from './types';

const EARTH_RADIUS_METERS = 6_371_008.8;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance between two points, in metres. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

interface XY {
  x: number;
  y: number;
}

/**
 * Projects a point to flat x/y metres around an origin. Accurate to well under a metre over
 * the few hundred metres a hospital campus spans, which is all we need it for.
 */
function toLocalMeters(origin: LatLng, point: LatLng): XY {
  const x = toRadians(point.longitude - origin.longitude) * Math.cos(toRadians(origin.latitude));
  const y = toRadians(point.latitude - origin.latitude);
  return { x: x * EARTH_RADIUS_METERS, y: y * EARTH_RADIUS_METERS };
}

function distanceToSegment(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Ray-casting point-in-polygon test. The polygon may be given open or closed. */
export function isPointInPolygon(point: LatLng, vertices: readonly LatLng[]): boolean {
  if (vertices.length < 3) return false;
  const origin = point;
  const p = { x: 0, y: 0 };
  const ring = vertices.map((v) => toLocalMeters(origin, v));
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    const crosses = a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

/**
 * Signed distance from a point to the boundary's edge, in metres:
 * negative inside, positive outside, zero on the edge.
 */
export function signedDistanceToBoundary(point: LatLng, boundary: SiteBoundary): number {
  if (boundary.kind === 'circle') {
    return haversineMeters(point, boundary.center) - boundary.radiusMeters;
  }
  const { vertices } = boundary;
  if (vertices.length < 3) return Number.POSITIVE_INFINITY;
  const ring = vertices.map((v) => toLocalMeters(point, v));
  const origin = { x: 0, y: 0 };
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    nearest = Math.min(nearest, distanceToSegment(origin, ring[j]!, ring[i]!));
  }
  return isPointInPolygon(point, vertices) ? -nearest : nearest;
}

/**
 * Whether a reading counts as inside the site, forgiving GPS error up to the site's margin.
 * Mock-location readings are judged on position only; callers decide how to treat them.
 */
export function isSampleInside(sample: PresenceSample, site: Site): boolean {
  const forgiveness = Math.min(sample.accuracyMeters ?? 0, site.maxAccuracyMarginMeters);
  return signedDistanceToBoundary(sample.position, site.boundary) <= forgiveness;
}
