import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent, type JSX } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Dialog } from '../components/ui/dialog';
import { Checkbox, Input, Select } from '../components/ui/input';
import { Field } from '../components/ui/label';
import { EmptyState, LoadingRows, Notice, PageHeader } from '../components/ui/page';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import {
  useCollection,
  useCollectionMutations,
  type ExceptionRequest,
  type ExceptionRequestStatus,
  type ExceptionType,
  type PostingTarget,
} from '../data';
import { formatTimestampIst } from '../lib/time';

const IST_OFFSET_MS = 330 * 60_000;

/** `YYYY-MM-DDTHH:mm` typed in IST → UTC ISO timestamp (D16). */
export function istLocalToUtcIso(local: string): string {
  return new Date(`${local}:00+05:30`).toISOString();
}

/** UTC ISO timestamp → `YYYY-MM-DDTHH:mm` in IST, for a datetime-local input. */
export function utcIsoToIstLocal(iso: string): string {
  return new Date(Date.parse(iso) + IST_OFFSET_MS).toISOString().slice(0, 16);
}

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

function YesNo({ value }: { value: boolean }) {
  return <Badge variant={value ? 'default' : 'secondary'}>{value ? 'Yes' : 'No'}</Badge>;
}

export function ExceptionsPage(): JSX.Element {
  return (
    <div>
      <PageHeader
        title="Exceptions"
        description="Planned time away from the posted ward, such as outreach camps or official errands. Exception types decide how that time is treated; requests are approved or rejected here. Times are India Standard Time."
      />
      <div className="grid gap-6">
        <RequestsCard />
        <TypesCard />
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Exception types
 * --------------------------------------------------------------------------------------------*/

function TypesCard() {
  const types = useCollection('exceptionTypes');
  const requests = useCollection('exceptionRequests');
  const { remove } = useCollectionMutations('exceptionTypes');
  const [editing, setEditing] = useState<{ type: ExceptionType | null } | null>(null);

  const handleDelete = (t: ExceptionType) => {
    const used = (requests.data ?? []).filter((r) => r.typeId === t.id).length;
    if (used > 0) {
      window.alert(`"${t.name}" is used by ${used} request${used === 1 ? '' : 's'}. Delete or change those first.`);
      return;
    }
    if (window.confirm(`Delete exception type "${t.name}"?`)) remove.mutate([t.id]);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle>Exception types</CardTitle>
          <CardDescription>
            Excused time is removed from the scheduled time, like a break. An alternate site means tracking follows the exception’s site instead of the posting’s.
          </CardDescription>
        </div>
        <Button size="sm" onClick={() => setEditing({ type: null })}>
          <Plus /> Add type
        </Button>
      </CardHeader>
      <CardContent>
        {types.isPending ? (
          <LoadingRows />
        ) : (types.data ?? []).length === 0 ? (
          <EmptyState title="No exception types" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Counts as excused</TableHead>
                <TableHead>Alternate site allowed</TableHead>
                <TableHead>Students can request</TableHead>
                <TableHead className="w-32" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(types.data ?? []).map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.name}</TableCell>
                  <TableCell>
                    <YesNo value={t.countsAsExcused} />
                  </TableCell>
                  <TableCell>
                    <YesNo value={t.usesAlternateSite} />
                  </TableCell>
                  <TableCell>
                    <YesNo value={t.studentCanRequest} />
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" aria-label="Edit exception type" onClick={() => setEditing({ type: t })}>
                        <Pencil />
                      </Button>
                      <Button size="icon" variant="ghost" aria-label="Delete exception type" onClick={() => handleDelete(t)}>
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
      <TypeDialog
        key={editing?.type?.id ?? (editing ? 'new' : 'closed')}
        open={editing !== null}
        type={editing?.type ?? null}
        onClose={() => setEditing(null)}
      />
    </Card>
  );
}

function TypeDialog({ open, type, onClose }: { open: boolean; type: ExceptionType | null; onClose: () => void }) {
  const { create, update } = useCollectionMutations('exceptionTypes');
  const [draft, setDraft] = useState<Omit<ExceptionType, 'id'>>(() =>
    type
      ? { name: type.name, countsAsExcused: type.countsAsExcused, usesAlternateSite: type.usesAlternateSite, studentCanRequest: type.studentCanRequest }
      : { name: '', countsAsExcused: false, usesAlternateSite: false, studentCanRequest: false },
  );
  const [submitted, setSubmitted] = useState(false);
  const errors = draft.name.trim() ? [] : ['Name is required.'];
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.length) return;
    const value = { ...draft, name: draft.name.trim() };
    if (type) await update.mutateAsync({ id: type.id, patch: value });
    else await create.mutateAsync(value);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={type ? 'Edit exception type' : 'New exception type'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="exception-type-form" disabled={create.isPending || update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="exception-type-form" className="grid gap-4" onSubmit={submit}>
        <Field label="Name" htmlFor="exception-type-name">
          <Input id="exception-type-name" value={draft.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={draft.countsAsExcused} onChange={(e) => set('countsAsExcused', e.target.checked)} />
          Counts as excused (removed from scheduled time)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={draft.usesAlternateSite} onChange={(e) => set('usesAlternateSite', e.target.checked)} />
          Alternate site allowed (tracking follows the exception’s site)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={draft.studentCanRequest} onChange={(e) => set('studentCanRequest', e.target.checked)} />
          Students can request it in the app
        </label>
        {submitted && errors.length ? <ErrorList errors={errors} /> : null}
      </form>
    </Dialog>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Requests and approvals
 * --------------------------------------------------------------------------------------------*/

const STATUS_LABEL: Record<ExceptionRequestStatus, string> = { requested: 'Requested', approved: 'Approved', rejected: 'Rejected' };

function RequestsCard() {
  const requests = useCollection('exceptionRequests');
  const types = useCollection('exceptionTypes');
  const students = useCollection('students');
  const orgUnits = useCollection('orgUnits');
  const { update, remove } = useCollectionMutations('exceptionRequests');
  const [editing, setEditing] = useState<{ request: ExceptionRequest | null } | null>(null);
  const [statusFilter, setStatusFilter] = useState<'' | ExceptionRequestStatus>('requested');

  const targetLabel = (target: PostingTarget) => {
    if (target.kind === 'student') {
      const id = target.studentId;
      const s = (students.data ?? []).find((x) => x.id === id);
      return s ? `${s.fullName} (${s.rollNumber})` : 'Unknown student';
    }
    const id = target.orgUnitId;
    const o = (orgUnits.data ?? []).find((x) => x.id === id);
    return o ? `${o.type}: ${o.name}` : 'Unknown org unit';
  };
  const typeName = (id: string) => (types.data ?? []).find((t) => t.id === id)?.name ?? 'Unknown type';
  const decide = (r: ExceptionRequest, status: ExceptionRequestStatus) =>
    update.mutate({ id: r.id, patch: { status, decidedAt: new Date().toISOString() } });

  const rows = (requests.data ?? [])
    .filter((r) => !statusFilter || r.status === statusFilter)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle>Requests and approvals</CardTitle>
          <CardDescription>Only approved exceptions affect attendance.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Select aria-label="Filter by status" className="w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
            <option value="">All statuses</option>
            <option value="requested">Requested</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </Select>
          <Button size="sm" onClick={() => setEditing({ request: null })}>
            <Plus /> New exception
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {requests.isPending ? (
          <LoadingRows />
        ) : rows.length === 0 ? (
          <EmptyState title={statusFilter ? `No ${STATUS_LABEL[statusFilter].toLowerCase()} exceptions` : 'No exceptions'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>For</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>When (IST)</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-56" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Badge variant="secondary">{r.target.kind === 'student' ? 'Student' : 'Batch'}</Badge>{' '}
                    <span className="font-medium">{targetLabel(r.target)}</span>
                  </TableCell>
                  <TableCell>{typeName(r.typeId)}</TableCell>
                  <TableCell className="text-xs">
                    <div>{formatTimestampIst(r.startsAt)}</div>
                    <div className="text-muted-foreground">to {formatTimestampIst(r.endsAt)}</div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.reason || '—'}</TableCell>
                  <TableCell>
                    <Badge variant={r.status === 'approved' ? 'default' : 'secondary'}>{STATUS_LABEL[r.status]}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {r.status !== 'approved' ? (
                        <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => decide(r, 'approved')}>
                          <Check /> Approve
                        </Button>
                      ) : null}
                      {r.status !== 'rejected' ? (
                        <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => decide(r, 'rejected')}>
                          <X /> Reject
                        </Button>
                      ) : null}
                      <Button size="icon" variant="ghost" aria-label="Edit exception" onClick={() => setEditing({ request: r })}>
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Delete exception"
                        onClick={() => window.confirm('Delete this exception?') && remove.mutate([r.id])}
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
      <RequestDialog
        key={editing?.request?.id ?? (editing ? 'new' : 'closed')}
        open={editing !== null}
        request={editing?.request ?? null}
        onClose={() => setEditing(null)}
      />
    </Card>
  );
}

interface RequestDraft {
  targetKind: PostingTarget['kind'];
  studentId: string;
  orgUnitId: string;
  typeId: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  status: ExceptionRequestStatus;
}

export function validateExceptionRequest(d: RequestDraft): string[] {
  const errors: string[] = [];
  if (d.targetKind === 'student' && !d.studentId) errors.push('Pick the student.');
  if (d.targetKind === 'orgUnit' && !d.orgUnitId) errors.push('Pick the batch or org unit.');
  if (!d.typeId) errors.push('Exception type is required.');
  if (!d.startsAt || !d.endsAt) errors.push('Start and end times are required.');
  else if (d.endsAt <= d.startsAt) errors.push('End must be after the start.');
  return errors;
}

function RequestDialog({ open, request, onClose }: { open: boolean; request: ExceptionRequest | null; onClose: () => void }) {
  const students = useCollection('students');
  const orgUnits = useCollection('orgUnits');
  const types = useCollection('exceptionTypes');
  const { create, update } = useCollectionMutations('exceptionRequests');
  const [draft, setDraft] = useState<RequestDraft>(() =>
    request
      ? {
          targetKind: request.target.kind,
          studentId: request.target.kind === 'student' ? request.target.studentId : '',
          orgUnitId: request.target.kind === 'orgUnit' ? request.target.orgUnitId : '',
          typeId: request.typeId,
          startsAt: utcIsoToIstLocal(request.startsAt),
          endsAt: utcIsoToIstLocal(request.endsAt),
          reason: request.reason,
          status: request.status,
        }
      : { targetKind: 'student', studentId: '', orgUnitId: '', typeId: '', startsAt: '', endsAt: '', reason: '', status: 'approved' },
  );
  const [submitted, setSubmitted] = useState(false);
  const errors = validateExceptionRequest(draft);
  const set = <K extends keyof RequestDraft>(key: K, value: RequestDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.length) return;
    const statusChanged = !request || request.status !== draft.status;
    const value: Omit<ExceptionRequest, 'id'> = {
      target: draft.targetKind === 'student' ? { kind: 'student', studentId: draft.studentId } : { kind: 'orgUnit', orgUnitId: draft.orgUnitId },
      typeId: draft.typeId,
      startsAt: istLocalToUtcIso(draft.startsAt),
      endsAt: istLocalToUtcIso(draft.endsAt),
      reason: draft.reason.trim(),
      status: draft.status,
      decidedAt: draft.status === 'requested' ? null : statusChanged ? new Date().toISOString() : (request?.decidedAt ?? null),
    };
    if (request) await update.mutateAsync({ id: request.id, patch: value });
    else await create.mutateAsync(value);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={request ? 'Edit exception' : 'New exception'}
      description="Times are India Standard Time."
      className="max-w-xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="exception-request-form" disabled={create.isPending || update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="exception-request-form" className="grid gap-4" onSubmit={submit}>
        <div className="grid grid-cols-[160px_1fr] gap-3">
          <Field label="For" htmlFor="exception-kind">
            <Select id="exception-kind" value={draft.targetKind} onChange={(e) => set('targetKind', e.target.value as RequestDraft['targetKind'])}>
              <option value="student">One student</option>
              <option value="orgUnit">A batch / org unit</option>
            </Select>
          </Field>
          {draft.targetKind === 'student' ? (
            <Field label="Student" htmlFor="exception-student">
              <Select id="exception-student" value={draft.studentId} onChange={(e) => set('studentId', e.target.value)}>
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
          ) : (
            <Field label="Batch or org unit" htmlFor="exception-org">
              <Select id="exception-org" value={draft.orgUnitId} onChange={(e) => set('orgUnitId', e.target.value)}>
                <option value="">Choose…</option>
                {(orgUnits.data ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.type}: {o.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type" htmlFor="exception-type">
            <Select id="exception-type" value={draft.typeId} onChange={(e) => set('typeId', e.target.value)}>
              <option value="">Choose…</option>
              {(types.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="exception-status">
            <Select id="exception-status" value={draft.status} onChange={(e) => set('status', e.target.value as ExceptionRequestStatus)}>
              <option value="requested">Requested</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts (IST)" htmlFor="exception-start">
            <Input id="exception-start" type="datetime-local" value={draft.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
          </Field>
          <Field label="Ends (IST)" htmlFor="exception-end">
            <Input id="exception-end" type="datetime-local" value={draft.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
          </Field>
        </div>
        <Field label="Reason" htmlFor="exception-reason">
          <Input id="exception-reason" value={draft.reason} onChange={(e) => set('reason', e.target.value)} />
        </Field>
        {submitted && errors.length ? <ErrorList errors={errors} /> : null}
      </form>
    </Dialog>
  );
}
