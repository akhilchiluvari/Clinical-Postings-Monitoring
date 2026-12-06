import { computeDwell, type DwellResult } from '@cpm/shared';

import type { FieldTestConfig } from './session';
import type { LogEvent, StoredSample } from './store';

export interface Gap {
  from: number;
  to: number;
}

export interface FieldTestReport {
  config: FieldTestConfig;
  generatedAt: number;
  durationMs: number;
  sampleCount: number;
  expectedSampleCount: number;
  lastSampleAgeMs: number | null;
  mockedCount: number;
  medianAccuracyMeters: number | null;
  batteryStart: number | null;
  batteryEnd: number | null;
  /** Silences longer than three intervals, longest first. */
  gaps: Gap[];
  dwell: DwellResult;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function buildReport(config: FieldTestConfig, samples: StoredSample[], generatedAt: number): FieldTestReport {
  // A stopped run ends at its stop time. Measuring to "now" made a 40-minute run stopped the
  // day before read as "46 of ~1711 readings, silent 27 h" (OnePlus test, 2026-12-06).
  const now = Math.min(generatedAt, config.stoppedAt ?? generatedAt);
  const intervalMs = config.intervalSeconds * 1000;
  const gapThreshold = intervalMs * 3;
  const times = [config.startedAt, ...samples.map((s) => s.at), now];
  const gaps: Gap[] = [];
  for (let i = 1; i < times.length; i++) {
    if (times[i]! - times[i - 1]! > gapThreshold) gaps.push({ from: times[i - 1]!, to: times[i]! });
  }
  gaps.sort((a, b) => b.to - b.from - (a.to - a.from));

  const batteries = samples.map((s) => s.battery).filter((b): b is number => b !== null);
  const last = samples.at(-1);

  return {
    config,
    generatedAt,
    durationMs: now - config.startedAt,
    sampleCount: samples.length,
    expectedSampleCount: Math.floor((now - config.startedAt) / intervalMs),
    lastSampleAgeMs: last ? generatedAt - last.at : null,
    mockedCount: samples.filter((s) => s.mocked).length,
    medianAccuracyMeters: median(samples.map((s) => s.accuracyMeters).filter((a): a is number => a !== null)),
    batteryStart: batteries[0] ?? null,
    batteryEnd: batteries.at(-1) ?? null,
    gaps,
    dwell: computeDwell({
      samples,
      shift: { start: config.startedAt, end: now },
      breaks: [],
      site: {
        boundary: { kind: 'circle', center: config.center, radiusMeters: config.radiusMeters },
        maxAccuracyMarginMeters: 50,
      },
      maxGapMs: gapThreshold,
      unknownCountsAs: 'absent',
    }),
  };
}

/** Plain-text export the tester can paste into WhatsApp or email. */
export function exportText(report: FieldTestReport, events: LogEvent[], samples: StoredSample[]): string {
  return JSON.stringify(
    {
      report,
      events,
      // Compact rows: [epoch ms, lat, lng, accuracy m, mocked 0/1, battery %]
      samples: samples.map((s) => [
        s.at,
        Number(s.position.latitude.toFixed(6)),
        Number(s.position.longitude.toFixed(6)),
        s.accuracyMeters === null ? null : Math.round(s.accuracyMeters),
        s.mocked ? 1 : 0,
        s.battery === null ? null : Math.round(s.battery * 100),
      ]),
    },
    null,
    1,
  );
}
