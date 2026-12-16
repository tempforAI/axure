import type { Diagram, DiagramRef, Id, Master, Page, Project, Widget } from './model';

/** Key of a container that holds an ordered list of widgets. */
export type ContainerKey =
  | { kind: 'root' }
  | { kind: 'group'; groupId: Id }
  | { kind: 'state'; panelId: Id; stateId: Id }
  | { kind: 'repeater'; repeaterId: Id };

export function containerKeyToParentId(key: ContainerKey): Id | null {
  switch (key.kind) {
    case 'root':
      return null;
    case 'group':
      return key.groupId;
    case 'state':
      return `${key.panelId}:${key.stateId}`;
    case 'repeater':
      return key.repeaterId;
  }
}

export function parentIdToContainerKey(diagram: Diagram, parentId: Id | null | undefined): ContainerKey {
  if (!parentId) return { kind: 'root' };
  const colon = parentId.indexOf(':');
  if (colon > 0) return { kind: 'state', panelId: parentId.slice(0, colon), stateId: parentId.slice(colon + 1) };
  const parent = diagram.widgets[parentId];
  if (parent?.type === 'repeater') return { kind: 'repeater', repeaterId: parentId };
  return { kind: 'group', groupId: parentId };
}

export function containerOf(diagram: Diagram, widgetId: Id): ContainerKey {
  return parentIdToContainerKey(diagram, diagram.widgets[widgetId]?.parentId);
}

/** Returns the (mutable) id list of a container. */
export function getContainerList(diagram: Diagram, key: ContainerKey): Id[] {
  switch (key.kind) {
    case 'root':
      return diagram.rootIds;
    case 'group': {
      const g = diagram.widgets[key.groupId];
      if (!g) return [];
      if (!g.childIds) g.childIds = [];
      return g.childIds;
    }
    case 'state': {
      const panel = diagram.widgets[key.panelId];
      const state = panel?.props.states?.find((s) => s.id === key.stateId);
      return state ? state.childIds : [];
    }
    case 'repeater': {
      const r = diagram.widgets[key.repeaterId];
      if (!r) return [];
      if (!r.props.itemChildIds) r.props.itemChildIds = [];
      return r.props.itemChildIds;
    }
  }
}

export function sameContainer(a: ContainerKey, b: ContainerKey): boolean {
  return containerKeyToParentId(a) === containerKeyToParentId(b);
}

/** Direct children of a widget across all of its containers (group children, all panel states, repeater item). */
export function directChildren(widget: Widget): Id[] {
  if (widget.type === 'group') return widget.childIds ?? [];
  if (widget.type === 'dynamicPanel') return (widget.props.states ?? []).flatMap((s) => s.childIds);
  if (widget.type === 'repeater') return widget.props.itemChildIds ?? [];
  return [];
}

/** All descendants (depth first), not including the widget itself. */
export function descendants(diagram: Diagram, id: Id): Id[] {
  const out: Id[] = [];
  const visit = (wid: Id) => {
    const w = diagram.widgets[wid];
    if (!w) return;
    for (const c of directChildren(w)) {
      out.push(c);
      visit(c);
    }
  };
  visit(id);
  return out;
}

/** Ancestors from nearest to farthest (widget ids only). */
export function ancestors(diagram: Diagram, id: Id): Id[] {
  const out: Id[] = [];
  let cur = diagram.widgets[id];
  const guard = new Set<Id>();
  while (cur && cur.parentId) {
    const key = parentIdToContainerKey(diagram, cur.parentId);
    const pid = key.kind === 'group' ? key.groupId : key.kind === 'state' ? key.panelId : key.kind === 'repeater' ? key.repeaterId : null;
    if (!pid || guard.has(pid)) break;
    guard.add(pid);
    out.push(pid);
    cur = diagram.widgets[pid];
  }
  return out;
}

/** True if widget coordinates are relative to the container (dynamic panel states and repeater items). */
export function isRelativeContainer(key: ContainerKey): boolean {
  return key.kind === 'state' || key.kind === 'repeater';
}

/** Offset that converts container-local coordinates into diagram coordinates. */
export function containerOffset(diagram: Diagram, key: ContainerKey): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let k: ContainerKey = key;
  const guard = new Set<string>();
  while (k.kind !== 'root') {
    const pid = containerKeyToParentId(k)!;
    if (guard.has(pid)) break;
    guard.add(pid);
    const ownerId = k.kind === 'group' ? k.groupId : k.kind === 'state' ? k.panelId : k.repeaterId;
    const owner = diagram.widgets[ownerId];
    if (!owner) break;
    if (k.kind !== 'group') {
      x += owner.x;
      y += owner.y;
    }
    k = parentIdToContainerKey(diagram, owner.parentId);
  }
  return { x, y };
}

/** Widget rectangle in diagram coordinates. */
export function absoluteRect(diagram: Diagram, id: Id): { x: number; y: number; width: number; height: number } {
  const w = diagram.widgets[id];
  if (!w) return { x: 0, y: 0, width: 0, height: 0 };
  const off = containerOffset(diagram, parentIdToContainerKey(diagram, w.parentId));
  return { x: w.x + off.x, y: w.y + off.y, width: w.width, height: w.height };
}

/** Ordered widgets of a container, depth-first, honouring the active panel state. Used for rendering and hit tests. */
export function walkVisible(diagram: Diagram, fn: (w: Widget, depth: number) => void, key: ContainerKey = { kind: 'root' }, depth = 0): void {
  for (const id of getContainerList(diagram, key)) {
    const w = diagram.widgets[id];
    if (!w) continue;
    fn(w, depth);
    if (w.type === 'group') walkVisible(diagram, fn, { kind: 'group', groupId: w.id }, depth + 1);
  }
}

export function getDiagram(project: Project, ref: DiagramRef): Page | Master | undefined {
  return ref.kind === 'page' ? project.pages[ref.id] : project.masters[ref.id];
}

/** Pages ordered as a tree: returns flat list with depth for each page. */
export function pageTree<T extends { id: Id; parentId: Id | null; order: number }>(items: Record<Id, T>): Array<{ item: T; depth: number }> {
  const byParent = new Map<Id | null, T[]>();
  for (const it of Object.values(items)) {
    const key = it.parentId && items[it.parentId] ? it.parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(it);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.order - b.order);
  const out: Array<{ item: T; depth: number }> = [];
  const visit = (parent: Id | null, depth: number) => {
    for (const it of byParent.get(parent) ?? []) {
      out.push({ item: it, depth });
      visit(it.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

export function childrenOf<T extends { id: Id; parentId: Id | null; order: number }>(items: Record<Id, T>, parentId: Id | null): T[] {
  return Object.values(items)
    .filter((i) => (i.parentId ?? null) === parentId)
    .sort((a, b) => a.order - b.order);
}

/** First page in tree order that is not a folder. */
export function firstPage(project: Project): Page | undefined {
  return pageTree(project.pages).find((e) => e.item.kind === 'page')?.item;
}

/** Find a widget by its name anywhere in a diagram (used by expressions and actions). */
export function findWidgetByName(diagram: Diagram, name: string): Widget | undefined {
  return Object.values(diagram.widgets).find((w) => w.name === name);
}
