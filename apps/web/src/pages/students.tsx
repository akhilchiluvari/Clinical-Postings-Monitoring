import { Link } from '@tanstack/react-router';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowUpDown, Pencil, Plus, Search, Settings2, Trash2, Upload, X } from 'lucide-react';
import { useMemo, useState, type FormEvent, type JSX } from 'react';
import { Badge } from '../components/ui/badge';
import { Button, buttonVariants } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Dialog } from '../components/ui/dialog';
import { Checkbox, Input, Select } from '../components/ui/input';
import { Field, Label } from '../components/ui/label';
import { EmptyState, LoadingRows, Notice, PageHeader } from '../components/ui/page';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import {
  useCollection,
  useCollectionMutations,
  type CustomFieldDef,
  type CustomFieldType,
  type OrgUnit,
  type Student,
} from '../data';
import { buildOrgTree, flattenOrgTree, orgPath } from '../lib/org-tree';
import { formatIsoDate } from '../lib/time';

type StudentRow = Student & { unitPath: string; unitName: string; unitParents: string };

export function StudentsPage(): JSX.Element {
  const students = useCollection('students');
  const orgUnits = useCollection('orgUnits');
  const customFields = useCollection('customFields');
  const { remove } = useCollectionMutations('students');
  const removeStudents = remove.mutate;
  const [search, setSearch] = useState('');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'rollNumber', desc: false }]);
  const [editing, setEditing] = useState<{ student: Student | null } | null>(null);
  const [fieldsOpen, setFieldsOpen] = useState(false);

  const fields = customFields.data ?? [];
  const units = orgUnits.data ?? [];

  const rows = useMemo<StudentRow[]>(
    () =>
      (students.data ?? []).map((s) => {
        const path = orgPath(units, s.orgUnitId);
        const parts = path ? path.split(' › ') : [];
        return {
          ...s,
          unitPath: path || 'Unknown unit',
          unitName: parts[parts.length - 1] ?? 'Unknown unit',
          unitParents: parts.slice(0, -1).join(' › '),
        };
      }),
    [students.data, units],
  );

  const columns = useMemo<ColumnDef<StudentRow>[]>(
    () => [
      {
        accessorKey: 'rollNumber',
        header: 'Roll no.',
        cell: (c) => <span className="whitespace-nowrap font-mono text-xs">{c.getValue<string>()}</span>,
      },
      { accessorKey: 'fullName', header: 'Name', cell: (c) => <span className="font-medium">{c.getValue<string>()}</span> },
      {
        accessorKey: 'unitPath',
        header: 'Batch / unit',
        cell: ({ row }) => (
          <div>
            <div>{row.original.unitName}</div>
            {row.original.unitParents ? <div className="text-xs text-muted-foreground">{row.original.unitParents}</div> : null}
          </div>
        ),
      },
      {
        accessorKey: 'dateOfBirth',
        header: 'Date of birth',
        cell: (c) => {
          const value = c.getValue<string | null>();
          return value ? formatIsoDate(value) : <span className="text-muted-foreground">—</span>;
        },
      },
      ...fields.map<ColumnDef<StudentRow>>((field) => ({
        id: `custom.${field.key}`,
        header: field.label,
        accessorFn: (row) => row.custom[field.key] ?? '',
        cell: (c) => c.getValue<string>() || <span className="text-muted-foreground">—</span>,
      })),
      {
        accessorKey: 'status',
        header: 'Status',
        cell: (c) =>
          c.getValue<Student['status']>() === 'active' ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Inactive</Badge>,
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            <Button size="icon" variant="ghost" aria-label={`Edit ${row.original.fullName}`} onClick={() => setEditing({ student: row.original })}>
              <Pencil />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Delete ${row.original.fullName}`}
              onClick={() => window.confirm(`Delete ${row.original.fullName} (${row.original.rollNumber})?`) && removeStudents([row.original.id])}
            >
              <Trash2 className="text-destructive" />
            </Button>
          </div>
        ),
      },
    ],
    [fields, removeStudents],
  );

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, globalFilter: search },
    onSortingChange: setSorting,
    onGlobalFilterChange: setSearch,
    globalFilterFn: (row, _columnId, filter: string) => {
      const needle = filter.trim().toLowerCase();
      if (!needle) return true;
      const s = row.original;
      return [s.rollNumber, s.fullName, s.unitPath, s.email, s.phone, ...Object.values(s.custom)].some((v) => v.toLowerCase().includes(needle));
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 25 } },
  });

  return (
    <div>
      <PageHeader
        title="Students"
        description="Add students one by one or import a spreadsheet. Students sign in with their roll number."
        actions={
          <>
            <Button variant="outline" onClick={() => setFieldsOpen(true)}>
              <Settings2 /> Custom fields
            </Button>
            <Link to="/students/import" className={buttonVariants({ variant: 'outline' })}>
              <Upload /> Import
            </Link>
            <Button onClick={() => setEditing({ student: null })}>
              <Plus /> Add student
            </Button>
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b p-3">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input placeholder="Search roll no., name, batch…" className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <span className="text-sm text-muted-foreground">
            {table.getFilteredRowModel().rows.length} of {rows.length} students
          </span>
        </div>
        {students.isPending ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="No students yet" className="m-4">
            Add a student or import a spreadsheet.
          </EmptyState>
        ) : (
          <>
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((group) => (
                  <TableRow key={group.id} className="hover:bg-transparent">
                    {group.headers.map((header) => (
                      <TableHead key={header.id}>
                        {header.isPlaceholder ? null : header.column.getCanSort() ? (
                          <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-foreground" onClick={header.column.getToggleSortingHandler()}>
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            <ArrowUpDown className="size-3" />
                          </button>
                        ) : (
                          flexRender(header.column.columnDef.header, header.getContext())
                        )}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                    ))}
                  </TableRow>
                ))}
                {table.getRowModel().rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={columns.length} className="py-6 text-center text-muted-foreground">
                      No students match “{search}”.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
            <div className="flex items-center justify-end gap-2 border-t p-3 text-sm text-muted-foreground">
              Page {table.getState().pagination.pageIndex + 1} of {Math.max(1, table.getPageCount())}
              <Button size="sm" variant="outline" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
                Previous
              </Button>
              <Button size="sm" variant="outline" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
                Next
              </Button>
            </div>
          </>
        )}
      </Card>

      <StudentDialog
        key={editing?.student?.id ?? (editing ? 'new' : 'closed')}
        open={editing !== null}
        student={editing?.student ?? null}
        students={students.data ?? []}
        units={units}
        fields={fields}
        onClose={() => setEditing(null)}
      />
      <CustomFieldsDialog open={fieldsOpen} fields={fields} onClose={() => setFieldsOpen(false)} />
    </div>
  );
}

type StudentDraft = Omit<Student, 'id' | 'dateOfBirth'> & { dateOfBirth: string };

function StudentDialog({
  open,
  student,
  students,
  units,
  fields,
  onClose,
}: {
  open: boolean;
  student: Student | null;
  students: Student[];
  units: OrgUnit[];
  fields: CustomFieldDef[];
  onClose: () => void;
}) {
  const { create, update } = useCollectionMutations('students');
  const flatUnits = useMemo(() => flattenOrgTree(buildOrgTree(units)), [units]);
  const [draft, setDraft] = useState<StudentDraft>(() =>
    student
      ? { ...structuredClone(student), dateOfBirth: student.dateOfBirth ?? '' }
      : { rollNumber: '', fullName: '', orgUnitId: '', dateOfBirth: '', phone: '', email: '', status: 'active', custom: {} },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = () => {
    const next: Record<string, string> = {};
    const roll = draft.rollNumber.trim();
    if (!roll) next.rollNumber = 'Roll number is required.';
    else if (students.some((s) => s.id !== student?.id && s.rollNumber.toLowerCase() === roll.toLowerCase())) {
      next.rollNumber = 'Another student already has this roll number.';
    }
    if (!draft.fullName.trim()) next.fullName = 'Name is required.';
    if (!draft.orgUnitId) next.orgUnitId = 'Choose a batch or unit.';
    if (draft.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email)) next.email = 'Not a valid email address.';
    for (const field of fields) {
      const value = (draft.custom[field.key] ?? '').trim();
      if (field.required && !value) next[`custom.${field.key}`] = `${field.label} is required.`;
      if (value && field.type === 'number' && !Number.isFinite(Number(value))) next[`custom.${field.key}`] = 'Must be a number.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    const value: Omit<Student, 'id'> = {
      ...draft,
      rollNumber: draft.rollNumber.trim(),
      fullName: draft.fullName.trim(),
      email: draft.email.trim(),
      phone: draft.phone.trim(),
      dateOfBirth: draft.dateOfBirth || null,
    };
    if (student) await update.mutateAsync({ id: student.id, patch: value });
    else await create.mutateAsync(value);
    onClose();
  };

  const set = <K extends keyof StudentDraft>(key: K, value: StudentDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={student ? 'Edit student' : 'Add student'}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="student-form" disabled={create.isPending || update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="student-form" className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
        <Field label="Roll number" htmlFor="s-roll" error={errors.rollNumber} hint="Used to sign in to the app.">
          <Input id="s-roll" value={draft.rollNumber} onChange={(e) => set('rollNumber', e.target.value)} autoFocus />
        </Field>
        <Field label="Full name" htmlFor="s-name" error={errors.fullName}>
          <Input id="s-name" value={draft.fullName} onChange={(e) => set('fullName', e.target.value)} />
        </Field>
        <Field label="Batch / unit" htmlFor="s-unit" error={errors.orgUnitId} className="sm:col-span-2">
          <Select id="s-unit" value={draft.orgUnitId} onChange={(e) => set('orgUnitId', e.target.value)}>
            <option value="">Choose…</option>
            {flatUnits.map(({ unit, depth }) => (
              <option key={unit.id} value={unit.id}>
                {'  '.repeat(depth)}
                {unit.name} ({unit.type})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date of birth" htmlFor="s-dob" hint="Under-18 students need guardian consent.">
          <Input id="s-dob" type="date" value={draft.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} />
        </Field>
        <Field label="Status" htmlFor="s-status">
          <Select id="s-status" value={draft.status} onChange={(e) => set('status', e.target.value as Student['status'])}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </Field>
        <Field label="Phone" htmlFor="s-phone">
          <Input id="s-phone" type="tel" value={draft.phone} onChange={(e) => set('phone', e.target.value)} />
        </Field>
        <Field label="Email" htmlFor="s-email" error={errors.email}>
          <Input id="s-email" type="email" value={draft.email} onChange={(e) => set('email', e.target.value)} />
        </Field>

        {fields.length > 0 ? (
          <div className="grid gap-4 border-t pt-4 sm:col-span-2 sm:grid-cols-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground sm:col-span-2">Custom fields</p>
            {fields.map((field) => {
              const id = `cf-${field.key}`;
              const value = draft.custom[field.key] ?? '';
              const onChange = (v: string) => set('custom', { ...draft.custom, [field.key]: v });
              return (
                <Field key={field.id} label={`${field.label}${field.required ? ' *' : ''}`} htmlFor={id} error={errors[`custom.${field.key}`]}>
                  {field.type === 'select' ? (
                    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
                      <option value="">—</option>
                      {field.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Input id={id} type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} value={value} onChange={(e) => onChange(e.target.value)} />
                  )}
                </Field>
              );
            })}
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}

function CustomFieldsDialog({ open, fields, onClose }: { open: boolean; fields: CustomFieldDef[]; onClose: () => void }) {
  const { create, remove } = useCollectionMutations('customFields');
  const [label, setLabel] = useState('');
  const [type, setType] = useState<CustomFieldType>('text');
  const [options, setOptions] = useState('');
  const [required, setRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = label.trim();
    const key = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (!trimmed || !key) return setError('Label is required.');
    if (fields.some((f) => f.key === key)) return setError('A field with this name already exists.');
    const optionList = options.split(',').map((o) => o.trim()).filter(Boolean);
    if (type === 'select' && optionList.length < 2) return setError('List at least two options, separated by commas.');
    await create.mutateAsync({ key, label: trimmed, type, options: type === 'select' ? optionList : [], required });
    setLabel('');
    setOptions('');
    setRequired(false);
    setError(null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Custom student fields"
      description="Extra columns for every student. They also appear in the import template."
      className="max-w-xl"
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="grid gap-4">
        {fields.length === 0 ? (
          <p className="text-sm text-muted-foreground">No custom fields yet.</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {fields.map((field) => (
              <li key={field.id} className="flex items-center gap-2 px-3 py-2">
                <span className="font-medium">{field.label}</span>
                <Badge variant="secondary">{field.type}</Badge>
                {field.required ? <Badge variant="default">required</Badge> : null}
                <span className="font-mono text-xs text-muted-foreground">{field.key}</span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="ml-auto"
                  aria-label={`Remove ${field.label}`}
                  onClick={() => window.confirm(`Remove "${field.label}"? Values already entered stay stored but are hidden.`) && remove.mutate([field.id])}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form className="grid gap-3 rounded-md border p-3" onSubmit={add}>
          <Label>Add a field</Label>
          <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
            <Input placeholder="Label" aria-label="Field label" value={label} onChange={(e) => setLabel(e.target.value)} />
            <Select aria-label="Field type" value={type} onChange={(e) => setType(e.target.value as CustomFieldType)}>
              <option value="text">Text</option>
              <option value="number">Number</option>
              <option value="date">Date</option>
              <option value="select">Choice list</option>
            </Select>
          </div>
          {type === 'select' ? <Input placeholder="Options, separated by commas" aria-label="Options" value={options} onChange={(e) => setOptions(e.target.value)} /> : null}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={required} onChange={(e) => setRequired(e.target.checked)} /> Required
          </label>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <div>
            <Button type="submit" size="sm" disabled={create.isPending}>
              <Plus /> Add field
            </Button>
          </div>
        </form>
      </div>
    </Dialog>
  );
}
