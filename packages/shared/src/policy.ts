import type { AttendanceBand } from './classify';

/**
 * The admin's attendance rules (D11). Every number here is configuration: nothing in the
 * computation assumes 80%, 3 checks or any other client figure.
 */
export interface AttendancePolicy {
  id: string;
  name: string;
  /** Ordered scale, e.g. ≥80% full day, ≥75% half day, ≥0% absent. Any order is accepted. */
  bands: AttendanceBand[];
  /** Random selfie checks the server issues per shift. */
  selfieChecksPerShift: number;
  /** Minutes a student has to answer a check before it counts as missed. */
  responseWindowMinutes: number;
  /** Whether checks must include a scan of the rotating ward QR. */
  qrRequired: boolean;
  /** A reading vouches for the student's whereabouts for at most this many minutes. */
  maxGapMinutes: number;
  /** How time with no readings is scored; see DwellInput.unknownCountsAs. */
  unknownCountsAs: 'absent' | 'excluded';
  /**
   * Optional: a day whose percentage falls within this many points below a band's minimum is
   * flagged as borderline for review (D13). Omit or 0 for no borderline flag.
   */
  reviewMarginPercent?: number;
}

/** A node in the admin-defined org tree (university → college → department → program → batch). */
export interface OrgUnit {
  id: string;
  /** Null for a root unit. */
  parentId: string | null;
  /** Free text, e.g. 'batch' or 'program'. Not used for resolution; depth in the tree is. */
  type?: string;
}

export type PolicyTarget =
  | { kind: 'orgUnit'; orgUnitId: string }
  | { kind: 'hospital'; hospitalId: string }
  | { kind: 'posting'; postingId: string };

/** Attaches a policy to an org unit, hospital or posting. */
export interface PolicyAssignment {
  id: string;
  policyId: string;
  target: PolicyTarget;
  /** Breaks ties between assignments at the same level: higher wins. Defaults to 0. */
  priority?: number;
}

export type PolicyLevel = PolicyTarget['kind'];

/** Where the winning policy came from, kept with each day's result (D11). */
export interface PolicySource {
  assignmentId: string;
  level: PolicyLevel;
  targetId: string;
  /** For org-unit matches: 0 = the student's own unit (batch), 1 = its parent, and so on. */
  ancestorDistance: number | null;
  priority: number;
}

/** A frozen copy of the policy used for a day, plus where it came from. */
export interface PolicySnapshot {
  policy: AttendancePolicy;
  source: PolicySource;
}

export interface ResolvePolicyInput {
  policies: readonly AttendancePolicy[];
  assignments: readonly PolicyAssignment[];
  orgUnits: readonly OrgUnit[];
  /** The unit the student belongs to, normally a batch. */
  studentOrgUnitId: string;
  hospitalId: string;
  postingId: string;
}

/**
 * The student's unit followed by each ancestor up to the root. Stops at a missing parent or a
 * cycle rather than looping, so bad data degrades to a shorter chain.
 */
export function orgUnitAncestry(orgUnits: readonly OrgUnit[], unitId: string): string[] {
  const byId = new Map(orgUnits.map((u) => [u.id, u]));
  const chain: string[] = [];
  const seen = new Set<string>();
  let current = byId.get(unitId);
  if (!current) return [unitId];
  while (current && !seen.has(current.id)) {
    chain.push(current.id);
    seen.add(current.id);
    current = current.parentId === null ? undefined : byId.get(current.parentId);
  }
  return chain;
}

function copyPolicy(policy: AttendancePolicy): AttendancePolicy {
  return { ...policy, bands: policy.bands.map((b) => ({ ...b })) };
}

function targetId(target: PolicyTarget): string {
  switch (target.kind) {
    case 'orgUnit':
      return target.orgUnitId;
    case 'hospital':
      return target.hospitalId;
    case 'posting':
      return target.postingId;
  }
}

/**
 * Picks the policy for a student's posting. Most specific wins: posting, then hospital, then the
 * nearest org unit in the student's ancestry (batch before program before department, …).
 * Ties at the same level go to the higher priority, then the smaller assignment id, so the
 * result never depends on input order. Assignments pointing at unknown policies are skipped.
 * Returns null when nothing applies.
 */
export function resolvePolicy(input: ResolvePolicyInput): PolicySnapshot | null {
  const policies = new Map(input.policies.map((p) => [p.id, p]));
  const ancestry = orgUnitAncestry(input.orgUnits, input.studentOrgUnitId);

  const candidates: { rank: number; source: PolicySource; policy: AttendancePolicy }[] = [];
  for (const assignment of input.assignments) {
    const policy = policies.get(assignment.policyId);
    if (!policy) continue;
    const { target } = assignment;
    let rank: number;
    let ancestorDistance: number | null = null;
    if (target.kind === 'posting') {
      if (target.postingId !== input.postingId) continue;
      rank = 0;
    } else if (target.kind === 'hospital') {
      if (target.hospitalId !== input.hospitalId) continue;
      rank = 1;
    } else {
      const distance = ancestry.indexOf(target.orgUnitId);
      if (distance < 0) continue;
      ancestorDistance = distance;
      rank = 2 + distance;
    }
    const priority = assignment.priority ?? 0;
    candidates.push({
      rank,
      policy,
      source: { assignmentId: assignment.id, level: target.kind, targetId: targetId(target), ancestorDistance, priority },
    });
  }

  candidates.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.source.priority - a.source.priority ||
      (a.source.assignmentId < b.source.assignmentId ? -1 : a.source.assignmentId > b.source.assignmentId ? 1 : 0),
  );
  const winner = candidates[0];
  return winner ? { policy: copyPolicy(winner.policy), source: winner.source } : null;
}

/** Problems with a policy as the admin entered it. Empty when the policy is usable. */
export function validatePolicy(policy: AttendancePolicy): string[] {
  const errors: string[] = [];
  if (policy.bands.length === 0) errors.push('At least one band is required.');
  const seen = new Set<number>();
  for (const band of policy.bands) {
    if (!band.label.trim()) errors.push('Every band needs a label.');
    if (!(band.minPercent >= 0 && band.minPercent <= 100)) errors.push(`Band "${band.label}": minimum must be 0–100.`);
    if (!(band.credit >= 0)) errors.push(`Band "${band.label}": credit must be 0 or more.`);
    if (seen.has(band.minPercent)) errors.push(`Two bands share the minimum ${band.minPercent}%.`);
    seen.add(band.minPercent);
  }
  if (!Number.isInteger(policy.selfieChecksPerShift) || policy.selfieChecksPerShift < 0)
    errors.push('Selfie checks per shift must be a whole number, 0 or more.');
  if (!(policy.responseWindowMinutes > 0)) errors.push('Response window must be more than 0 minutes.');
  if (!(policy.maxGapMinutes > 0)) errors.push('Maximum gap must be more than 0 minutes.');
  if (policy.reviewMarginPercent !== undefined && !(policy.reviewMarginPercent >= 0))
    errors.push('Review margin must be 0 or more.');
  return errors;
}
