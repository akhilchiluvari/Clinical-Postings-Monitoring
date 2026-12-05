import type { Id, OrgUnit } from '../data/types';

export interface OrgTreeNode {
  unit: OrgUnit;
  children: OrgTreeNode[];
}

/** Builds the forest of units, siblings ordered by sortOrder then name. */
export function buildOrgTree(units: readonly OrgUnit[]): OrgTreeNode[] {
  const byParent = new Map<Id | null, OrgUnit[]>();
  for (const unit of units) {
    const key = unit.parentId && units.some((u) => u.id === unit.parentId) ? unit.parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(unit);
    byParent.set(key, list);
  }
  const build = (parentId: Id | null): OrgTreeNode[] =>
    (byParent.get(parentId) ?? [])
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((unit) => ({ unit, children: build(unit.id) }));
  return build(null);
}

/** The unit and every unit below it. */
export function subtreeIds(units: readonly OrgUnit[], rootId: Id): Id[] {
  const result: Id[] = [rootId];
  for (let i = 0; i < result.length; i++) {
    const current = result[i];
    for (const unit of units) if (unit.parentId === current) result.push(unit.id);
  }
  return result;
}

/** "College A › Program A1 › Batch 1" (root omitted when there is a single root). */
export function orgPath(units: readonly OrgUnit[], id: Id): string {
  const byId = new Map(units.map((u) => [u.id, u]));
  const parts: string[] = [];
  let current = byId.get(id);
  const seen = new Set<Id>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  const roots = units.filter((u) => u.parentId === null).length;
  if (roots === 1 && parts.length > 1) parts.shift();
  return parts.join(' › ');
}

/** Flattened tree for <select> options, with depth for indentation. */
export function flattenOrgTree(nodes: readonly OrgTreeNode[], depth = 0): { unit: OrgUnit; depth: number }[] {
  return nodes.flatMap((node) => [{ unit: node.unit, depth }, ...flattenOrgTree(node.children, depth + 1)]);
}
