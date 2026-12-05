import { describe, expect, it } from 'vitest';
import {
  orgUnitAncestry,
  resolvePolicy,
  validatePolicy,
  type AttendancePolicy,
  type OrgUnit,
  type PolicyAssignment,
  type ResolvePolicyInput,
} from './policy';

// Placeholder tree and figures for tests only; real units and rules come from the admin.
const orgUnits: OrgUnit[] = [
  { id: 'uni', parentId: null, type: 'university' },
  { id: 'college', parentId: 'uni', type: 'college' },
  { id: 'dept', parentId: 'college', type: 'department' },
  { id: 'program', parentId: 'dept', type: 'program' },
  { id: 'batch', parentId: 'program', type: 'batch' },
  { id: 'other-batch', parentId: 'program', type: 'batch' },
];

const policy = (id: string): AttendancePolicy => ({
  id,
  name: `Policy ${id}`,
  bands: [
    { label: 'Full day', minPercent: 80, credit: 1 },
    { label: 'Absent', minPercent: 0, credit: 0 },
  ],
  selfieChecksPerShift: 3,
  responseWindowMinutes: 10,
  qrRequired: false,
  maxGapMinutes: 15,
  unknownCountsAs: 'absent',
});

const policies = ['p-uni', 'p-college', 'p-program', 'p-batch', 'p-other', 'p-hospital', 'p-posting', 'p-a', 'p-b'].map(policy);

const base: Omit<ResolvePolicyInput, 'assignments'> = {
  policies,
  orgUnits,
  studentOrgUnitId: 'batch',
  hospitalId: 'hosp-1',
  postingId: 'posting-1',
};

const onUnit = (id: string, policyId: string, orgUnitId: string, priority?: number): PolicyAssignment => ({
  id,
  policyId,
  target: { kind: 'orgUnit', orgUnitId },
  ...(priority === undefined ? {} : { priority }),
});

describe('orgUnitAncestry', () => {
  it('walks from the student unit to the root', () => {
    expect(orgUnitAncestry(orgUnits, 'batch')).toEqual(['batch', 'program', 'dept', 'college', 'uni']);
  });
  it('survives cycles and unknown units', () => {
    const cyclic: OrgUnit[] = [
      { id: 'a', parentId: 'b' },
      { id: 'b', parentId: 'a' },
    ];
    expect(orgUnitAncestry(cyclic, 'a')).toEqual(['a', 'b']);
    expect(orgUnitAncestry(orgUnits, 'missing')).toEqual(['missing']);
  });
});

describe('resolvePolicy', () => {
  const tree = [onUnit('a-uni', 'p-uni', 'uni'), onUnit('a-college', 'p-college', 'college'), onUnit('a-program', 'p-program', 'program')];

  it('picks the deepest org unit in the student ancestry', () => {
    const result = resolvePolicy({ ...base, assignments: tree });
    expect(result?.policy.id).toBe('p-program');
    expect(result?.source).toEqual({
      assignmentId: 'a-program',
      level: 'orgUnit',
      targetId: 'program',
      ancestorDistance: 1,
      priority: 0,
    });
  });

  it('prefers the batch itself over its ancestors', () => {
    const result = resolvePolicy({ ...base, assignments: [...tree, onUnit('a-batch', 'p-batch', 'batch')] });
    expect(result?.policy.id).toBe('p-batch');
    expect(result?.source.ancestorDistance).toBe(0);
  });

  it('ignores units outside the ancestry, such as a sibling batch', () => {
    const result = resolvePolicy({ ...base, assignments: [onUnit('a-uni', 'p-uni', 'uni'), onUnit('a-other', 'p-other', 'other-batch')] });
    expect(result?.policy.id).toBe('p-uni');
  });

  it('ranks hospital above any org unit, and posting above hospital', () => {
    const hospital: PolicyAssignment = { id: 'a-h', policyId: 'p-hospital', target: { kind: 'hospital', hospitalId: 'hosp-1' } };
    const posting: PolicyAssignment = { id: 'a-p', policyId: 'p-posting', target: { kind: 'posting', postingId: 'posting-1' } };
    const withBatch = [...tree, onUnit('a-batch', 'p-batch', 'batch', 100)];
    expect(resolvePolicy({ ...base, assignments: [...withBatch, hospital] })?.source.level).toBe('hospital');
    const result = resolvePolicy({ ...base, assignments: [...withBatch, hospital, posting] });
    expect(result?.policy.id).toBe('p-posting');
    expect(result?.source).toMatchObject({ level: 'posting', targetId: 'posting-1', ancestorDistance: null });
  });

  it('ignores hospitals and postings that are not this student’s', () => {
    const result = resolvePolicy({
      ...base,
      assignments: [
        ...tree,
        { id: 'a-h2', policyId: 'p-hospital', target: { kind: 'hospital', hospitalId: 'hosp-2' } },
        { id: 'a-p2', policyId: 'p-posting', target: { kind: 'posting', postingId: 'posting-2' } },
      ],
    });
    expect(result?.policy.id).toBe('p-program');
  });

  it('breaks ties at the same level by priority, then by id, regardless of input order', () => {
    const a = onUnit('a-2', 'p-a', 'program', 5);
    const b = onUnit('a-1', 'p-b', 'program', 1);
    expect(resolvePolicy({ ...base, assignments: [b, a] })?.policy.id).toBe('p-a');
    expect(resolvePolicy({ ...base, assignments: [a, b] })?.policy.id).toBe('p-a');

    const c = onUnit('a-2', 'p-a', 'program');
    const d = onUnit('a-1', 'p-b', 'program');
    expect(resolvePolicy({ ...base, assignments: [c, d] })?.policy.id).toBe('p-b');
    expect(resolvePolicy({ ...base, assignments: [d, c] })?.policy.id).toBe('p-b');
  });

  it('skips assignments to deleted policies and returns null when nothing applies', () => {
    expect(resolvePolicy({ ...base, assignments: [onUnit('a-x', 'missing', 'batch'), ...tree] })?.policy.id).toBe('p-program');
    expect(resolvePolicy({ ...base, assignments: [] })).toBeNull();
  });

  it('returns a snapshot that later edits to the policy cannot change', () => {
    const editable = policy('p-edit');
    const result = resolvePolicy({ ...base, policies: [editable], assignments: [onUnit('a', 'p-edit', 'uni')] });
    editable.bands[0]!.minPercent = 90;
    editable.maxGapMinutes = 99;
    expect(result?.policy.bands[0]?.minPercent).toBe(80);
    expect(result?.policy.maxGapMinutes).toBe(15);
  });
});

describe('validatePolicy', () => {
  it('accepts a sensible policy', () => {
    expect(validatePolicy(policy('ok'))).toEqual([]);
  });
  it('reports each problem', () => {
    const errors = validatePolicy({
      ...policy('bad'),
      bands: [
        { label: 'A', minPercent: 120, credit: 1 },
        { label: '', minPercent: 50, credit: -1 },
        { label: 'C', minPercent: 50, credit: 0 },
      ],
      selfieChecksPerShift: 2.5,
      responseWindowMinutes: 0,
      maxGapMinutes: -1,
      reviewMarginPercent: -2,
    });
    expect(errors).toHaveLength(8);
    expect(validatePolicy({ ...policy('empty'), bands: [] })).toEqual(['At least one band is required.']);
  });
});
