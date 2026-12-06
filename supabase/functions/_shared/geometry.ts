/**
 * Reads PostGIS values as PostgREST returns them. A geography column comes back as hex EWKB
 * text (e.g. "0101000020E6100000..."); some setups return GeoJSON instead, so both are accepted.
 * Only what the schema stores is supported: Point and Polygon (outer ring used; holes ignored,
 * matching the shared `SiteBoundary` type which has no holes).
 */
import type { LatLng } from '@cpm/shared';

const WKB_POINT = 1;
const WKB_POLYGON = 3;
const EWKB_SRID_FLAG = 0x20000000;
const EWKB_Z_FLAG = 0x80000000;
const EWKB_M_FLAG = 0x40000000;

class Reader {
  private offset = 0;
  private little = true;
  constructor(private readonly view: DataView) {}
  byteOrder(): void {
    this.little = this.view.getUint8(this.offset++) === 1;
  }
  uint32(): number {
    const v = this.view.getUint32(this.offset, this.little);
    this.offset += 4;
    return v;
  }
  float64(): number {
    const v = this.view.getFloat64(this.offset, this.little);
    this.offset += 8;
    return v;
  }
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) throw new Error('Invalid hex EWKB');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

type Parsed = { kind: 'point'; point: LatLng } | { kind: 'polygon'; rings: LatLng[][] };

function parseEwkb(hex: string): Parsed {
  const bytes = hexToBytes(hex);
  const r = new Reader(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  r.byteOrder();
  const rawType = r.uint32();
  const hasZ = (rawType & EWKB_Z_FLAG) !== 0;
  const hasM = (rawType & EWKB_M_FLAG) !== 0;
  if (rawType & EWKB_SRID_FLAG) r.uint32(); // SRID: always 4326 in this schema
  let type = rawType & 0x0fffffff;
  // ISO WKB encodes Z/M as +1000/+2000/+3000.
  let isoDims = 0;
  if (type > 1000) {
    isoDims = Math.floor(type / 1000);
    type %= 1000;
  }
  const extra = (hasZ ? 1 : 0) + (hasM ? 1 : 0) + (isoDims === 3 ? 2 : isoDims > 0 ? 1 : 0);
  const coord = (): LatLng => {
    const longitude = r.float64();
    const latitude = r.float64();
    for (let i = 0; i < extra; i++) r.float64();
    return { latitude, longitude };
  };
  if (type === WKB_POINT) return { kind: 'point', point: coord() };
  if (type === WKB_POLYGON) {
    const rings: LatLng[][] = [];
    const ringCount = r.uint32();
    for (let i = 0; i < ringCount; i++) {
      const n = r.uint32();
      const ring: LatLng[] = [];
      for (let j = 0; j < n; j++) ring.push(coord());
      rings.push(ring);
    }
    return { kind: 'polygon', rings };
  }
  throw new Error(`Unsupported WKB geometry type ${type}`);
}

function parseGeoJson(value: unknown): Parsed {
  const g = value as { type?: string; coordinates?: unknown };
  if (g?.type === 'Point' && Array.isArray(g.coordinates)) {
    const [longitude, latitude] = g.coordinates as number[];
    return { kind: 'point', point: { latitude: latitude!, longitude: longitude! } };
  }
  if (g?.type === 'Polygon' && Array.isArray(g.coordinates)) {
    const rings = (g.coordinates as number[][][]).map((ring) =>
      ring.map(([longitude, latitude]) => ({ latitude: latitude!, longitude: longitude! }))
    );
    return { kind: 'polygon', rings };
  }
  throw new Error('Unsupported GeoJSON value');
}

function parse(value: unknown): Parsed {
  if (typeof value === 'string') return parseEwkb(value);
  return parseGeoJson(value);
}

export function parsePoint(value: unknown): LatLng {
  const g = parse(value);
  if (g.kind !== 'point') throw new Error('Expected a point');
  return g.point;
}

/** Outer ring of a polygon, closing vertex dropped (the shared geo code accepts open rings). */
export function parsePolygon(value: unknown): LatLng[] {
  const g = parse(value);
  if (g.kind !== 'polygon' || !g.rings[0]) throw new Error('Expected a polygon');
  const ring = [...g.rings[0]];
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (ring.length > 1 && first && last && first.latitude === last.latitude && first.longitude === last.longitude) {
    ring.pop();
  }
  return ring;
}

/** EWKT for inserting a point into a geography column through PostgREST. */
export function pointEwkt(p: LatLng): string {
  return `SRID=4326;POINT(${p.longitude} ${p.latitude})`;
}

/** Hex EWKB encoder, for tests and fixtures. */
export function encodeEwkbHex(g: Parsed): string {
  const parts: number[] = [];
  const u8 = (v: number) => parts.push(v);
  const u32 = (v: number) => {
    const b = new DataView(new ArrayBuffer(4));
    b.setUint32(0, v, true);
    for (let i = 0; i < 4; i++) u8(b.getUint8(i));
  };
  const f64 = (v: number) => {
    const b = new DataView(new ArrayBuffer(8));
    b.setFloat64(0, v, true);
    for (let i = 0; i < 8; i++) u8(b.getUint8(i));
  };
  u8(1);
  u32((g.kind === 'point' ? WKB_POINT : WKB_POLYGON) | EWKB_SRID_FLAG);
  u32(4326);
  if (g.kind === 'point') {
    f64(g.point.longitude);
    f64(g.point.latitude);
  } else {
    u32(g.rings.length);
    for (const ring of g.rings) {
      u32(ring.length);
      for (const p of ring) {
        f64(p.longitude);
        f64(p.latitude);
      }
    }
  }
  return parts.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}
