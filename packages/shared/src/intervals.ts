import type { TimeWindow } from './types';

/** Length of the overlap of two half-open windows, in the same unit as the inputs. */
export function overlapMs(a: TimeWindow, b: TimeWindow): number {
  return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
}

/** The part of `window` inside `bounds`, or null when they don't overlap. */
export function clipWindow(window: TimeWindow, bounds: TimeWindow): TimeWindow | null {
  const start = Math.max(window.start, bounds.start);
  const end = Math.min(window.end, bounds.end);
  return end > start ? { start, end } : null;
}

/** Sorts windows, drops empty ones and merges any that overlap or touch. Returns new objects. */
export function mergeWindows(windows: readonly TimeWindow[]): TimeWindow[] {
  const sorted = windows
    .filter((w) => w.end > w.start)
    .map((w) => ({ start: w.start, end: w.end }))
    .sort((a, b) => a.start - b.start);
  const merged: TimeWindow[] = [];
  for (const w of sorted) {
    const last = merged.at(-1);
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else merged.push(w);
  }
  return merged;
}

/** Total length of the windows, counting overlapping time once. */
export function totalMs(windows: readonly TimeWindow[]): number {
  return mergeWindows(windows).reduce((sum, w) => sum + (w.end - w.start), 0);
}

/** Clips every window to `bounds`, then merges them. */
export function clipAndMerge(windows: readonly TimeWindow[], bounds: TimeWindow): TimeWindow[] {
  return mergeWindows(windows.flatMap((w) => clipWindow(w, bounds) ?? []));
}

/** Whether an instant falls inside any of the windows. */
export function isWithinAny(at: number, windows: readonly TimeWindow[]): boolean {
  return windows.some((w) => at >= w.start && at < w.end);
}
