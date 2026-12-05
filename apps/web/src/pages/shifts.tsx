import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent, type JSX } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/card';
import { Dialog } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Field, Label } from '../components/ui/label';
import { EmptyState, LoadingRows, Notice, PageHeader } from '../components/ui/page';
import { useCollection, useCollectionMutations, type DayOfWeek, type ShiftTemplate } from '../data';
import { DAY_LABELS, formatTimeOfDay, timeToMinutes } from '../lib/time';
import { cn } from '../lib/utils';

const ALL_DAYS: DayOfWeek[] = [1, 2, 3, 4, 5, 6, 0];

/** Minutes from `start` to `end`, wrapping past midnight. */
function span(start: string, end: string) {
  const diff = timeToMinutes(end) - timeToMinutes(start);
  return diff <= 0 ? diff + 24 * 60 : diff;
}

/** Offset of `time` from the shift start, wrapping past midnight. */
function offsetFromStart(shiftStart: string, time: string) {
  return (timeToMinutes(time) - timeToMinutes(shiftStart) + 24 * 60) % (24 * 60);
}

function formatMinutes(total: number) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

interface BreakDraft {
  label: string;
  start: string;
  end: string;
}

interface Draft {
  name: string;
  start: string;
  end: string;
  daysOfWeek: DayOfWeek[];
  breaks: BreakDraft[];
  graceMinutes: string;
}

export function validateShift(draft: Draft): string[] {
  const errors: string[] = [];
  if (!draft.name.trim()) errors.push('Name is required.');
  if (!draft.start || !draft.end) errors.push('Start and end times are required.');
  else if (draft.start === draft.end) errors.push('Start and end can’t be the same time.');
  if (draft.daysOfWeek.length === 0) errors.push('Pick at least one day of the week.');
  const grace = Number(draft.graceMinutes);
  if (draft.graceMinutes.trim() === '' || !Number.isInteger(grace) || grace < 0 || grace > 180) {
    errors.push('Late-entry grace must be a whole number of minutes from 0 to 180.');
  }
  if (draft.start && draft.end && draft.start !== draft.end) {
    const length = span(draft.start, draft.end);
    draft.breaks.forEach((b, i) => {
      const label = b.label.trim() || `Break ${i + 1}`;
      if (!b.start || !b.end) {
        errors.push(`${label}: start and end are required.`);
        return;
      }
      const s = offsetFromStart(draft.start, b.start);
      const e = offsetFromStart(draft.start, b.end);
      if (e <= s) errors.push(`${label}: must end after it starts.`);
      else if (s <= 0 || e >= length) errors.push(`${label}: must fall inside the shift.`);
    });
    const sorted = draft.breaks
      .filter((b) => b.start && b.end)
      .map((b) => [offsetFromStart(draft.start, b.start), offsetFromStart(draft.start, b.end)] as const)
      .sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (prev && curr && curr[0] < prev[1]) {
        errors.push('Breaks overlap each other.');
        break;
      }
    }
  }
  return errors;
}

function emptyDraft(): Draft {
  return { name: '', start: '', end: '', daysOfWeek: [1, 2, 3, 4, 5], breaks: [], graceMinutes: '10' };
}

function toDraft(shift: ShiftTemplate): Draft {
  return {
    name: shift.name,
    start: shift.startTime,
    end: shift.endTime,
    daysOfWeek: shift.daysOfWeek.filter((d): d is DayOfWeek => d >= 0 && d <= 6),
    breaks: shift.breaks.map((b) => ({ label: b.label ?? '', start: b.start, end: b.end })),
    graceMinutes: String(shift.lateGraceMinutes),
  };
}

export function ShiftsPage(): JSX.Element {
  const shifts = useCollection('shiftTemplates');
  const postings = useCollection('postings');
  const { remove } = useCollectionMutations('shiftTemplates');
  const [editing, setEditing] = useState<{ shift: ShiftTemplate | null } | null>(null);

  const handleDelete = (shift: ShiftTemplate) => {
    const used = (postings.data ?? []).filter((p) => p.shiftTemplateId === shift.id).length;
    if (used > 0) {
      window.alert(`"${shift.name}" is used by ${used} posting${used === 1 ? '' : 's'}. Change those postings first.`);
      return;
    }
    if (window.confirm(`Delete shift template "${shift.name}"?`)) remove.mutate([shift.id]);
  };

  return (
    <div>
      <PageHeader
        title="Shifts"
        description="Shift templates used by postings. Times are India Standard Time; a shift may cross midnight."
        actions={
          <Button onClick={() => setEditing({ shift: null })}>
            <Plus /> New shift template
          </Button>
        }
      />
      {shifts.isPending ? (
        <LoadingRows />
      ) : (shifts.data ?? []).length === 0 ? (
        <EmptyState title="No shift templates">Create one to use it in postings.</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(shifts.data ?? []).map((shift) => {
            const length = span(shift.startTime, shift.endTime);
            const breakMinutes = shift.breaks.reduce((sum, b) => sum + span(b.start, b.end), 0);
            return (
              <Card key={shift.id} className="flex flex-col">
                <CardHeader>
                  <CardTitle>{shift.name}</CardTitle>
                  <CardDescription>
                    {formatTimeOfDay(shift.startTime)} – {formatTimeOfDay(shift.endTime)}
                    {timeToMinutes(shift.endTime) <= timeToMinutes(shift.startTime) ? ' (next day)' : ''} · {formatMinutes(length)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid flex-1 gap-3 text-sm">
                  <div className="flex flex-wrap gap-1">
                    {ALL_DAYS.map((d) => (
                      <Badge key={d} variant={shift.daysOfWeek.includes(d) ? 'default' : 'secondary'} className={cn(!shift.daysOfWeek.includes(d) && 'opacity-50')}>
                        {DAY_LABELS[d]}
                      </Badge>
                    ))}
                  </div>
                  <div className="text-muted-foreground">
                    {shift.breaks.length === 0
                      ? 'No breaks'
                      : shift.breaks.map((b) => `${b.label || 'Break'} ${formatTimeOfDay(b.start)}–${formatTimeOfDay(b.end)}`).join(', ')}
                  </div>
                  <div className="text-muted-foreground">
                    Time on site expected: {formatMinutes(length - breakMinutes)} · Late-entry grace {shift.lateGraceMinutes} min
                  </div>
                </CardContent>
                <CardFooter>
                  <Button size="sm" variant="outline" onClick={() => setEditing({ shift })}>
                    <Pencil /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" className="ml-auto" onClick={() => handleDelete(shift)}>
                    <Trash2 className="text-destructive" /> Delete
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
      <ShiftDialog
        key={editing?.shift?.id ?? (editing ? 'new' : 'closed')}
        open={editing !== null}
        shift={editing?.shift ?? null}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

function ShiftDialog({ open, shift, onClose }: { open: boolean; shift: ShiftTemplate | null; onClose: () => void }) {
  const { create, update } = useCollectionMutations('shiftTemplates');
  const [draft, setDraft] = useState<Draft>(() => (shift ? toDraft(shift) : emptyDraft()));
  const [submitted, setSubmitted] = useState(false);
  const errors = validateShift(draft);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setBreak = (index: number, patch: Partial<BreakDraft>) =>
    set(
      'breaks',
      draft.breaks.map((b, i) => (i === index ? { ...b, ...patch } : b)),
    );
  const toggleDay = (day: DayOfWeek) =>
    set('daysOfWeek', draft.daysOfWeek.includes(day) ? draft.daysOfWeek.filter((d) => d !== day) : [...draft.daysOfWeek, day].sort());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.length) return;
    const value: Omit<ShiftTemplate, 'id'> = {
      name: draft.name.trim(),
      startTime: draft.start,
      endTime: draft.end,
      daysOfWeek: draft.daysOfWeek,
      breaks: draft.breaks.map((b) => ({ start: b.start, end: b.end, ...(b.label.trim() ? { label: b.label.trim() } : {}) })),
      lateGraceMinutes: Number(draft.graceMinutes),
      timeZone: 'Asia/Kolkata',
    };
    if (shift) await update.mutateAsync({ id: shift.id, patch: value });
    else await create.mutateAsync(value);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={shift ? 'Edit shift template' : 'New shift template'}
      description="Changes apply to future days only."
      className="max-w-xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="shift-form" disabled={create.isPending || update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="shift-form" className="grid gap-4" onSubmit={submit}>
        <Field label="Name" htmlFor="shift-name">
          <Input id="shift-name" value={draft.name} onChange={(e) => set('name', e.target.value)} autoFocus />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Start (IST)" htmlFor="shift-start">
            <Input id="shift-start" type="time" value={draft.start} onChange={(e) => set('start', e.target.value)} />
          </Field>
          <Field label="End (IST)" htmlFor="shift-end">
            <Input id="shift-end" type="time" value={draft.end} onChange={(e) => set('end', e.target.value)} />
          </Field>
          <Field label="Late grace (min)" htmlFor="shift-grace">
            <Input id="shift-grace" type="number" min={0} max={180} value={draft.graceMinutes} onChange={(e) => set('graceMinutes', e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-2">
          <Label>Days of week</Label>
          <div className="flex flex-wrap gap-1.5">
            {ALL_DAYS.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={draft.daysOfWeek.includes(d)}
                onClick={() => toggleDay(d)}
                className={cn(
                  'h-8 w-12 rounded-md border text-sm transition-colors',
                  draft.daysOfWeek.includes(d) ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                )}
              >
                {DAY_LABELS[d]}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <Label>Breaks</Label>
            <Button size="sm" variant="outline" onClick={() => set('breaks', [...draft.breaks, { label: '', start: '', end: '' }])}>
              <Plus /> Add break
            </Button>
          </div>
          {draft.breaks.length === 0 ? <p className="text-sm text-muted-foreground">No breaks.</p> : null}
          {draft.breaks.map((b, i) => (
            <div key={i} className="grid grid-cols-[1fr_110px_110px_auto] items-center gap-2">
              <Input placeholder="Label (e.g. Lunch)" value={b.label} onChange={(e) => setBreak(i, { label: e.target.value })} />
              <Input type="time" aria-label="Break start" value={b.start} onChange={(e) => setBreak(i, { start: e.target.value })} />
              <Input type="time" aria-label="Break end" value={b.end} onChange={(e) => setBreak(i, { end: e.target.value })} />
              <Button size="icon" variant="ghost" aria-label="Remove break" onClick={() => set('breaks', draft.breaks.filter((_, j) => j !== i))}>
                <X />
              </Button>
            </div>
          ))}
        </div>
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
