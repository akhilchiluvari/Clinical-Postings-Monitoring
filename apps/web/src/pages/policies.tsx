import { validatePolicy } from '@cpm/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useState, type JSX } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/card';
import { Checkbox, Input, Select } from '../components/ui/input';
import { Field, Label } from '../components/ui/label';
import { EmptyState, LoadingRows, Notice, PageHeader } from '../components/ui/page';
import {
  repository,
  useCollection,
  useCollectionMutations,
  type AttendanceBand,
  type AttendancePolicy,
  type Hospital,
  type OrgUnit,
  type PolicyAssignment,
  type PolicyTarget,
} from '../data';
import { bandRangeLabel, validateBands } from '../lib/bands';
import { buildOrgTree, flattenOrgTree } from '../lib/org-tree';
import { cn } from '../lib/utils';

interface BandDraft {
  label: string;
  minPercent: string;
  credit: string;
}

interface PolicyDraft {
  name: string;
  bands: BandDraft[];
  selfieChecksPerShift: string;
  responseWindowMinutes: string;
  qrRequired: boolean;
  maxGapMinutes: string;
  unknownCountsAs: AttendancePolicy['unknownCountsAs'];
  reviewMarginPercent: string;
  targets: PolicyTarget[];
}

/** Starting point for a new policy. Every value is a placeholder the admin is expected to change. */
const NEW_POLICY: Omit<AttendancePolicy, 'id'> = {
  name: 'New policy',
  bands: [
    { label: 'Present', minPercent: 80, credit: 1 },
    { label: 'Absent', minPercent: 0, credit: 0 },
  ],
  selfieChecksPerShift: 3,
  responseWindowMinutes: 10,
  qrRequired: false,
  maxGapMinutes: 15,
  unknownCountsAs: 'absent',
};

function toDraft(policy: AttendancePolicy, assignments: PolicyAssignment[]): PolicyDraft {
  return {
    name: policy.name,
    bands: policy.bands.map((b) => ({ label: b.label, minPercent: String(b.minPercent), credit: String(b.credit) })),
    selfieChecksPerShift: String(policy.selfieChecksPerShift),
    responseWindowMinutes: String(policy.responseWindowMinutes),
    qrRequired: policy.qrRequired,
    maxGapMinutes: String(policy.maxGapMinutes),
    unknownCountsAs: policy.unknownCountsAs,
    reviewMarginPercent: policy.reviewMarginPercent === undefined ? '' : String(policy.reviewMarginPercent),
    targets: sortTargets(assignments.filter((a) => a.policyId === policy.id).map((a) => structuredClone(a.target))),
  };
}

function num(value: string) {
  return value.trim() === '' ? Number.NaN : Number(value);
}

function parseBands(drafts: BandDraft[]): AttendanceBand[] {
  return drafts.map((b) => ({ label: b.label.trim(), minPercent: num(b.minPercent), credit: num(b.credit) }));
}

function fromDraft(draft: PolicyDraft): Omit<AttendancePolicy, 'id'> {
  const margin = num(draft.reviewMarginPercent);
  return {
    name: draft.name.trim(),
    bands: parseBands(draft.bands),
    selfieChecksPerShift: num(draft.selfieChecksPerShift),
    responseWindowMinutes: num(draft.responseWindowMinutes),
    qrRequired: draft.qrRequired,
    maxGapMinutes: num(draft.maxGapMinutes),
    unknownCountsAs: draft.unknownCountsAs,
    ...(Number.isNaN(margin) ? {} : { reviewMarginPercent: margin }),
  };
}

function sortTargets(targets: PolicyTarget[]) {
  return [...targets].sort((a, b) => targetKey(a).localeCompare(targetKey(b)));
}

function targetKey(target: PolicyTarget): string {
  switch (target.kind) {
    case 'orgUnit':
      return `org:${target.orgUnitId}`;
    case 'hospital':
      return `hospital:${target.hospitalId}`;
    case 'posting':
      return `posting:${target.postingId}`;
  }
}

/** Saves a policy and replaces its assignments with `targets`. */
function useSavePolicy() {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const save = async (id: string, value: Omit<AttendancePolicy, 'id'>, targets: PolicyTarget[]) => {
    setPending(true);
    try {
      await repository.update('policies', id, value);
      const existing = (await repository.list('policyAssignments')).filter((a) => a.policyId === id);
      const keep = new Set(targets.map(targetKey));
      await repository.remove(
        'policyAssignments',
        existing.filter((a) => !keep.has(targetKey(a.target))).map((a) => a.id),
      );
      const have = new Set(existing.map((a) => targetKey(a.target)));
      for (const target of targets) {
        if (!have.has(targetKey(target))) await repository.create('policyAssignments', { policyId: id, target, priority: 0 });
      }
    } finally {
      setPending(false);
      await queryClient.invalidateQueries({ queryKey: ['collection'] });
    }
  };
  return { save, pending };
}

export function PoliciesPage(): JSX.Element {
  const policies = useCollection('policies');
  const assignments = useCollection('policyAssignments');
  const orgUnits = useCollection('orgUnits');
  const hospitals = useCollection('hospitals');
  const { create } = useCollectionMutations('policies');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const list = policies.data ?? [];
  const selected = list.find((p) => p.id === selectedId) ?? list[0];

  return (
    <div>
      <PageHeader
        title="Attendance policies"
        description="How a day's time inside the boundary turns into a result. Attach a policy to org units or hospitals; the most specific one wins (posting › hospital › org unit, nearest unit first). Changes apply to future days only."
        actions={
          <Button
            onClick={async () => {
              const policy = await create.mutateAsync(NEW_POLICY);
              setSelectedId(policy.id);
            }}
          >
            <Plus /> New policy
          </Button>
        }
      />
      {policies.isPending || assignments.isPending ? (
        <LoadingRows />
      ) : list.length === 0 ? (
        <EmptyState title="No policies">Create a policy to define attendance bands.</EmptyState>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[240px_minmax(0,1fr)]">
          <div className="grid content-start gap-2 sm:grid-cols-2 xl:grid-cols-1">
            {list.map((policy) => {
              const count = (assignments.data ?? []).filter((a) => a.policyId === policy.id).length;
              return (
                <button
                  key={policy.id}
                  type="button"
                  onClick={() => setSelectedId(policy.id)}
                  className={cn(
                    'rounded-md border bg-card px-3 py-2 text-left text-sm transition-colors',
                    selected?.id === policy.id ? 'border-primary ring-1 ring-primary' : 'hover:bg-muted',
                  )}
                >
                  <div className="font-medium">{policy.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {policy.bands.length} bands · attached to {count} {count === 1 ? 'place' : 'places'}
                  </div>
                </button>
              );
            })}
          </div>
          {selected ? (
            <PolicyEditor
              key={selected.id}
              policy={selected}
              assignments={assignments.data ?? []}
              allPolicies={list}
              orgUnits={orgUnits.data ?? []}
              hospitals={hospitals.data ?? []}
              onDeleted={() => setSelectedId(null)}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

function PolicyEditor({
  policy,
  assignments,
  allPolicies,
  orgUnits,
  hospitals,
  onDeleted,
}: {
  policy: AttendancePolicy;
  assignments: PolicyAssignment[];
  allPolicies: AttendancePolicy[];
  orgUnits: OrgUnit[];
  hospitals: Hospital[];
  onDeleted: () => void;
}) {
  const { save, pending } = useSavePolicy();
  const assignmentMutations = useCollectionMutations('policyAssignments');
  const { remove } = useCollectionMutations('policies');
  const [draft, setDraft] = useState<PolicyDraft>(() => toDraft(policy, assignments));
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const value = fromDraft(draft);
  const bandIssues = validateBands(value.bands);
  // Ordering/coverage checks above are the dashboard's; everything else comes from the shared validator.
  const sharedErrors = validatePolicy({ ...value, id: policy.id }).filter((e) => !e.toLowerCase().includes('band'));
  const fieldErrors = {
    name: value.name ? null : 'Name is required.',
    selfie: value.selfieChecksPerShift > 12 ? 'At most 12 checks per shift.' : null,
    response: value.responseWindowMinutes > 120 ? 'At most 120 minutes.' : null,
  };
  const hasErrors =
    bandIssues.some((i) => i.level === 'error') || sharedErrors.length > 0 || Object.values(fieldErrors).some(Boolean);
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(policy, assignments));

  const flatUnits = useMemo(() => flattenOrgTree(buildOrgTree(orgUnits)), [orgUnits]);

  // Another policy attached to the same unit or hospital makes "most specific wins" ambiguous.
  const conflicts = [
    ...new Set(
      draft.targets.flatMap((target) =>
        assignments
          .filter((a) => a.policyId !== policy.id && targetKey(a.target) === targetKey(target))
          .map((a) => allPolicies.find((p) => p.id === a.policyId)?.name ?? 'another policy'),
      ),
    ),
  ];

  const setBand = (index: number, patch: Partial<BandDraft>) =>
    setDraft((d) => ({ ...d, bands: d.bands.map((b, i) => (i === index ? { ...b, ...patch } : b)) }));
  const moveBand = (index: number, delta: -1 | 1) =>
    setDraft((d) => {
      const next = [...d.bands];
      const a = next[index];
      const b = next[index + delta];
      if (!a || !b) return d;
      next[index] = b;
      next[index + delta] = a;
      return { ...d, bands: next };
    });
  const toggleTarget = (target: PolicyTarget) =>
    setDraft((d) => {
      const key = targetKey(target);
      const has = d.targets.some((t) => targetKey(t) === key);
      return { ...d, targets: has ? d.targets.filter((t) => targetKey(t) !== key) : sortTargets([...d.targets, target]) };
    });
  const hasTarget = (target: PolicyTarget) => draft.targets.some((t) => targetKey(t) === targetKey(target));

  const onSave = async () => {
    if (hasErrors) return;
    await save(policy.id, value, draft.targets);
    setSavedAt(Date.now());
  };

  const onDelete = async () => {
    if (!window.confirm(`Delete policy "${policy.name}"? Days already computed keep their snapshot.`)) return;
    await assignmentMutations.remove.mutateAsync(assignments.filter((a) => a.policyId === policy.id).map((a) => a.id));
    await remove.mutateAsync([policy.id]);
    onDeleted();
  };

  const allIssues = [
    ...bandIssues.map((i) => ({ level: i.level, message: i.message })),
    ...sharedErrors.map((message) => ({ level: 'error' as const, message })),
  ];

  return (
    <Card className="min-w-0">
      <CardHeader>
        <Field label="Policy name" htmlFor="policy-name" error={fieldErrors.name} className="max-w-md">
          <Input id="policy-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </Field>
      </CardHeader>
      <CardContent className="grid gap-6">
        <section className="grid gap-3">
          <div>
            <CardTitle className="text-sm">Bands</CardTitle>
            <CardDescription>
              Highest threshold first. Each band runs from its threshold up to the band above it; the last band must start at 0%.
            </CardDescription>
          </div>
          <div className="grid gap-2">
            <div className="grid grid-cols-[minmax(7rem,1fr)_5.5rem_5.5rem_5.5rem_auto] gap-2 px-1 text-xs font-medium text-muted-foreground">
              <span>Label</span>
              <span>From (%)</span>
              <span>Credit (days)</span>
              <span>Range</span>
              <span className="w-24" />
            </div>
            {draft.bands.map((band, index) => {
              const rowHasError = bandIssues.some((i) => i.index === index && i.level === 'error');
              return (
                <div key={index} className="grid grid-cols-[minmax(7rem,1fr)_5.5rem_5.5rem_5.5rem_auto] items-center gap-2">
                  <Input
                    value={band.label}
                    aria-label={`Band ${index + 1} label`}
                    aria-invalid={rowHasError || undefined}
                    onChange={(e) => setBand(index, { label: e.target.value })}
                  />
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    aria-label={`Band ${index + 1} threshold`}
                    aria-invalid={rowHasError || undefined}
                    value={band.minPercent}
                    onChange={(e) => setBand(index, { minPercent: e.target.value })}
                  />
                  <Input
                    type="number"
                    min={0}
                    max={1}
                    step={0.25}
                    aria-label={`Band ${index + 1} credit`}
                    value={band.credit}
                    onChange={(e) => setBand(index, { credit: e.target.value })}
                  />
                  <span className="text-sm tabular-nums text-muted-foreground">{bandRangeLabel(value.bands, index)}</span>
                  <div className="flex w-24 justify-end">
                    <Button size="icon" variant="ghost" aria-label="Move up" disabled={index === 0} onClick={() => moveBand(index, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Move down"
                      disabled={index === draft.bands.length - 1}
                      onClick={() => moveBand(index, 1)}
                    >
                      <ArrowDown />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Remove band"
                      disabled={draft.bands.length === 1}
                      onClick={() => setDraft((d) => ({ ...d, bands: d.bands.filter((_, i) => i !== index) }))}
                    >
                      <X />
                    </Button>
                  </div>
                </div>
              );
            })}
            <div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDraft((d) => ({ ...d, bands: [...d.bands, { label: '', minPercent: '', credit: '0' }] }))}
              >
                <Plus /> Add band
              </Button>
            </div>
          </div>
          {allIssues.length ? (
            <Notice tone={allIssues.some((i) => i.level === 'error') ? 'error' : 'warning'}>
              <ul className="list-disc pl-4">
                {allIssues.map((issue) => (
                  <li key={issue.message}>
                    {issue.level === 'warning' ? 'Warning: ' : ''}
                    {issue.message}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : (
            <p className="text-xs text-success">Valid: every percentage from 0 to 100 maps to exactly one band.</p>
          )}
        </section>

        <section className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
          <Field label="Selfie checks per shift" htmlFor="selfie" error={fieldErrors.selfie} hint="Issued at random times during the shift.">
            <Input
              id="selfie"
              type="number"
              min={0}
              max={12}
              value={draft.selfieChecksPerShift}
              onChange={(e) => setDraft({ ...draft, selfieChecksPerShift: e.target.value })}
            />
          </Field>
          <Field label="Response window (minutes)" htmlFor="response" error={fieldErrors.response} hint="Time to answer a check before it counts as missed.">
            <Input
              id="response"
              type="number"
              min={1}
              value={draft.responseWindowMinutes}
              onChange={(e) => setDraft({ ...draft, responseWindowMinutes: e.target.value })}
            />
          </Field>
          <div className="grid content-start gap-1.5">
            <Label>Ward QR</Label>
            <label className="flex h-9 items-center gap-2 text-sm">
              <Checkbox checked={draft.qrRequired} onChange={(e) => setDraft({ ...draft, qrRequired: e.target.checked })} />
              Checks also require scanning the ward QR
            </label>
          </div>
          <Field label="Max gap between readings (minutes)" htmlFor="max-gap" hint="One location reading vouches for at most this long.">
            <Input id="max-gap" type="number" min={1} value={draft.maxGapMinutes} onChange={(e) => setDraft({ ...draft, maxGapMinutes: e.target.value })} />
          </Field>
          <Field label="Time with no readings" htmlFor="unknown" hint="How gaps in location data are scored.">
            <Select
              id="unknown"
              value={draft.unknownCountsAs}
              onChange={(e) => setDraft({ ...draft, unknownCountsAs: e.target.value as PolicyDraft['unknownCountsAs'] })}
            >
              <option value="absent">Counts as outside</option>
              <option value="excluded">Left out of the percentage</option>
            </Select>
          </Field>
          <Field label="Borderline review margin (%)" htmlFor="margin" hint="Flag days this close below a band. Blank for none.">
            <Input
              id="margin"
              type="number"
              min={0}
              step="any"
              value={draft.reviewMarginPercent}
              onChange={(e) => setDraft({ ...draft, reviewMarginPercent: e.target.value })}
            />
          </Field>
        </section>

        <section className="grid gap-3">
          <div>
            <CardTitle className="text-sm">Applies to</CardTitle>
            <CardDescription>Attach to any org unit (covers everything below it) or hospital.</CardDescription>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="max-h-64 overflow-y-auto rounded-md border p-2">
              <div className="px-1 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Org units</div>
              {flatUnits.map(({ unit, depth }) => {
                const target: PolicyTarget = { kind: 'orgUnit', orgUnitId: unit.id };
                return (
                  <label
                    key={unit.id}
                    className="flex items-center gap-2 rounded py-1 pr-1 text-sm hover:bg-muted"
                    style={{ paddingLeft: `${depth + 0.25}rem` }}
                  >
                    <Checkbox checked={hasTarget(target)} onChange={() => toggleTarget(target)} />
                    {unit.name}
                    <span className="text-xs text-muted-foreground">{unit.type}</span>
                  </label>
                );
              })}
            </div>
            <div className="max-h-64 overflow-y-auto rounded-md border p-2">
              <div className="px-1 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Hospitals</div>
              {hospitals.length === 0 ? <p className="px-1 text-sm text-muted-foreground">No hospitals.</p> : null}
              {hospitals.map((hospital) => {
                const target: PolicyTarget = { kind: 'hospital', hospitalId: hospital.id };
                return (
                  <label key={hospital.id} className="flex items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted">
                    <Checkbox checked={hasTarget(target)} onChange={() => toggleTarget(target)} />
                    {hospital.name}
                  </label>
                );
              })}
            </div>
          </div>
          {draft.targets.length === 0 ? (
            <Notice tone="warning">This policy isn't attached to anything, so it won't be used.</Notice>
          ) : null}
          {conflicts.length ? (
            <Notice tone="warning">
              {conflicts.join(', ')} {conflicts.length === 1 ? 'is' : 'are'} attached to the same place. Only one policy should attach
              to a given unit or hospital.
            </Notice>
          ) : null}
        </section>
      </CardContent>
      <CardFooter>
        <Button onClick={onSave} disabled={!dirty || hasErrors || pending}>
          Save policy
        </Button>
        <Button variant="outline" disabled={!dirty} onClick={() => setDraft(toDraft(policy, assignments))}>
          Discard changes
        </Button>
        {dirty ? <Badge variant="warning">Unsaved</Badge> : savedAt ? <Badge variant="success">Saved</Badge> : null}
        <Button variant="ghost" className="ml-auto text-destructive" onClick={onDelete}>
          <Trash2 /> Delete
        </Button>
      </CardFooter>
    </Card>
  );
}
