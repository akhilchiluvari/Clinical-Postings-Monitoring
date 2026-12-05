import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent, type JSX } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Dialog } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Field } from '../components/ui/label';
import { EmptyState, LoadingRows, Notice, PageHeader } from '../components/ui/page';
import { useCollection, useCollectionMutations, type Id, type OrgUnit } from '../data';
import { buildOrgTree, subtreeIds, type OrgTreeNode } from '../lib/org-tree';

/** Suggestions only; the admin can type any unit type (D11). */
const SUGGESTED_TYPES = ['University', 'College', 'School', 'Department', 'Program', 'Batch'];

type EditorState =
  | { mode: 'add'; parentId: Id | null }
  | { mode: 'edit'; unit: OrgUnit }
  | null;

export function OrgPage(): JSX.Element {
  const units = useCollection('orgUnits');
  const students = useCollection('students');
  const { remove } = useCollectionMutations('orgUnits');
  const [editor, setEditor] = useState<EditorState>(null);
  const [collapsed, setCollapsed] = useState<Set<Id>>(new Set());

  const tree = useMemo(() => buildOrgTree(units.data ?? []), [units.data]);
  const typeOptions = useMemo(
    () => [...new Set([...SUGGESTED_TYPES, ...(units.data ?? []).map((u) => u.type)])],
    [units.data],
  );

  const studentCount = (unitId: Id) => {
    const ids = new Set(subtreeIds(units.data ?? [], unitId));
    return (students.data ?? []).filter((s) => ids.has(s.orgUnitId)).length;
  };

  const handleDelete = (unit: OrgUnit) => {
    const all = units.data ?? [];
    const ids = subtreeIds(all, unit.id);
    const affected = studentCount(unit.id);
    if (affected > 0) {
      window.alert(
        `"${unit.name}" (or a unit below it) has ${affected} student${affected === 1 ? '' : 's'}. Move them to another unit before deleting.`,
      );
      return;
    }
    const below = ids.length - 1;
    const message =
      below > 0
        ? `Delete "${unit.name}" and the ${below} unit${below === 1 ? '' : 's'} below it?`
        : `Delete "${unit.name}"?`;
    if (window.confirm(message)) remove.mutate(ids);
  };

  const toggle = (id: Id) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const renderNode = (node: OrgTreeNode, depth: number): JSX.Element => {
    const { unit, children } = node;
    const isCollapsed = collapsed.has(unit.id);
    const count = studentCount(unit.id);
    return (
      <li key={unit.id}>
        <div
          className="group flex items-center gap-2 rounded-md py-1.5 pr-2 hover:bg-muted/60"
          style={{ paddingLeft: `${depth * 1.5 + 0.25}rem` }}
        >
          <button
            type="button"
            className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:invisible"
            disabled={children.length === 0}
            onClick={() => toggle(unit.id)}
            aria-label={isCollapsed ? 'Expand' : 'Collapse'}
          >
            {isCollapsed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
          <span className="font-medium">{unit.name}</span>
          <Badge variant="secondary">{unit.type}</Badge>
          {count > 0 ? <span className="text-xs text-muted-foreground">{count} students</span> : null}
          <div className="ml-auto flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <Button size="sm" variant="ghost" onClick={() => setEditor({ mode: 'add', parentId: unit.id })}>
              <Plus /> Add inside
            </Button>
            <Button size="icon" variant="ghost" aria-label={`Rename ${unit.name}`} onClick={() => setEditor({ mode: 'edit', unit })}>
              <Pencil />
            </Button>
            <Button size="icon" variant="ghost" aria-label={`Delete ${unit.name}`} onClick={() => handleDelete(unit)}>
              <Trash2 className="text-destructive" />
            </Button>
          </div>
        </div>
        {!isCollapsed && children.length > 0 ? <ul>{children.map((child) => renderNode(child, depth + 1))}</ul> : null}
      </li>
    );
  };

  return (
    <div>
      <PageHeader
        title="Org structure"
        description="Units of any type and depth, e.g. university → college → department → program → batch. Students belong to a unit (usually a batch); policies and holidays can attach to any unit."
        actions={
          <Button onClick={() => setEditor({ mode: 'add', parentId: null })}>
            <Plus /> Add top-level unit
          </Button>
        }
      />
      <Card>
        <CardContent className="pt-4">
          {units.isPending ? (
            <LoadingRows />
          ) : tree.length === 0 ? (
            <EmptyState title="No units yet">Add the university or college as a top-level unit.</EmptyState>
          ) : (
            <ul className="text-sm">{tree.map((node) => renderNode(node, 0))}</ul>
          )}
        </CardContent>
      </Card>
      {remove.isError ? <Notice tone="error" className="mt-4">Delete failed: {String(remove.error)}</Notice> : null}

      <UnitDialog
        key={editor ? (editor.mode === 'edit' ? editor.unit.id : `add-${editor.parentId ?? 'root'}`) : 'closed'}
        state={editor}
        units={units.data ?? []}
        typeOptions={typeOptions}
        onClose={() => setEditor(null)}
      />
    </div>
  );
}

function UnitDialog({
  state,
  units,
  typeOptions,
  onClose,
}: {
  state: EditorState;
  units: OrgUnit[];
  typeOptions: string[];
  onClose: () => void;
}) {
  const { create, update } = useCollectionMutations('orgUnits');
  const parent = state?.mode === 'add' && state.parentId ? units.find((u) => u.id === state.parentId) : undefined;
  const [name, setName] = useState(state?.mode === 'edit' ? state.unit.name : '');
  const [type, setType] = useState(state?.mode === 'edit' ? state.unit.type : guessChildType(parent, units));
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!state) return;
    const trimmed = name.trim();
    if (!trimmed || !type.trim()) {
      setError('Name and type are required.');
      return;
    }
    const parentId = state.mode === 'edit' ? state.unit.parentId : state.parentId;
    const duplicate = units.some(
      (u) => u.parentId === parentId && u.name.toLowerCase() === trimmed.toLowerCase() && (state.mode === 'add' || u.id !== state.unit.id),
    );
    if (duplicate) {
      setError('A unit with this name already exists at this level.');
      return;
    }
    if (state.mode === 'edit') {
      await update.mutateAsync({ id: state.unit.id, patch: { name: trimmed, type: type.trim() } });
    } else {
      const siblings = units.filter((u) => u.parentId === state.parentId);
      await create.mutateAsync({
        parentId: state.parentId,
        name: trimmed,
        type: type.trim(),
        sortOrder: siblings.reduce((max, u) => Math.max(max, u.sortOrder + 1), 0),
      });
    }
    onClose();
  };

  const title = state?.mode === 'edit' ? 'Edit unit' : parent ? `Add unit inside "${parent.name}"` : 'Add top-level unit';

  return (
    <Dialog
      open={state !== null}
      onOpenChange={(open) => !open && onClose()}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="unit-form" disabled={create.isPending || update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="unit-form" className="grid gap-4" onSubmit={submit}>
        <Field label="Name" htmlFor="unit-name" error={error}>
          <Input id="unit-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Type" htmlFor="unit-type" hint="Any label you like. Pick a suggestion or type a new one.">
          <Input id="unit-type" list="unit-type-options" value={type} onChange={(e) => setType(e.target.value)} />
          <datalist id="unit-type-options">
            {typeOptions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </Field>
      </form>
    </Dialog>
  );
}

/** Pre-fill the type with whatever siblings of the new unit already use. */
function guessChildType(parent: OrgUnit | undefined, units: OrgUnit[]): string {
  const siblings = units.filter((u) => u.parentId === (parent?.id ?? null));
  return siblings[0]?.type ?? '';
}
