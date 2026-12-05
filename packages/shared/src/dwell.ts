import { isSampleInside } from './geo';
import type { PresenceSample, Site, TimeWindow } from './types';

export interface DwellInput {
  /** Readings in any order; readings outside the shift are used only to carry state into it. */
  samples: readonly PresenceSample[];
  shift: TimeWindow;
  /** Excused periods (lunch, approved breaks). Excluded from both the numerator and denominator. */
  breaks: readonly TimeWindow[];
  site: Site;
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
  /** Shift length minus breaks. */
  scheduledMs: number;
  /** Share of judged time spent inside, 0–100. Null when there is no judged time. */
  percentInside: number | null;
  /** Longest stretch without any reading, inside the shift. */
  longestGapMs: number;
}

type State = 'inside' | 'outside' | 'unknown' | 'suspect';

interface Segment extends TimeWindow {
  state: State;
}

function overlap(a: TimeWindow, b: TimeWindow): number {
  return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
}

/** Clips windows to the shift, sorts them and merges overlaps. */
function normalizeBreaks(breaks: readonly TimeWindow[], shift: TimeWindow): TimeWindow[] {
  const clipped = breaks
    .map((b) => ({ start: Math.max(b.start, shift.start), end: Math.min(b.end, shift.end) }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);
  const merged: TimeWindow[] = [];
  for (const b of clipped) {
    const last = merged.at(-1);
    if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
    else merged.push({ ...b });
  }
  return merged;
}

/** Duration of `segment` inside the shift but outside every break. */
function countableMs(segment: TimeWindow, shift: TimeWindow, breaks: readonly TimeWindow[]): number {
  const inShift = overlap(segment, shift);
  if (inShift === 0) return 0;
  const clipped = { start: Math.max(segment.start, shift.start), end: Math.min(segment.end, shift.end) };
  return inShift - breaks.reduce((sum, b) => sum + overlap(clipped, b), 0);
}

/** Turns readings into a timeline: each reading holds its state until the next one, up to maxGapMs. */
function buildSegments(input: DwellInput): Segment[] {
  const { shift, maxGapMs, site } = input;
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
    const state: State = sample.mocked ? 'suspect' : isSampleInside(sample, site) ? 'inside' : 'outside';
    segments.push({ start, end: validUntil, state });
    cursor = Math.max(cursor, validUntil);
  }
  if (cursor < shift.end) segments.push({ start: cursor, end: shift.end, state: 'unknown' });
  return segments;
}

/** Works out how much of a shift the student spent inside the site. Pure and deterministic. */
export function computeDwell(input: DwellInput): DwellResult {
  const { shift } = input;
  const breaks = normalizeBreaks(input.breaks, shift);
  const totals: Record<State, number> = { inside: 0, outside: 0, unknown: 0, suspect: 0 };
  let longestGapMs = 0;

  for (const segment of buildSegments(input)) {
    totals[segment.state] += countableMs(segment, shift, breaks);
    if (segment.state === 'unknown') longestGapMs = Math.max(longestGapMs, segment.end - segment.start);
  }

  const breakMs = breaks.reduce((sum, b) => sum + (b.end - b.start), 0);
  const scheduledMs = Math.max(0, shift.end - shift.start - breakMs);
  const judgedMs = input.unknownCountsAs === 'excluded' ? scheduledMs - totals.unknown : scheduledMs;

  return {
    insideMs: totals.inside,
    outsideMs: totals.outside,
    unknownMs: totals.unknown,
    suspectMs: totals.suspect,
    breakMs,
    scheduledMs,
    percentInside: judgedMs > 0 ? (totals.inside / judgedMs) * 100 : null,
    longestGapMs,
  };
}
