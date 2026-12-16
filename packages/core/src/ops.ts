/**
 * Document operations. Every function mutates the objects it is given, so call them on an
 * immer draft (see history.ts) to get undo/redo and collaboration patches for free.
 */
import { createMaster, createPage, createWidget, newId } from './defaults';
import type { Action, Diagram, Id, Interaction, Master, Page, PanelState, Project, Widget, WidgetType } from './model';
import {
  absoluteRect,
  containerKeyToParentId,
  containerOffset,
  containerOf,
  descendants,
  directChildren,
  getContainerList,
  isRelativeContainer,
  parentIdToContainerKey,
  sameContainer,
  type ContainerKey,
} from './tree';
import { boundsOf, type Rect } from './geometry';

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

export function uniqueName(diagram: Diagram, base: string): string {
  const names = new Set(Object.values(diagram.widgets).map((w) => w.name));
  if (!names.has(base)) return base;
  let i = 2;
  while (names.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

/** Add widgets (already created) into a container at an optional index. */
export function addWidgets(diagram: Diagram, widgets: Widget[], key: ContainerKey = { kind: 'root' }, index?: number): Id[] {
  const list = getContainerList(diagram, key);
  const parentId = containerKeyToParentId(key);
  const ids: Id[] = [];
  for (const w of widgets) {
    w.parentId = parentId;
    diagram.widgets[w.id] = w;
    ids.push(w.id);
  }
  if (index === undefined || index < 0 || index > list.length) list.push(...ids);
  else list.splice(index, 0, ...ids);
  if (key.kind === 'group') updateGroupBounds(diagram, key.groupId);
  return ids;
}

export function insertNewWidget(diagram: Diagram, type: WidgetType, x: number, y: number, key: ContainerKey = { kind: 'root' }, init: Partial<Widget> = {}): Widget {
  const w = createWidget(type, { x: Math.round(x), y: Math.round(y), ...init });
  addWidgets(diagram, [w], key);
  return w;
}

function removeFromContainer(diagram: Diagram, id: Id): void {
  const w = diagram.widgets[id];
  if (!w) return;
  const key = parentIdToContainerKey(diagram, w.parentId);
  const list = getContainerList(diagram, key);
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
}

/** Delete widgets and all of their descendants. Empty groups left behind are removed too. */
export function deleteWidgets(diagram: Diagram, ids: Id[]): void {
  const parents = new Set<Id>();
  for (const id of ids) {
    const w = diagram.widgets[id];
    if (!w) continue;
    const key = parentIdToContainerKey(diagram, w.parentId);
    if (key.kind === 'group') parents.add(key.groupId);
    for (const d of descendants(diagram, id)) delete diagram.widgets[d];
    removeFromContainer(diagram, id);
    delete diagram.widgets[id];
  }
  for (const gid of parents) {
    const g = diagram.widgets[gid];
    if (!g) continue;
    if (!g.childIds || g.childIds.length === 0) deleteWidgets(diagram, [gid]);
    else updateGroupBounds(diagram, gid);
  }
}

/** Move widgets by a delta. Moving a group moves its children (group children use diagram coordinates). */
export function moveWidgetsBy(diagram: Diagram, ids: Id[], dx: number, dy: number): void {
  if (!dx && !dy) return;
  const moved = new Set<Id>();
  const move = (id: Id) => {
    if (moved.has(id)) return;
    const w = diagram.widgets[id];
    if (!w) return;
    moved.add(id);
    w.x += dx;
    w.y += dy;
    if (w.type === 'group') for (const c of w.childIds ?? []) move(c);
  };
  // Skip ids whose ancestor group is also moving.
  const set = new Set(ids);
  for (const id of ids) {
    const parent = diagram.widgets[id]?.parentId;
    if (parent && set.has(parent)) continue;
    move(id);
  }
  const groups = new Set<Id>();
  for (const id of moved) {
    const key = containerOf(diagram, id);
    if (key.kind === 'group' && !moved.has(key.groupId)) groups.add(key.groupId);
  }
  for (const g of groups) updateGroupBounds(diagram, g);
}

export function setWidgetRect(diagram: Diagram, id: Id, rect: Partial<Rect>): void {
  const w = diagram.widgets[id];
  if (!w) return;
  if (w.type === 'group') {
    resizeGroup(diagram, id, { x: rect.x ?? w.x, y: rect.y ?? w.y, width: rect.width ?? w.width, height: rect.height ?? w.height });
  } else {
    if (rect.x !== undefined) w.x = Math.round(rect.x);
    if (rect.y !== undefined) w.y = Math.round(rect.y);
    if (rect.width !== undefined) w.width = Math.max(1, Math.round(rect.width));
    if (rect.height !== undefined) w.height = Math.max(1, Math.round(rect.height));
  }
  const key = containerOf(diagram, id);
  if (key.kind === 'group') updateGroupBounds(diagram, key.groupId);
}

/** Scale a group's children into a new rectangle. */
function resizeGroup(diagram: Diagram, groupId: Id, to: Rect): void {
  const g = diagram.widgets[groupId];
  if (!g) return;
  const from: Rect = { x: g.x, y: g.y, width: Math.max(1, g.width), height: Math.max(1, g.height) };
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  const all = descendants(diagram, groupId);
  for (const id of all) {
    const w = diagram.widgets[id];
    if (!w) continue;
    const key = containerOf(diagram, id);
    if (isRelativeContainer(key)) continue; // children inside panels move with their panel
    w.x = Math.round(to.x + (w.x - from.x) * sx);
    w.y = Math.round(to.y + (w.y - from.y) * sy);
    if (w.type !== 'group') {
      w.width = Math.max(1, Math.round(w.width * sx));
      w.height = Math.max(1, Math.round(w.height * sy));
    }
  }
  // Recompute inner groups bottom-up, then this one.
  for (const id of [...all].reverse()) if (diagram.widgets[id]?.type === 'group') updateGroupBounds(diagram, id, false);
  updateGroupBounds(diagram, groupId, false);
}

/** Recompute a group's bounds from its children (and propagate to parent groups). */
export function updateGroupBounds(diagram: Diagram, groupId: Id, propagate = true): void {
  const g = diagram.widgets[groupId];
  if (!g || g.type !== 'group') return;
  const rects = (g.childIds ?? []).map((id) => diagram.widgets[id]).filter((w): w is Widget => !!w);
  if (rects.length) {
    const b = boundsOf(rects);
    g.x = b.x;
    g.y = b.y;
    g.width = b.width;
    g.height = b.height;
  }
  if (propagate) {
    const key = containerOf(diagram, groupId);
    if (key.kind === 'group') updateGroupBounds(diagram, key.groupId);
  }
}

/** Patch widget fields shallowly (style/props are merged one level deep). */
export function updateWidget(diagram: Diagram, id: Id, patch: Partial<Widget>): void {
  const w = diagram.widgets[id];
  if (!w) return;
  const { style, props, x, y, width, height, ...rest } = patch;
  Object.assign(w, rest);
  if (style) w.style = { ...w.style, ...style };
  if (props) w.props = { ...w.props, ...props };
  if (x !== undefined || y !== undefined || width !== undefined || height !== undefined) setWidgetRect(diagram, id, { x, y, width, height });
}

export type ZOrderMove = 'front' | 'back' | 'forward' | 'backward';

export function reorderWidgets(diagram: Diagram, ids: Id[], move: ZOrderMove): void {
  // Group ids by container to reorder within each list.
  const byContainer = new Map<string, Id[]>();
  for (const id of ids) {
    const w = diagram.widgets[id];
    if (!w) continue;
    const k = w.parentId ?? '';
    byContainer.set(k, [...(byContainer.get(k) ?? []), id]);
  }
  for (const [parentId, group] of byContainer) {
    const list = getContainerList(diagram, parentIdToContainerKey(diagram, parentId || null));
    const sel = new Set(group);
    if (move === 'front' || move === 'back') {
      const keep = list.filter((i) => !sel.has(i));
      const moving = list.filter((i) => sel.has(i));
      list.splice(0, list.length, ...(move === 'front' ? [...keep, ...moving] : [...moving, ...keep]));
    } else if (move === 'forward') {
      for (let i = list.length - 2; i >= 0; i--) {
        if (sel.has(list[i]!) && !sel.has(list[i + 1]!)) [list[i], list[i + 1]] = [list[i + 1]!, list[i]!];
      }
    } else {
      for (let i = 1; i < list.length; i++) {
        if (sel.has(list[i]!) && !sel.has(list[i - 1]!)) [list[i], list[i - 1]] = [list[i - 1]!, list[i]!];
      }
    }
  }
}

/** Move a widget into another container at an index, converting coordinates. */
export function moveToContainer(diagram: Diagram, id: Id, key: ContainerKey, index?: number): void {
  const w = diagram.widgets[id];
  if (!w) return;
  if (key.kind !== 'root') {
    const target = containerKeyToParentId(key)!;
    if (target === id || target.startsWith(`${id}:`) || descendants(diagram, id).some((d) => target === d || target.startsWith(`${d}:`))) return;
  }
  const abs = absoluteRect(diagram, id);
  const oldKey = containerOf(diagram, id);
  removeFromContainer(diagram, id);
  const off = containerOffset(diagram, key);
  const dx = abs.x - off.x - w.x;
  const dy = abs.y - off.y - w.y;
  w.parentId = containerKeyToParentId(key);
  const list = getContainerList(diagram, key);
  if (index === undefined || index > list.length) list.push(id);
  else list.splice(index, 0, id);
  // Group children stay in diagram coordinates relative to the new container origin.
  w.x += dx;
  w.y += dy;
  if (w.type === 'group') for (const c of descendants(diagram, id)) {
    const cw = diagram.widgets[c];
    if (cw && !isRelativeContainer(containerOf(diagram, c))) {
      cw.x += dx;
      cw.y += dy;
    }
  }
  if (oldKey.kind === 'group') {
    const g = diagram.widgets[oldKey.groupId];
    if (g && (g.childIds ?? []).length === 0) deleteWidgets(diagram, [g.id]);
    else updateGroupBounds(diagram, oldKey.groupId);
  }
  if (key.kind === 'group') updateGroupBounds(diagram, key.groupId);
}

export function groupWidgets(diagram: Diagram, ids: Id[]): Id | null {
  const valid = ids.filter((id) => diagram.widgets[id]);
  if (valid.length < 1) return null;
  const key = containerOf(diagram, valid[0]!);
  if (!valid.every((id) => sameContainer(containerOf(diagram, id), key))) return null;
  const list = getContainerList(diagram, key);
  const ordered = list.filter((id) => valid.includes(id));
  const index = Math.max(...ordered.map((id) => list.indexOf(id))) - ordered.length + 1;
  const group = createWidget('group', { name: uniqueName(diagram, 'Group'), childIds: [], style: undefined as never });
  group.style = createWidget('box').style;
  group.style.fill = { type: 'none' };
  group.style.border = { width: 0, color: '#000000', style: 'none' };
  for (const id of ordered) list.splice(list.indexOf(id), 1);
  list.splice(Math.max(0, index), 0, group.id);
  group.parentId = containerKeyToParentId(key);
  diagram.widgets[group.id] = group;
  for (const id of ordered) {
    diagram.widgets[id]!.parentId = group.id;
    group.childIds!.push(id);
  }
  updateGroupBounds(diagram, group.id);
  return group.id;
}

export function ungroup(diagram: Diagram, groupId: Id): Id[] {
  const g = diagram.widgets[groupId];
  if (!g || g.type !== 'group') return [];
  const key = containerOf(diagram, groupId);
  const list = getContainerList(diagram, key);
  const index = list.indexOf(groupId);
  const children = [...(g.childIds ?? [])];
  list.splice(index, 1, ...children);
  for (const c of children) diagram.widgets[c]!.parentId = containerKeyToParentId(key);
  delete diagram.widgets[groupId];
  if (key.kind === 'group') updateGroupBounds(diagram, key.groupId);
  return children;
}

// ---------------------------------------------------------------------------
// Alignment & distribution
// ---------------------------------------------------------------------------

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export function alignWidgets(diagram: Diagram, ids: Id[], mode: AlignMode, to?: Rect): void {
  const ws = ids.map((id) => diagram.widgets[id]).filter((w): w is Widget => !!w && !w.locked);
  if (!ws.length) return;
  const b = to ?? boundsOf(ws.map((w) => absoluteRect(diagram, w.id)));
  for (const w of ws) {
    const r = absoluteRect(diagram, w.id);
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = b.x - r.x;
    if (mode === 'center') dx = b.x + b.width / 2 - (r.x + r.width / 2);
    if (mode === 'right') dx = b.x + b.width - (r.x + r.width);
    if (mode === 'top') dy = b.y - r.y;
    if (mode === 'middle') dy = b.y + b.height / 2 - (r.y + r.height / 2);
    if (mode === 'bottom') dy = b.y + b.height - (r.y + r.height);
    moveWidgetsBy(diagram, [w.id], Math.round(dx), Math.round(dy));
  }
}

export function distributeWidgets(diagram: Diagram, ids: Id[], axis: 'horizontal' | 'vertical'): void {
  const ws = ids.map((id) => diagram.widgets[id]).filter((w): w is Widget => !!w && !w.locked);
  if (ws.length < 3) return;
  const rects = ws.map((w) => ({ w, r: absoluteRect(diagram, w.id) }));
  if (axis === 'horizontal') {
    rects.sort((a, b) => a.r.x - b.r.x);
    const first = rects[0]!.r;
    const last = rects[rects.length - 1]!.r;
    const total = rects.reduce((s, e) => s + e.r.width, 0);
    const gap = (last.x + last.width - first.x - total) / (rects.length - 1);
    let x = first.x;
    for (const e of rects) {
      moveWidgetsBy(diagram, [e.w.id], Math.round(x - e.r.x), 0);
      x += e.r.width + gap;
    }
  } else {
    rects.sort((a, b) => a.r.y - b.r.y);
    const first = rects[0]!.r;
    const last = rects[rects.length - 1]!.r;
    const total = rects.reduce((s, e) => s + e.r.height, 0);
    const gap = (last.y + last.height - first.y - total) / (rects.length - 1);
    let y = first.y;
    for (const e of rects) {
      moveWidgetsBy(diagram, [e.w.id], 0, Math.round(y - e.r.y));
      y += e.r.height + gap;
    }
  }
}

// ---------------------------------------------------------------------------
// Copy / paste / duplicate
// ---------------------------------------------------------------------------

export interface ClipboardData {
  format: 'prototyle/widgets';
  version: 1;
  widgets: Record<Id, Widget>;
  rootIds: Id[];
  /** Diagram-coordinate origin of the copied root widgets. */
  origin: { x: number; y: number };
}

export function copyWidgets(diagram: Diagram, ids: Id[]): ClipboardData {
  const set = new Set(ids);
  // Drop ids whose ancestor is also copied.
  const roots = ids.filter((id) => {
    let p = diagram.widgets[id]?.parentId;
    while (p) {
      const pid = p.includes(':') ? p.split(':')[0]! : p;
      if (set.has(pid)) return false;
      p = diagram.widgets[pid]?.parentId;
    }
    return !!diagram.widgets[id];
  });
  const widgets: Record<Id, Widget> = {};
  for (const id of roots) {
    const abs = absoluteRect(diagram, id);
    const w = clone(diagram.widgets[id]!);
    const dx = abs.x - w.x;
    const dy = abs.y - w.y;
    w.x = abs.x;
    w.y = abs.y;
    w.parentId = null;
    widgets[id] = w;
    for (const d of descendants(diagram, id)) {
      const dw = clone(diagram.widgets[d]!);
      if (!isRelativeContainer(containerOf(diagram, d))) {
        dw.x += dx;
        dw.y += dy;
      }
      widgets[d] = dw;
    }
  }
  const rootRects = roots.map((id) => widgets[id]!);
  const b = rootRects.length ? boundsOf(rootRects) : { x: 0, y: 0, width: 0, height: 0 };
  return { format: 'prototyle/widgets', version: 1, widgets, rootIds: roots, origin: { x: b.x, y: b.y } };
}

/** Re-id a set of widgets, rewriting internal references (children, states, interaction targets). */
export function reidWidgets(data: { widgets: Record<Id, Widget>; rootIds: Id[] }): { widgets: Record<Id, Widget>; rootIds: Id[]; idMap: Map<Id, Id> } {
  const idMap = new Map<Id, Id>();
  for (const id of Object.keys(data.widgets)) idMap.set(id, newId());
  const stateMap = new Map<Id, Id>();
  for (const w of Object.values(data.widgets)) for (const s of w.props.states ?? []) stateMap.set(s.id, newId());
  const mapId = (id: Id) => idMap.get(id) ?? id;
  const mapParent = (p: Id | null | undefined): Id | null => {
    if (!p) return null;
    if (p.includes(':')) {
      const [a, b] = p.split(':');
      return `${mapId(a!)}:${stateMap.get(b!) ?? b}`;
    }
    return mapId(p);
  };
  const widgets: Record<Id, Widget> = {};
  for (const [oldId, w0] of Object.entries(data.widgets)) {
    const w = clone(w0);
    w.id = mapId(oldId);
    w.parentId = mapParent(w.parentId);
    if (w.childIds) w.childIds = w.childIds.map(mapId);
    if (w.props.itemChildIds) w.props.itemChildIds = w.props.itemChildIds.map(mapId);
    if (w.props.states) {
      w.props.states = w.props.states.map((s) => ({ ...s, id: stateMap.get(s.id) ?? s.id, childIds: s.childIds.map(mapId) }));
      if (w.props.activeStateId) w.props.activeStateId = stateMap.get(w.props.activeStateId) ?? w.props.activeStateId;
    }
    if (w.props.from?.widgetId) w.props.from = { ...w.props.from, widgetId: mapId(w.props.from.widgetId) };
    if (w.props.to?.widgetId) w.props.to = { ...w.props.to, widgetId: mapId(w.props.to.widgetId) };
    w.interactions = remapInteractions(w.interactions, mapId, (s) => stateMap.get(s) ?? s);
    widgets[w.id] = w;
  }
  return { widgets, rootIds: data.rootIds.map(mapId), idMap };
}

export function remapInteractions(interactions: Interaction[], mapWidget: (id: Id) => Id, mapState: (id: Id) => Id = (s) => s): Interaction[] {
  const json = JSON.stringify(interactions, (key, value) => {
    if ((key === 'widgetId' || key === 'targetId') && typeof value === 'string') return mapWidget(value);
    if (key === 'stateId' && typeof value === 'string') return mapState(value);
    return value;
  });
  const out = JSON.parse(json) as Interaction[];
  for (const it of out) {
    it.id = newId();
    for (const c of it.cases) {
      c.id = newId();
      if (c.condition) for (const cl of c.condition.clauses) cl.id = newId();
    }
  }
  return out;
}

export function pasteWidgets(diagram: Diagram, data: ClipboardData, at: { x: number; y: number } | null, key: ContainerKey = { kind: 'root' }): Id[] {
  const { widgets, rootIds } = reidWidgets(data);
  const off = containerOffset(diagram, key);
  const dx = (at ? at.x - data.origin.x : 0) - off.x;
  const dy = (at ? at.y - data.origin.y : 0) - off.y;
  // Shift all widgets with diagram coordinates (roots and group descendants of roots).
  for (const w of Object.values(widgets)) {
    const parentKey = w.parentId ? parentIdToContainerKey({ ...diagram, widgets } as Diagram, w.parentId) : null;
    if (!parentKey || parentKey.kind === 'group') {
      w.x = Math.round(w.x + dx);
      w.y = Math.round(w.y + dy);
    }
  }
  for (const w of Object.values(widgets)) diagram.widgets[w.id] = w;
  for (const id of rootIds) diagram.widgets[id]!.parentId = null;
  const roots = rootIds.map((id) => diagram.widgets[id]!);
  for (const r of roots) {
    const names = new Set(Object.values(diagram.widgets).filter((w) => w.id !== r.id).map((w) => w.name));
    if (r.name && names.has(r.name)) r.name = uniqueName({ ...diagram, widgets: Object.fromEntries(Object.entries(diagram.widgets).filter(([id]) => id !== r.id)) }, r.name);
  }
  const list = getContainerList(diagram, key);
  const parentId = containerKeyToParentId(key);
  for (const r of roots) r.parentId = parentId;
  list.push(...rootIds);
  if (key.kind === 'group') updateGroupBounds(diagram, key.groupId);
  return rootIds;
}

export function duplicateWidgets(diagram: Diagram, ids: Id[], offset = 10): Id[] {
  const data = copyWidgets(diagram, ids);
  const first = data.rootIds[0];
  const key = first ? containerOf(diagram, first) : ({ kind: 'root' } as ContainerKey);
  const off = containerOffset(diagram, key);
  return pasteWidgets(diagram, data, { x: data.origin.x + offset + off.x, y: data.origin.y + offset + off.y }, key);
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

// ---------------------------------------------------------------------------
// Dynamic panels & repeaters
// ---------------------------------------------------------------------------

/** Wrap widgets into a new dynamic panel with one state. */
export function convertToDynamicPanel(diagram: Diagram, ids: Id[]): Id | null {
  const valid = ids.filter((id) => diagram.widgets[id]);
  if (!valid.length) return null;
  const key = containerOf(diagram, valid[0]!);
  if (!valid.every((id) => sameContainer(containerOf(diagram, id), key))) return null;
  const rects = valid.map((id) => diagram.widgets[id]!);
  const b = boundsOf(rects);
  const panel = createWidget('dynamicPanel', { name: uniqueName(diagram, 'Panel'), x: b.x, y: b.y, width: b.width, height: b.height });
  const list = getContainerList(diagram, key);
  const index = Math.min(...valid.map((id) => list.indexOf(id)));
  addWidgets(diagram, [panel], key, index);
  const state = panel.props.states![0]!;
  for (const id of list.filter((i) => valid.includes(i))) moveToContainer(diagram, id, { kind: 'state', panelId: panel.id, stateId: state.id });
  return panel.id;
}

export function addPanelState(diagram: Diagram, panelId: Id, name?: string, duplicateFrom?: Id): PanelState | null {
  const panel = diagram.widgets[panelId];
  if (!panel || panel.type !== 'dynamicPanel') return null;
  const states = (panel.props.states ??= []);
  const state: PanelState = { id: newId(), name: name ?? `State ${states.length + 1}`, childIds: [] };
  states.push(state);
  if (duplicateFrom) {
    const src = states.find((s) => s.id === duplicateFrom);
    if (src && src.childIds.length) {
      const data = copyWidgets(diagram, src.childIds);
      // copyWidgets converts to diagram coords; paste into the new state converting back.
      pasteWidgets(diagram, data, { x: data.origin.x, y: data.origin.y }, { kind: 'state', panelId, stateId: state.id });
    }
    state.fill = src?.fill;
  }
  return state;
}

export function deletePanelState(diagram: Diagram, panelId: Id, stateId: Id): void {
  const panel = diagram.widgets[panelId];
  const states = panel?.props.states;
  if (!panel || !states || states.length <= 1) return;
  const state = states.find((s) => s.id === stateId);
  if (!state) return;
  deleteWidgets(diagram, [...state.childIds]);
  panel.props.states = states.filter((s) => s.id !== stateId);
  if (panel.props.activeStateId === stateId) panel.props.activeStateId = panel.props.states[0]!.id;
}

export function reorderPanelState(diagram: Diagram, panelId: Id, stateId: Id, toIndex: number): void {
  const states = diagram.widgets[panelId]?.props.states;
  if (!states) return;
  const i = states.findIndex((s) => s.id === stateId);
  if (i < 0) return;
  const [s] = states.splice(i, 1);
  states.splice(Math.max(0, Math.min(states.length, toIndex)), 0, s!);
}

/** Wrap widgets into a new repeater whose item template is the widgets. */
export function convertToRepeater(diagram: Diagram, ids: Id[]): Id | null {
  const valid = ids.filter((id) => diagram.widgets[id]);
  if (!valid.length) return null;
  const key = containerOf(diagram, valid[0]!);
  if (!valid.every((id) => sameContainer(containerOf(diagram, id), key))) return null;
  const b = boundsOf(valid.map((id) => diagram.widgets[id]!));
  const rep = createWidget('repeater', { name: uniqueName(diagram, 'Repeater'), x: b.x, y: b.y, width: b.width, height: b.height });
  const list = getContainerList(diagram, key);
  const index = Math.min(...valid.map((id) => list.indexOf(id)));
  addWidgets(diagram, [rep], key, index);
  for (const id of list.filter((i) => valid.includes(i))) moveToContainer(diagram, id, { kind: 'repeater', repeaterId: rep.id });
  return rep.id;
}

// ---------------------------------------------------------------------------
// Pages & masters
// ---------------------------------------------------------------------------

type TreeItem = { id: Id; parentId: Id | null; order: number };

function siblings<T extends TreeItem>(items: Record<Id, T>, parentId: Id | null): T[] {
  return Object.values(items)
    .filter((i) => (i.parentId ?? null) === parentId)
    .sort((a, b) => a.order - b.order);
}

function renumber<T extends TreeItem>(list: T[]): void {
  list.forEach((it, i) => (it.order = i));
}

export function addPage(project: Project, name: string, parentId: Id | null = null, afterId?: Id, kind: 'page' | 'folder' = 'page'): Page {
  const sibs = siblings(project.pages, parentId);
  const page = createPage(name, { parentId, kind });
  const idx = afterId ? sibs.findIndex((s) => s.id === afterId) + 1 : sibs.length;
  sibs.splice(idx < 0 ? sibs.length : idx, 0, page);
  project.pages[page.id] = page;
  renumber(sibs);
  return page;
}

export function moveTreeItem<T extends TreeItem>(items: Record<Id, T>, id: Id, parentId: Id | null, index: number): void {
  const it = items[id];
  if (!it) return;
  // Prevent moving into own subtree.
  let p = parentId;
  while (p) {
    if (p === id) return;
    p = items[p]?.parentId ?? null;
  }
  const old = siblings(items, it.parentId).filter((s) => s.id !== id);
  renumber(old);
  it.parentId = parentId;
  const sibs = siblings(items, parentId).filter((s) => s.id !== id);
  sibs.splice(Math.max(0, Math.min(sibs.length, index)), 0, it);
  renumber(sibs);
}

export function deleteTreeItem<T extends TreeItem>(items: Record<Id, T>, id: Id): Id[] {
  const removed: Id[] = [];
  const visit = (pid: Id) => {
    for (const c of Object.values(items).filter((i) => i.parentId === pid)) visit(c.id);
    removed.push(pid);
    delete items[pid];
  };
  const parent = items[id]?.parentId ?? null;
  visit(id);
  renumber(siblings(items, parent));
  return removed;
}

export function duplicatePage(project: Project, pageId: Id): Page | null {
  const src = project.pages[pageId];
  if (!src || src.kind !== 'page') return null;
  const { widgets, rootIds } = reidWidgets({ widgets: src.widgets, rootIds: src.rootIds });
  const page: Page = { ...clone(src), id: newId(), name: `${src.name} copy`, widgets, rootIds };
  const sibs = siblings(project.pages, src.parentId);
  sibs.splice(sibs.findIndex((s) => s.id === src.id) + 1, 0, page);
  project.pages[page.id] = page;
  renumber(sibs);
  return page;
}

export function addMaster(project: Project, name: string, parentId: Id | null = null, kind: 'master' | 'folder' = 'master'): Master {
  const sibs = siblings(project.masters, parentId);
  const m = createMaster(name, { parentId, order: sibs.length, kind });
  project.masters[m.id] = m;
  return m;
}

/** Turn selected widgets into a new master and replace them with an instance. */
export function convertToMaster(project: Project, diagram: Diagram, ids: Id[], name: string): { master: Master; instanceId: Id } | null {
  const valid = ids.filter((id) => diagram.widgets[id]);
  if (!valid.length) return null;
  const data = copyWidgets(diagram, valid);
  const key = containerOf(diagram, valid[0]!);
  const list = getContainerList(diagram, key);
  const index = Math.min(...valid.map((id) => list.indexOf(id)).filter((i) => i >= 0));
  const off = containerOffset(diagram, key);
  const master = addMaster(project, name);
  const pasted = pasteWidgets(master, data, { x: 0, y: 0 });
  const b = boundsOf(pasted.map((id) => master.widgets[id]!));
  master.width = b.width;
  master.height = b.height;
  deleteWidgets(diagram, valid);
  const inst = createWidget('masterInstance', {
    name: name,
    x: data.origin.x - off.x,
    y: data.origin.y - off.y,
    width: b.width,
    height: b.height,
    props: { masterId: master.id },
  });
  inst.style.fill = { type: 'none' };
  inst.style.border = { width: 0, color: '#000000', style: 'none' };
  addWidgets(diagram, [inst], key, Number.isFinite(index) ? index : undefined);
  return { master, instanceId: inst.id };
}

/** Recompute master size from its content. */
export function updateMasterBounds(master: Master): void {
  const roots = master.rootIds.map((id) => master.widgets[id]).filter((w): w is Widget => !!w);
  if (!roots.length) return;
  const b = boundsOf(roots);
  master.width = Math.max(1, b.x + b.width);
  master.height = Math.max(1, b.y + b.height);
}

/** Replace a master instance with a copy of the master's widgets. */
export function breakAwayMasterInstance(project: Project, diagram: Diagram, instanceId: Id): Id[] {
  const inst = diagram.widgets[instanceId];
  const master = inst?.props.masterId ? project.masters[inst.props.masterId] : undefined;
  if (!inst || !master) return [];
  const data = copyWidgets(master, master.rootIds);
  const key = containerOf(diagram, instanceId);
  const off = containerOffset(diagram, key);
  deleteWidgets(diagram, [instanceId]);
  return pasteWidgets(diagram, data, { x: inst.x + off.x + data.origin.x, y: inst.y + off.y + data.origin.y }, key);
}

/** Count master instances across all pages and masters. */
export function masterUsage(project: Project, masterId: Id): Array<{ kind: 'page' | 'master'; id: Id; count: number }> {
  const out: Array<{ kind: 'page' | 'master'; id: Id; count: number }> = [];
  const scan = (kind: 'page' | 'master', d: Diagram) => {
    const count = Object.values(d.widgets).filter((w) => w.type === 'masterInstance' && w.props.masterId === masterId).length;
    if (count) out.push({ kind, id: d.id, count });
  };
  for (const p of Object.values(project.pages)) scan('page', p);
  for (const m of Object.values(project.masters)) scan('master', m);
  return out;
}

/** Remove references to a deleted widget from interactions in a diagram. */
export function collectActionTargets(action: Action): Id[] {
  const ids: Id[] = [];
  JSON.stringify(action, (k, v) => {
    if (k === 'widgetId' && typeof v === 'string' && v !== 'page') ids.push(v);
    return v;
  });
  return ids;
}

export { directChildren };
