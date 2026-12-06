import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type JSX } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Input, Select } from '../components/ui/input';
import { Field } from '../components/ui/label';
import { EmptyState, LoadingRows, Notice, PageHeader } from '../components/ui/page';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { useCollection, useCollectionMutations, type Id, type OrgUnit, type Posting, type Student } from '../data';
import { formatIsoDate, todayIst } from '../lib/time';

type DateRange = { startDate: string; endDate: string };

function rangesOverlap(a: DateRange, b: DateRange) {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/** The org unit and all of its ancestors. */
function lineage(orgUnitId: Id, orgUnits: OrgUnit[]): Set<Id> {
  const byId = new Map(orgUnits.map((o) => [o.id, o]));
  const ids = new Set<Id>();
  let current: Id | null = orgUnitId;
  while (current && !ids.has(current)) {
    ids.add(current);
    current = byId.get(current)?.parentId ?? null;
  }
  return ids;
}

/** Org-unit (batch) postings that a student-specific posting overrides on overlapping dates. */
export function overriddenBatchPostings(
  posting: Pick<Posting, 'target' | 'startDate' | 'endDate'> & { id?: Id },
  postings: Posting[],
  students: Student[],
  orgUnits: OrgUnit[],
): Posting[] {
  if (posting.target.kind !== 'student' || !posting.startDate || !posting.endDate) return [];
  const studentId = posting.target.studentId;
  const student = students.find((s) => s.id === studentId);
  if (!student) return [];
  const units = lineage(student.orgUnitId, orgUnits);
  return postings.filter(
    (p) =>
      p.id !== posting.id &&
      p.target.kind === 'orgUnit' &&
      units.has(p.target.orgUnitId) &&
      rangesOverlap(p, posting),
  );
}

/** Display path of an org unit without the root ("College A › Program A1 › Batch 1"). */
function orgUnitPath(id: Id, orgUnits: OrgUnit[]): string {
  const byId = new Map(orgUnits.map((o) => [o.id, o]));
  const names: string[] = [];
  const seen = new Set<Id>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.parentId !== null || names.length === 0) names.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return names.join(' › ') || 'Unknown unit';
}

type Status = 'all' | 'current' | 'upcoming' | 'past';

function postingStatus(p: DateRange, today: string): Exclude<Status, 'all'> {
  if (p.endDate < today) return 'past';
  if (p.startDate > today) return 'upcoming';
  return 'current';
}

interface Draft {
  targetKind: 'orgUnit' | 'student';
  orgUnitId: Id;
  studentId: Id;
  hospitalId: Id;
  wardId: Id;
  startDate: string;
  endDate: string;
  shiftTemplateId: Id;
}

function emptyDraft(): Draft {
  return { targetKind: 'orgUnit', orgUnitId: '', studentId: '', hospitalId: '', wardId: '', startDate: '', endDate: '', shiftTemplateId: '' };
}

function toDraft(p: Posting): Draft {
  return {
    targetKind: p.target.kind,
    orgUnitId: p.target.kind === 'orgUnit' ? p.target.orgUnitId : '',
    studentId: p.target.kind === 'student' ? p.target.studentId : '',
    hospitalId: p.hospitalId,
    wardId: p.wardId ?? '',
    startDate: p.startDate,
    endDate: p.endDate,
    shiftTemplateId: p.shiftTemplateId,
  };
}

export function validatePosting(draft: Draft): string[] {
  const errors: string[] = [];
  if (draft.targetKind === 'orgUnit' && !draft.orgUnitId) errors.push('Pick the batch or org unit being posted.');
  if (draft.targetKind === 'student' && !draft.studentId) errors.push('Pick the student being posted.');
  if (!draft.hospitalId) errors.push('Hospital is required.');
  if (!draft.shiftTemplateId) errors.push('Shift template is required.');
  if (!draft.startDate || !draft.endDate) errors.push('Start and end dates are required.');
  else if (draft.endDate < draft.startDate) errors.push('End date can’t be before the start date.');
  return errors;
}

function draftTarget(draft: Draft): Posting['target'] {
  return draft.targetKind === 'orgUnit'
    ? { kind: 'orgUnit', orgUnitId: draft.orgUnitId }
    : { kind: 'student', studentId: draft.studentId };
}

function usePostingLookups() {
  const orgUnits = useCollection('orgUnits');
  const students = useCollection('students');
  const hospitals = useCollection('hospitals');
  const sites = useCollection('sites');
  const wards = useCollection('wards');
  const shifts = useCollection('shiftTemplates');
  const postings = useCollection('postings');
  return {
    pending: [orgUnits, students, hospitals, sites, wards, shifts, postings].some((q) => q.isPending),
    orgUnits: orgUnits.data ?? [],
    students: students.data ?? [],
    hospitals: hospitals.data ?? [],
    sites: sites.data ?? [],
    wards: wards.data ?? [],
    shifts: shifts.data ?? [],
    postings: postings.data ?? [],
  };
}

export function PostingsPage(): JSX.Element {
  const data = usePostingLookups();
  const { remove } = useCollectionMutations('postings');
  const [editing, setEditing] = useState<{ posting: Posting | null } | null>(null);
  const [hospitalFilter, setHospitalFilter] = useState('');
  const [kindFilter, setKindFilter] = useState<'' | 'orgUnit' | 'student'>('');
  const [statusFilter, setStatusFilter] = useState<Status>('all');
  const [search, setSearch] = useState('');
  const today = todayIst();

  const targetLabel = (p: Posting) => {
    if (p.target.kind === 'orgUnit') return orgUnitPath(p.target.orgUnitId, data.orgUnits);
    const studentId = p.target.studentId;
    const s = data.students.find((x) => x.id === studentId);
    return s ? `${s.fullName} (${s.rollNumber})` : 'Unknown student';
  };
  const hospitalName = (id: Id) => data.hospitals.find((h) => h.id === id)?.name ?? 'Unknown hospital';
  const wardName = (id: Id | null) => (id ? (data.wards.find((w) => w.id === id)?.name ?? 'Unknown ward') : 'Any ward');
  const shiftName = (id: Id) => data.shifts.find((s) => s.id === id)?.name ?? 'Unknown shift';

  const q = search.trim().toLowerCase();
  const rows = data.postings
      .filter((p) => !hospitalFilter || p.hospitalId === hospitalFilter)
      .filter((p) => !kindFilter || p.target.kind === kindFilter)
      .filter((p) => statusFilter === 'all' || postingStatus(p, today) === statusFilter)
      .filter((p) => !q || targetLabel(p).toLowerCase().includes(q))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  const handleDelete = (p: Posting) => {
    if (window.confirm(`Delete the posting of ${targetLabel(p)} at ${hospitalName(p.hospitalId)}?`)) remove.mutate([p.id]);
  };

  return (
    <div>
      <PageHeader
        title="Postings"
        description="Who is posted where, when and on which shift. Post a whole batch (or any org unit), or one student. A student-specific posting overrides their batch’s posting on overlapping dates. Dates are India Standard Time."
        actions={
          <Button onClick={() => setEditing({ posting: null })}>
            <Plus /> New posting
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Search" htmlFor="posting-search" className="w-60">
          <Input id="posting-search" placeholder="Batch or student" value={search} onChange={(e) => setSearch(e.target.value)} />
        </Field>
        <Field label="Hospital" htmlFor="posting-filter-hospital" className="w-56">
          <Select id="posting-filter-hospital" value={hospitalFilter} onChange={(e) => setHospitalFilter(e.target.value)}>
            <option value="">All hospitals</option>
            {data.hospitals.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Posted" htmlFor="posting-filter-kind" className="w-44">
          <Select id="posting-filter-kind" value={kindFilter} onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}>
            <option value="">Batches and students</option>
            <option value="orgUnit">Batches / org units</option>
            <option value="student">Individual students</option>
          </Select>
        </Field>
        <Field label="When" htmlFor="posting-filter-status" className="w-36">
          <Select id="posting-filter-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as Status)}>
            <option value="all">Any time</option>
            <option value="current">Current</option>
            <option value="upcoming">Upcoming</option>
            <option value="past">Past</option>
          </Select>
        </Field>
      </div>
      {data.pending ? (
        <LoadingRows />
      ) : data.postings.length === 0 ? (
        <EmptyState title="No postings yet">Create one to send a batch or a student to a hospital.</EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="No postings match these filters" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Posted</TableHead>
              <TableHead>Hospital / ward</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead>Shift</TableHead>
              <TableHead className="w-40" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => {
              const overridden = overriddenBatchPostings(p, data.postings, data.students, data.orgUnits);
              const status = postingStatus(p, today);
              return (
                <TableRow key={p.id}>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{p.target.kind === 'orgUnit' ? 'Batch' : 'Student'}</Badge>
                      <span className="font-medium">{targetLabel(p)}</span>
                    </div>
                    {overridden.length > 0 ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Overrides the batch posting at {overridden.map((o) => hospitalName(o.hospitalId)).join(', ')} on overlapping dates.
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <div>{hospitalName(p.hospitalId)}</div>
                    <div className="text-xs text-muted-foreground">{wardName(p.wardId)}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div>
                      {formatIsoDate(p.startDate)} – {formatIsoDate(p.endDate)}
                    </div>
                    <div className="text-xs capitalize text-muted-foreground">{status}</div>
                  </TableCell>
                  <TableCell>{shiftName(p.shiftTemplateId)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => setEditing({ posting: p })}>
                        <Pencil /> Edit
                      </Button>
                      <Button size="icon" variant="ghost" aria-label="Delete posting" onClick={() => handleDelete(p)}>
                        <Trash2 className="text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <PostingDialog
        key={editing?.posting?.id ?? (editing ? 'new' : 'closed')}
        open={editing !== null}
        posting={editing?.posting ?? null}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

function PostingDialog({ open, posting, onClose }: { open: boolean; posting: Posting | null; onClose: () => void }) {
  const data = usePostingLookups();
  const { create, update } = useCollectionMutations('postings');
  const [draft, setDraft] = useState<Draft>(() => (posting ? toDraft(posting) : emptyDraft()));
  const [submitted, setSubmitted] = useState(false);
  const errors = validatePosting(draft);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const hospitalSiteIds = new Set(data.sites.filter((s) => s.hospitalId === draft.hospitalId).map((s) => s.id));
  const hospitalWards = data.wards.filter((w) => hospitalSiteIds.has(w.siteId));
  const siteName = (siteId: Id) => data.sites.find((s) => s.id === siteId)?.name ?? '';
  const orgOptions = [...data.orgUnits]
    .map((o) => ({ id: o.id, label: `${orgUnitPath(o.id, data.orgUnits)} (${o.type})` }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const studentOptions = [...data.students].sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));

  const overridden =
    draft.targetKind === 'student' && draft.studentId
      ? overriddenBatchPostings(
          { id: posting?.id, target: draftTarget(draft), startDate: draft.startDate, endDate: draft.endDate },
          data.postings,
          data.students,
          data.orgUnits,
        )
      : [];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.length) return;
    const value: Omit<Posting, 'id'> = {
      target: draftTarget(draft),
      hospitalId: draft.hospitalId,
      wardId: draft.wardId || null,
      startDate: draft.startDate,
      endDate: draft.endDate,
      shiftTemplateId: draft.shiftTemplateId,
    };
    if (posting) await update.mutateAsync({ id: posting.id, patch: value });
    else await create.mutateAsync(value);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={posting ? 'Edit posting' : 'New posting'}
      description="Dates are inclusive, in India Standard Time."
      className="max-w-xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="posting-form" disabled={create.isPending || update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="posting-form" className="grid gap-4" onSubmit={submit}>
        <div className="grid grid-cols-[160px_1fr] gap-3">
          <Field label="Post" htmlFor="posting-kind">
            <Select id="posting-kind" value={draft.targetKind} onChange={(e) => set('targetKind', e.target.value as Draft['targetKind'])}>
              <option value="orgUnit">A batch / org unit</option>
              <option value="student">One student</option>
            </Select>
          </Field>
          {draft.targetKind === 'orgUnit' ? (
            <Field label="Batch or org unit" htmlFor="posting-org">
              <Select id="posting-org" value={draft.orgUnitId} onChange={(e) => set('orgUnitId', e.target.value)}>
                <option value="">Choose…</option>
                {orgOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="Student" htmlFor="posting-student">
              <Select id="posting-student" value={draft.studentId} onChange={(e) => set('studentId', e.target.value)}>
                <option value="">Choose…</option>
                {studentOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.rollNumber} · {s.fullName}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Hospital" htmlFor="posting-hospital">
            <Select
              id="posting-hospital"
              value={draft.hospitalId}
              onChange={(e) => setDraft((d) => ({ ...d, hospitalId: e.target.value, wardId: '' }))}
            >
              <option value="">Choose…</option>
              {data.hospitals.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Ward (optional)" htmlFor="posting-ward">
            <Select id="posting-ward" value={draft.wardId} disabled={!draft.hospitalId} onChange={(e) => set('wardId', e.target.value)}>
              <option value="">Any ward</option>
              {hospitalWards.map((w) => (
                <option key={w.id} value={w.id}>
                  {siteName(w.siteId)} · {w.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Start date" htmlFor="posting-start">
            <Input id="posting-start" type="date" value={draft.startDate} onChange={(e) => set('startDate', e.target.value)} />
          </Field>
          <Field label="End date" htmlFor="posting-end">
            <Input id="posting-end" type="date" value={draft.endDate} min={draft.startDate || undefined} onChange={(e) => set('endDate', e.target.value)} />
          </Field>
          <Field label="Shift template" htmlFor="posting-shift">
            <Select id="posting-shift" value={draft.shiftTemplateId} onChange={(e) => set('shiftTemplateId', e.target.value)}>
              <option value="">Choose…</option>
              {data.shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {overridden.length > 0 ? (
          <Notice tone="warning">
            This student’s batch is already posted on overlapping dates (
            {overridden
              .map((o) => `${data.hospitals.find((h) => h.id === o.hospitalId)?.name ?? 'Unknown hospital'}, ${formatIsoDate(o.startDate)} – ${formatIsoDate(o.endDate)}`)
              .join('; ')}
            ). The student-specific posting wins on those dates.
          </Notice>
        ) : null}
        {submitted && errors.length ? (
          <Notice tone="error">
            <ul className="list-disc pl-4">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
      </form>
    </Dialog>
  );
}
