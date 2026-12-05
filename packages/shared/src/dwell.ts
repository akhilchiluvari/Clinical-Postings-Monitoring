import { isSampleInside } from './geo';
import { clipAndMerge, clipWindow, overlapMs, totalMs } from './intervals';
import type { PresenceSample, Site, SiteInterval, TimeWindow } from './types';

export interface DwellInput {
  /** Readings in any order; readings outside the shift are used only to carry state into it. */
  samples: readonly PresenceSample[];
  shift: TimeWindow;
  /** Excused periods (lunch, approved breaks). Excluded from both the numerator and denominator. */
  breaks: readonly TimeWindow[];
  /** The site the student must be inside, except where `siteOverrides` says otherwise. */
  site: Site;
  /**
   * Periods judged against a different site, e.g. approved off-site duty at an outreach camp.
   * Where entries overlap, the later entry in the list wins.
   */
  siteOverrides?: readonly SiteInterval[];
  /**
   * Excused periods from approved exceptions. Like breaks they leave both sides of the ratio,
   * but they are reported separately. Time that is both a break and excused counts as break.
   */
  excused?: readonly TimeWindow[];
  /** A reading vouches for the student's whereabouts for at most this long. Beyond it, time is unknown. */
  maxGapMs: number;
  /**
   * How unknown time (no readings) is scored. 'absent' is strict: gaps count against the student.
   * 'excluded' removes gaps from the denominator, so only measured time is judged.
   */
  unknownCountsAs: 'absent' | 'excluded';
}

export interface DwellResult {
  /** All durations in milliseconds. */
  insideMs: number;
  outsideMs: number;
  unknownMs: number;
  /** Time covered by mock-location readings. Never counted as inside. */
  suspectMs: number;
  breakMs: number;
  /** Excused time that isn't already break time. */
  excusedMs: number;
  /** Shift length minus breaks and excused time. */
  scheduledMs: number;
  /** Share of judged time spent inside, 0–100. Null when there is no judged time. */
  percentInside: number | null;
  /** Longest stretch without any reading, inside the shift. */
  longestGapMs: number;
  /** Start of the first stretch inside the site during the shift, or null if never inside. */
  firstInsideAt: number | null;
}

type State = 'inside' | 'outside' | 'unknown' | 'suspect';

interface Segment extends TimeWindow {
  state: State;
}

/** Duration of `segment` inside the shift but outside every excluded window. */
function countableMs(segment: TimeWindow, shift: TimeWindow, excluded: readonly TimeWindow[]): number {
  const clipped = clipWindow(segment, shift);
  if (!clipped) return 0;
  return clipped.end - clipped.start - excluded.reduce((sum, w) => sum + overlapMs(clipped, w), 0);
}

/** Which site applies when, across the whole shift. Later overrides win where they overlap. */
function siteTimeline(shift: TimeWindow, site: Site, overrides: readonly SiteInterval[]): SiteInterval[] {
  let timeline: SiteInterval[] = [{ start: shift.start, end: shift.end, site }];
  for (const override of overrides) {
    const clipped = clipWindow(override, shift);
    if (!clipped) continue;
    const next: SiteInterval[] = [];
    for (const piece of timeline) {
      if (piece.end <= clipped.start || piece.start >= clipped.end) {
        next.push(piece);
        continue;
      }
      if (piece.start < clipped.start) next.push({ start: piece.start, end: clipped.start, site: piece.site });
      if (piece.end > clipped.end) next.push({ start: clipped.end, end: piece.end, site: piece.site });
    }
    next.push({ ...clipped, site: override.site });
    timeline = next.sort((a, b) => a.start - b.start);
  }
  return timeline;
}

/**
 * Turns readings into a timeline: each reading holds its state until the next one, up to maxGapMs.
 * A reading's stretch is split wherever the applicable site changes, and judged against each.
 */
function buildSegments(input: DwellInput): Segment[] {
  const { shift, maxGapMs } = input;
  const sites = siteTimeline(shift, input.site, input.siteOverrides ?? []);
  const sorted = [...input.samples].sort((a, b) => a.at - b.at);
  const segments: Segment[] = [];
  let cursor = shift.start;

  for (let i = 0; i < sorted.length; i++) {
    const sample = sorted[i]!;
    const next = sorted[i + 1];
    const validUntil = Math.min(sample.at + maxGapMs, next ? next.at : Number.POSITIVE_INFINITY, shift.end);
    if (validUntil <= shift.start || sample.at >= shift.end) continue;

    const start = Math.max(sample.at, shift.start);
    if (start > cursor) segments.push({ start: cursor, end: start, state: 'unknown' });
    if (sample.mocked) {
      segments.push({ start, end: validUntil, state: 'suspect' });
    } else {
      for (const piece of sites) {
        const part = clipWindow({ start, end: validUntil }, piece);
        if (!part) continue;
        segments.push({ ...part, state: isSampleInside(sample, piece.site) ? 'inside' : 'outside' });
      }
    }
    cursor = Math.max(cursor, validUntil);
  }
  if (cursor < shift.end) segments.push({ start: cursor, end: shift.end, state: 'unknown' });
  return segments;
}

/** Works out how much of a shift the student spent inside the site. Pure and deterministic. */
export function computeDwell(input: DwellInput): DwellResult {
  const { shift } = input;
  const breaks = clipAndMerge(input.breaks, shift);
  const excluded = clipAndMerge([...breaks, ...(input.excused ?? [])], shift);
  const totals: Record<State, number> = { inside: 0, outside: 0, unknown: 0, suspect: 0 };
  let longestGapMs = 0;
  let firstInsideAt: number | null = null;

  for (const segment of buildSegments(input)) {
    totals[segment.state] += countableMs(segment, shift, excluded);
    if (segment.state === 'unknown') longestGapMs = Math.max(longestGapMs, segment.end - segment.start);
    if (segment.state === 'inside' && firstInsideAt === null) firstInsideAt = segment.start;
  }

  const breakMs = totalMs(breaks);
  const excusedMs = totalMs(excluded) - breakMs;
  const scheduledMs = Math.max(0, shift.end - shift.start - breakMs - excusedMs);
  const judgedMs = input.unknownCountsAs === 'excluded' ? scheduledMs - totals.unknown : scheduledMs;

  return {
    insideMs: totals.inside,
    outsideMs: totals.outside,
    unknownMs: totals.unknown,
    suspectMs: totals.suspect,
    breakMs,
    excusedMs,
    scheduledMs,
    // Multiply before dividing so whole-number percentages (exactly 80%) come out exact.
    percentInside: judgedMs > 0 ? (totals.inside * 100) / judgedMs : null,
    longestGapMs,
    firstInsideAt,
  };
}
