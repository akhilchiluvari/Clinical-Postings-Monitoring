/** A point on Earth in decimal degrees (WGS 84). */
export interface LatLng {
  latitude: number;
  longitude: number;
}

/** The area a student must be inside. Polygons are drawn by the admin; circles are for quick tests. */
export type SiteBoundary =
  | { kind: 'circle'; center: LatLng; radiusMeters: number }
  | { kind: 'polygon'; vertices: LatLng[] };

export interface Site {
  boundary: SiteBoundary;
  /**
   * Largest GPS error we forgive, in metres. A reading just outside the boundary still counts
   * as inside when it is within min(reading accuracy, this margin) of the edge.
   */
  maxAccuracyMarginMeters: number;
}

/** One location reading from the phone. */
export interface PresenceSample {
  /** Milliseconds since the Unix epoch. */
  at: number;
  position: LatLng;
  /** Radius of 68% confidence in metres, or null if the phone didn't report it. */
  accuracyMeters: number | null;
  /** True when the OS reported the reading as coming from a mock-location provider. */
  mocked: boolean;
}

/** Half-open time range [start, end) in epoch milliseconds. */
export interface TimeWindow {
  start: number;
  end: number;
}

/** A period during which samples are judged against a particular site (e.g. approved off-site duty). */
export interface SiteInterval extends TimeWindow {
  site: Site;
}
