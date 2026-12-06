/**
 * Which posting applies to a student on a date. The schema allows postings to a student and to
 * any org unit above them; it leaves the precedence to the server (supabase/README.md):
 *   1. a personal posting beats an org-unit posting;
 *   2. among org-unit postings, the nearest unit (batch before program ...) wins;
 *   3. then the most recently created, then the smallest id (deterministic).
 */
import type { PostingRow } from './rows.ts';

export function postingCovers(p: Pick<PostingRow, 'start_date' | 'end_date'>, date: string): boolean {
  return p.start_date <= date && date <= p.end_date;
}

/**
 * @param ancestry the student's batch followed by each ancestor unit (orgUnitAncestry).
 */
export function effectivePosting(
  postings: readonly PostingRow[],
  studentId: string,
  ancestry: readonly string[],
  date: string,
): PostingRow | null {
  let best: { posting: PostingRow; rank: number } | null = null;
  for (const posting of postings) {
    if (!postingCovers(posting, date)) continue;
    let rank: number;
    if (posting.student_id !== null) {
      if (posting.student_id !== studentId) continue;
      rank = 0;
    } else {
      const distance = posting.org_unit_id === null ? -1 : ancestry.indexOf(posting.org_unit_id);
      if (distance < 0) continue;
      rank = 1 + distance;
    }
    if (
      !best ||
      rank < best.rank ||
      (rank === best.rank &&
        (posting.created_at > best.posting.created_at ||
          (posting.created_at === best.posting.created_at && posting.id < best.posting.id)))
    ) {
      best = { posting, rank };
    }
  }
  return best?.posting ?? null;
}
