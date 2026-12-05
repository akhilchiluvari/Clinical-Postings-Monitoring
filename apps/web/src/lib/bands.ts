/**
 * Validation for an attendance policy's ordered bands (D11), e.g.
 * ≥80% Full day, 75–80% Half day, <75% Absent.
 *
 * Candidate for packages/shared once the server needs the same checks.
 */
import type { AttendanceBand } from '../data/types';

export interface BandIssue {
  level: 'error' | 'warning';
  message: string;
  /** Row the issue belongs to, if any. */
  index?: number;
}

export function validateBands(bands: readonly AttendanceBand[]): BandIssue[] {
  const issues: BandIssue[] = [];
  if (bands.length === 0) {
    issues.push({ level: 'error', message: 'Add at least one band.' });
    return issues;
  }

  const seen = new Map<string, number>();
  bands.forEach((band, index) => {
    const row = `Band ${index + 1}`;
    const label = band.label.trim();
    if (!label) issues.push({ level: 'error', index, message: `${row}: label is required.` });
    else {
      const key = label.toLowerCase();
      const first = seen.get(key);
      if (first !== undefined) issues.push({ level: 'error', index, message: `${row}: label "${label}" is already used by band ${first + 1}.` });
      else seen.set(key, index);
    }
    if (!Number.isFinite(band.minPercent) || band.minPercent < 0 || band.minPercent > 100) {
      issues.push({ level: 'error', index, message: `${row}: threshold must be between 0 and 100%.` });
    }
    if (!Number.isFinite(band.credit) || band.credit < 0) {
      issues.push({ level: 'error', index, message: `${row}: credit must be 0 or more days.` });
    } else if (band.credit > 1) {
      issues.push({ level: 'warning', index, message: `${row}: credit is more than one day.` });
    }
    const prev = bands[index - 1];
    if (prev && Number.isFinite(prev.minPercent) && Number.isFinite(band.minPercent)) {
      if (band.minPercent === prev.minPercent) {
        issues.push({ level: 'error', index, message: `${row} overlaps band ${index}: both start at ${band.minPercent}%.` });
      } else if (band.minPercent > prev.minPercent) {
        issues.push({
          level: 'error',
          index,
          message: `Thresholds must go down: band ${index + 1} (${band.minPercent}%) must be lower than band ${index} (${prev.minPercent}%).`,
        });
      }
      if (band.credit > prev.credit) {
        issues.push({ level: 'warning', index, message: `${row} gives more credit than the band above it.` });
      }
    }
  });

  const last = bands[bands.length - 1];
  if (last && Number.isFinite(last.minPercent) && last.minPercent !== 0) {
    issues.push({
      level: 'error',
      index: bands.length - 1,
      message: `Days below ${last.minPercent}% would match no band. The last band must start at 0%.`,
    });
  }
  return issues;
}

/** Human-readable range for each band, e.g. "≥ 80%", "75 – 80%", "< 75%". */
export function bandRangeLabel(bands: readonly AttendanceBand[], index: number): string {
  const band = bands[index];
  if (!band) return '';
  const upper = index === 0 ? null : bands[index - 1]?.minPercent;
  if (upper === null || upper === undefined) return `≥ ${band.minPercent}%`;
  if (band.minPercent === 0) return `< ${upper}%`;
  return `${band.minPercent} – ${upper}%`;
}
