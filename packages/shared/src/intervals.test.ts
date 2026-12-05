import { describe, expect, it } from 'vitest';
import { clipAndMerge, clipWindow, isWithinAny, mergeWindows, overlapMs, totalMs } from './intervals';

describe('interval helpers', () => {
  it('measures overlap of half-open windows', () => {
    expect(overlapMs({ start: 0, end: 10 }, { start: 5, end: 20 })).toBe(5);
    expect(overlapMs({ start: 0, end: 10 }, { start: 10, end: 20 })).toBe(0);
  });

  it('clips, merges and totals', () => {
    expect(clipWindow({ start: -5, end: 5 }, { start: 0, end: 10 })).toEqual({ start: 0, end: 5 });
    expect(clipWindow({ start: 10, end: 15 }, { start: 0, end: 10 })).toBeNull();
    expect(
      mergeWindows([
        { start: 20, end: 30 },
        { start: 0, end: 10 },
        { start: 10, end: 15 },
        { start: 5, end: 5 },
      ]),
    ).toEqual([
      { start: 0, end: 15 },
      { start: 20, end: 30 },
    ]);
    expect(totalMs([{ start: 0, end: 10 }, { start: 5, end: 15 }])).toBe(15);
    expect(clipAndMerge([{ start: -10, end: 5 }, { start: 8, end: 50 }], { start: 0, end: 10 })).toEqual([
      { start: 0, end: 5 },
      { start: 8, end: 10 },
    ]);
  });

  it('tests membership with an exclusive end', () => {
    expect(isWithinAny(5, [{ start: 0, end: 10 }])).toBe(true);
    expect(isWithinAny(10, [{ start: 0, end: 10 }])).toBe(false);
  });
});
