import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type JSX } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Dialog } from '../components/ui/dialog';
import { Input, Select } from '../components/ui/input';
import { Field } from '../components/ui/label';
import { EmptyState, LoadingRows, Notice, PageHeader } from '../components/ui/page';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { useCollection, useCollectionMutations, type Holiday, type HolidayScope, type StudentLeave } from '../data';
import { formatIsoDate } from '../lib/time';

function ErrorList({ errors }: { errors: string[] }) {
  return (
    <Notice tone="error">
      <ul className="list-disc pl-4">
        {errors.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
    </Notice>
  );
}

export function CalendarPage(): JSX.Element {
  return (
    <div>
      <PageHeader
        title="Calendar"
        description="Holidays and approved leave. On these days no attendance is expected, so they never count as absence. Dates are India Standard Time."
      />
      <div className="grid gap-6">
        <HolidaysCard />
        <LeaveCard />
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Holidays
 * --------------------------------------------------------------------------------------------*/

interface HolidayDraft {
  date: string;
  name: string;
  scopeKind: HolidayScope['kind'];
  orgUnitId: string;
  hospitalId: string;
}

export function validateHoliday(d: HolidayDraft): string[] {
  const errors: string[] = [];
  if (!d.date) errors.push('Date is required.');
  if (!d.name.trim()) errors.push('Name is required.');
  if (d.scopeKind === 'orgUnit' && !d.orgUnitId) errors.push('Pick the org unit this holiday applies to.');
  if (d.scopeKind === 'hospital' && !d.hospitalId) errors.push('Pick the hospital this holiday applies to.');
  return errors;
}

function toHolidayDraft(h: Holiday | null): HolidayDraft {
  if (!h) return { date: '', name: '', scopeKind: 'global', orgUnitId: '', hospitalId: '' };
  return {
    date: h.date,
    name: h.name,
    scopeKind: h.scope.kind,
    orgUnitId: h.scope.kind === 'orgUnit' ? h.scope.orgUnitId : '',
    hospitalId: h.scope.kind === 'hospital' ? h.scope.hospitalId : '',
  };
}

function HolidaysCard() {
  const holidays = useCollection('holidays');
  const orgUnits = useCollection('orgUnits');
  const hospitals = useCollection('hospitals');
  const { remove } = useCollectionMutations('holidays');
  const [editing, setEditing] = useState<{ holiday: Holiday | null } | null>(null);

  const scopeLabel = (scope: HolidayScope) => {
    if (scope.kind === 'global') return 'Everyone';
    if (scope.kind === 'orgUnit') {
      const id = scope.orgUnitId;
      const unit = (orgUnits.data ?? []).find((o) => o.id === id);
      return unit ? `${unit.type}: ${unit.name}` : 'Unknown org unit';
    }
    const id = scope.hospitalId;
    return (hospitals.data ?? []).find((h) => h.id === id)?.name ?? 'Unknown hospital';
  };

  const rows = [...(holidays.data ?? [])].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle>Holidays</CardTitle>
          <CardDescription>For everyone, for one org unit (and everything under it), or for one hospital.</CardDescription>
        </div>
        <Button size="sm" onClick={() => setEditing({ holiday: null })}>
          <Plus /> Add holiday
        </Button>
      </CardHeader>
      <CardContent>
        {holidays.isPending ? (
          <LoadingRows />
        ) : rows.length === 0 ? (
          <EmptyState title="No holidays" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Applies to</TableHead>
                <TableHead className="w-32" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((h) => (
                <TableRow key={h.id}>
                  <TableCell className="whitespace-nowrap">{formatIsoDate(h.date)}</TableCell>
                  <TableCell className="font-medium">{h.name}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{h.scope.kind === 'global' ? 'Global' : h.scope.kind === 'orgUnit' ? 'Org unit' : 'Hospital'}</Badge>{' '}
                    {h.scope.kind === 'global' ? null : scopeLabel(h.scope)}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" aria-label="Edit holiday" onClick={() => setEditing({ holiday: h })}>
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Delete holiday"
                        onClick={() => window.confirm(`Delete holiday "${h.name}"?`) && remove.mutate([h.id])}
                      >
                        <Trash2 className="text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <HolidayDialog
        key={editing?.holiday?.id ?? (editing ? 'new' : 'closed')}
        open={editing !== null}
        holiday={editing?.holiday ?? null}
        onClose={() => setEditing(null)}
      />
    </Card>
  );
}

function HolidayDialog({ open, holiday, onClose }: { open: boolean; holiday: Holiday | null; onClose: () => void }) {
  const orgUnits = useCollection('orgUnits');
  const hospitals = useCollection('hospitals');
  const { create, update } = useCollectionMutations('holidays');
  const [draft, setDraft] = useState<HolidayDraft>(() => toHolidayDraft(holiday));
  const [submitted, setSubmitted] = useState(false);
  const errors = validateHoliday(draft);
  const set = <K extends keyof HolidayDraft>(key: K, value: HolidayDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.length) return;
    const scope: HolidayScope =
      draft.scopeKind === 'global'
        ? { kind: 'global' }
        : draft.scopeKind === 'orgUnit'
          ? { kind: 'orgUnit', orgUnitId: draft.orgUnitId }
          : { kind: 'hospital', hospitalId: draft.hospitalId };
    const value: Omit<Holiday, 'id'> = { date: draft.date, name: draft.name.trim(), scope };
    if (holiday) await update.mutateAsync({ id: holiday.id, patch: value });
    else await create.mutateAsync(value);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={holiday ? 'Edit holiday' : 'New holiday'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="holiday-form" disabled={create.isPending || update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="holiday-form" className="grid gap-4" onSubmit={submit}>
        <div className="grid grid-cols-[160px_1fr] gap-3">
          <Field label="Date" htmlFor="holiday-date">
            <Input id="holiday-date" type="date" value={draft.date} onChange={(e) => set('date', e.target.value)} />
          </Field>
          <Field label="Name" htmlFor="holiday-name">
            <Input id="holiday-name" value={draft.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-[160px_1fr] gap-3">
          <Field label="Applies to" htmlFor="holiday-scope">
            <Select id="holiday-scope" value={draft.scopeKind} onChange={(e) => set('scopeKind', e.target.value as HolidayScope['kind'])}>
              <option value="global">Everyone</option>
              <option value="orgUnit">An org unit</option>
              <option value="hospital">A hospital</option>
            </Select>
          </Field>
          {draft.scopeKind === 'orgUnit' ? (
            <Field label="Org unit" htmlFor="holiday-org">
              <Select id="holiday-org" value={draft.orgUnitId} onChange={(e) => set('orgUnitId', e.target.value)}>
                <option value="">Choose…</option>
                {(orgUnits.data ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.type}: {o.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : draft.scopeKind === 'hospital' ? (
            <Field label="Hospital" htmlFor="holiday-hospital">
              <Select id="holiday-hospital" value={draft.hospitalId} onChange={(e) => set('hospitalId', e.target.value)}>
                <option value="">Choose…</option>
                {(hospitals.data ?? []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
        {submitted && errors.length ? <ErrorList errors={errors} /> : null}
      </form>
    </Dialog>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Approved leave
 * --------------------------------------------------------------------------------------------*/

interface LeaveDraft {
  studentId: string;
  startDate: string;
  endDate: string;
  reason: string;
}

export function validateLeave(d: LeaveDraft): string[] {
  const errors: string[] = [];
  if (!d.studentId) errors.push('Pick the student.');
  if (!d.startDate || !d.endDate) errors.push('Start and end dates are required.');
  else if (d.endDate < d.startDate) errors.push('End date can’t be before the start date.');
  return errors;
}

function LeaveCard() {
  const leaves = useCollection('leaves');
  const students = useCollection('students');
  const { remove } = useCollectionMutations('leaves');
  const [editing, setEditing] = useState<{ leave: StudentLeave | null } | null>(null);

  const studentLabel = (id: string) => {
    const s = (students.data ?? []).find((x) => x.id === id);
    return s ? `${s.fullName} (${s.rollNumber})` : 'Unknown student';
  };
  const rows = [...(leaves.data ?? [])].sort((a, b) => a.startDate.localeCompare(b.startDate));

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle>Approved leave</CardTitle>
          <CardDescription>Whole days, both ends inclusive. Only approved leave is recorded here.</CardDescription>
        </div>
        <Button size="sm" onClick={() => setEditing({ leave: null })}>
          <Plus /> Add leave
        </Button>
      </CardHeader>
      <CardContent>
        {leaves.isPending ? (
          <LoadingRows />
        ) : rows.length === 0 ? (
          <EmptyState title="No approved leave" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead className="w-32" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="font-medium">{studentLabel(l.studentId)}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatIsoDate(l.startDate)} – {formatIsoDate(l.endDate)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{l.reason || '—'}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" aria-label="Edit leave" onClick={() => setEditing({ leave: l })}>
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Delete leave"
                        onClick={() => window.confirm(`Delete this leave for ${studentLabel(l.studentId)}?`) && remove.mutate([l.id])}
                      >
                        <Trash2 className="text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <LeaveDialog
        key={editing?.leave?.id ?? (editing ? 'new' : 'closed')}
        open={editing !== null}
        leave={editing?.leave ?? null}
        onClose={() => setEditing(null)}
      />
    </Card>
  );
}

function LeaveDialog({ open, leave, onClose }: { open: boolean; leave: StudentLeave | null; onClose: () => void }) {
  const students = useCollection('students');
  const { create, update } = useCollectionMutations('leaves');
  const [draft, setDraft] = useState<LeaveDraft>(() =>
    leave
      ? { studentId: leave.studentId, startDate: leave.startDate, endDate: leave.endDate, reason: leave.reason }
      : { studentId: '', startDate: '', endDate: '', reason: '' },
  );
  const [submitted, setSubmitted] = useState(false);
  const errors = validateLeave(draft);
  const set = <K extends keyof LeaveDraft>(key: K, value: LeaveDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.length) return;
    const value: Omit<StudentLeave, 'id'> = {
      studentId: draft.studentId,
      startDate: draft.startDate,
      endDate: draft.endDate,
      reason: draft.reason.trim(),
    };
    if (leave) await update.mutateAsync({ id: leave.id, patch: value });
    else await create.mutateAsync(value);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={leave ? 'Edit leave' : 'Add approved leave'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="leave-form" disabled={create.isPending || update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="leave-form" className="grid gap-4" onSubmit={submit}>
        <Field label="Student" htmlFor="leave-student">
          <Select id="leave-student" value={draft.studentId} onChange={(e) => set('studentId', e.target.value)}>
            <option value="">Choose…</option>
            {[...(students.data ?? [])]
              .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.rollNumber} · {s.fullName}
                </option>
              ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" htmlFor="leave-start">
            <Input id="leave-start" type="date" value={draft.startDate} onChange={(e) => set('startDate', e.target.value)} />
          </Field>
          <Field label="To (inclusive)" htmlFor="leave-end">
            <Input id="leave-end" type="date" value={draft.endDate} min={draft.startDate || undefined} onChange={(e) => set('endDate', e.target.value)} />
          </Field>
        </div>
        <Field label="Reason" htmlFor="leave-reason">
          <Input id="leave-reason" value={draft.reason} onChange={(e) => set('reason', e.target.value)} />
        </Field>
        {submitted && errors.length ? <ErrorList errors={errors} /> : null}
      </form>
    </Dialog>
  );
}
