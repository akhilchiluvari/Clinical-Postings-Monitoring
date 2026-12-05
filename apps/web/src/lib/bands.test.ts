import { describe, expect, it } from 'vitest';
import { bandRangeLabel, validateBands } from './bands';

const valid = [
  { label: 'Full day', minPercent: 80, credit: 1 },
  { label: 'Half day', minPercent: 75, credit: 0.5 },
  { label: 'Absent', minPercent: 0, credit: 0 },
];

const errors = (bands: typeof valid) => validateBands(bands).filter((i) => i.level === 'error');

describe('validateBands', () => {
  it('accepts descending bands that end at 0%', () => {
    expect(validateBands(valid)).toEqual([]);
  });

  it('rejects thresholds that go up', () => {
    const bands = [valid[1]!, valid[0]!, valid[2]!];
    expect(errors(bands).some((i) => i.message.includes('must go down'))).toBe(true);
  });

  it('rejects two bands starting at the same percentage', () => {
    const bands = [valid[0]!, { label: 'Half day', minPercent: 80, credit: 0.5 }, valid[2]!];
    expect(errors(bands).some((i) => i.message.includes('overlaps'))).toBe(true);
  });

  it('rejects a gap at the bottom', () => {
    expect(errors(valid.slice(0, 2)).some((i) => i.message.includes('must start at 0%'))).toBe(true);
  });

  it('rejects out-of-range values and duplicate labels', () => {
    const bands = [
      { label: 'Full day', minPercent: 120, credit: 1 },
      { label: 'full day', minPercent: 0, credit: -1 },
    ];
    expect(errors(bands)).toHaveLength(3);
  });

  it('warns when a lower band earns more credit', () => {
    const issues = validateBands([
      { label: 'Full day', minPercent: 80, credit: 0.5 },
      { label: 'Half day', minPercent: 75, credit: 1 },
      valid[2]!,
    ]);
    expect(issues.some((i) => i.level === 'warning')).toBe(true);
  });
});

describe('bandRangeLabel', () => {
  it('describes each band', () => {
    expect(valid.map((_, i) => bandRangeLabel(valid, i))).toEqual(['≥ 80%', '75 – 80%', '< 75%']);
  });
});
