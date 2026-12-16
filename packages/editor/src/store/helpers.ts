/**
 * Document helpers shared by the canvas, panels and commands. All mutators work on plain
 * objects or immer drafts.
 */
import {
  absoluteRect,
  ancestors,
  containerOf,
  descendants,
  getContainerList,
  getWidgetDefinition,
  mergeDeep,
  parentIdToContainerKey,
  resolveWidgetForView,
  setWidgetRect,
  updateWidget,
  type AdaptiveView,
  type ConnectorEnd,
  type ContainerKey,
  type Diagram,
  type Id,
  type Project,
  type StyleOverride,
  type Widget,
  type WidgetProps,
  type WidgetViewOverride,
} from '@prototyle/core';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Display name of a widget (its name, or its type label). */
export function widgetLabel(w: Widget | undefined): string {
  if (!w) return '?';
  return w.name || getWidgetDefinition(w.type).label;
}

/** Point of a connector end in diagram coordinates. */
export function connectorEndPoint(d: Diagram, w: Widget, end: ConnectorEnd | undefined, fallback: { x: number; y: number }): { x: number; y: number } {
  const origin = absoluteRect(d, w.id);
  if (end?.widgetId && d.widgets[end.widgetId]) {
    const r = absoluteRect(d, end.widgetId);
    const a = end.anchor ?? { x: 0.5, y: 0.5 };
    return { x: r.x + r.width * a.x, y: r.y + r.height * a.y };
  }
  const p = end?.point ?? fallback;
  return { x: origin.x + p.x, y: origin.y + p.y };
}

/**
 * Keep connector boxes wrapped around their end points (attached ends follow the widgets
 * they are attached to). Unattached points are stored relative to the connector origin.
 */
export function syncConnectors(d: Diagram): void {
  for (const w of Object.values(d.widgets)) {
    if (w.type !== 'connector') continue;
    const from = w.props.from;
    const to = w.props.to;
    if (!from?.widgetId && !to?.widgetId) continue;
    const a = connectorEndPoint(d, w, from, { x: 0, y: w.height / 2 });
    const b = connectorEndPoint(d, w, to, { x: w.width, y: w.height / 2 });
    const parentOff = absoluteRect(d, w.id);
    const offX = parentOff.x - w.x;
    const offY = parentOff.y - w.y;
    const nx = Math.round(Math.min(a.x, b.x));
    const ny = Math.round(Math.min(a.y, b.y));
    const nw = Math.max(1, Math.round(Math.abs(a.x - b.x)));
    const nh = Math.max(1, Math.round(Math.abs(a.y - b.y)));
    const ox = nx - offX;
    const oy = ny - offY;
    if (ox === w.x && oy === w.y && nw === w.width && nh === w.height) continue;
    const ddx = w.x - ox;
    const ddy = w.y - oy;
    if (from && !from.widgetId && from.point) from.point = { x: from.point.x + ddx, y: from.point.y + ddy };
    if (to && !to.widgetId && to.point) to.point = { x: to.point.x + ddx, y: to.point.y + ddy };
    w.x = ox;
    w.y = oy;
    w.width = nw;
    w.height = nh;
  }
}

/** Widget as displayed in an adaptive view. */
export function viewWidget(project: Project, w: Widget, viewId: Id | null): Widget {
  return viewId ? resolveWidgetForView(w, project.adaptiveViews, viewId) : w;
}

/** Absolute rect of a widget honouring view overrides for it and its relative containers. */
export function viewRect(project: Project, d: Diagram, id: Id, viewId: Id | null): Rect {
  if (!viewId) return absoluteRect(d, id);
  const w = d.widgets[id];
  if (!w) return { x: 0, y: 0, width: 0, height: 0 };
  const rw = viewWidget(project, w, viewId);
  let x = rw.x;
  let y = rw.y;
  let key = parentIdToContainerKey(d, w.parentId);
  const guard = new Set<string>();
  while (key.kind !== 'root') {
    const ownerId = key.kind === 'group' ? key.groupId : key.kind === 'state' ? key.panelId : key.repeaterId;
    if (guard.has(ownerId)) break;
    guard.add(ownerId);
    const owner = d.widgets[ownerId];
    if (!owner) break;
    if (key.kind !== 'group') {
      const ro = viewWidget(project, owner, viewId);
      x += ro.x;
      y += ro.y;
    }
    key = parentIdToContainerKey(d, owner.parentId);
  }
  return { x, y, width: rw.width, height: rw.height };
}

export interface WidgetPatch {
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  hidden?: boolean;
  locked?: boolean;
  disabled?: boolean;
  text?: string;
  style?: StyleOverride;
  props?: Partial<WidgetProps>;
  styleRef?: Id | undefined;
  notes?: Record<string, string>;
}

const VIEW_FIELDS = ['x', 'y', 'width', 'height', 'rotation', 'hidden', 'text'] as const;

/**
 * Patch a widget. In an adaptive view, visual fields (position, size, rotation, visibility,
 * text, style, props) go to `viewOverrides[viewId]`; the base view edits the widget itself.
 */
export function patchWidget(d: Diagram, id: Id, patch: WidgetPatch, viewId: Id | null = null): void {
  const w = d.widgets[id];
  if (!w) return;
  if (viewId) {
    const o: WidgetViewOverride = ((w.viewOverrides ??= {})[viewId] ??= {});
    for (const k of VIEW_FIELDS) if (patch[k] !== undefined) (o as Record<string, unknown>)[k] = typeof patch[k] === 'number' ? Math.round(patch[k] as number) : patch[k];
    if (patch.style) o.style = mergeDeep(o.style ?? {}, patch.style);
    if (patch.props) o.props = { ...(o.props ?? {}), ...patch.props };
    if (patch.name !== undefined) w.name = patch.name;
    if (patch.locked !== undefined) w.locked = patch.locked;
    if (patch.disabled !== undefined) w.disabled = patch.disabled;
    if (patch.notes) w.notes = { ...w.notes, ...patch.notes };
    if ('styleRef' in patch) w.styleRef = patch.styleRef;
    return;
  }
  const { style, props, x, y, width, height, notes, ...rest } = patch;
  if (style) w.style = mergePatch(w.style, style);
  if (props) w.props = { ...w.props, ...props };
  if (notes) w.notes = { ...w.notes, ...notes };
  if ('styleRef' in patch && patch.styleRef === undefined) delete w.styleRef;
  const r = { ...rest };
  delete (r as { styleRef?: unknown }).styleRef;
  if (patch.styleRef !== undefined) w.styleRef = patch.styleRef;
  if (rest.rotation !== undefined) r.rotation = Math.round(((rest.rotation % 360) + 360) % 360);
  Object.assign(w, r);
  if (x !== undefined || y !== undefined || width !== undefined || height !== undefined) setWidgetRect(d, id, { x, y, width, height });
}

/** Deep merge where an explicit `undefined` value removes the key (e.g. turning a shadow off). */
export function mergePatch<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v === undefined) delete out[k];
    else if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) out[k] = mergePatch(out[k], v);
    else out[k] = v;
  }
  return out as T;
}

/** Whether a widget has any override in the given view. */
export function hasViewOverride(w: Widget, viewId: Id | null): boolean {
  return !!viewId && !!w.viewOverrides?.[viewId] && Object.keys(w.viewOverrides[viewId]!).length > 0;
}

/** Move widgets by a delta in a view (writes overrides for the widgets and group descendants). */
export function moveInView(project: Project, d: Diagram, ids: Id[], dx: number, dy: number, viewId: Id): void {
  const all = new Set<Id>();
  for (const id of ids) {
    all.add(id);
    const w = d.widgets[id];
    if (w?.type === 'group') for (const c of descendants(d, id)) if (containerOf(d, c).kind === 'group') all.add(c);
  }
  for (const id of all) {
    const w = d.widgets[id];
    if (!w) continue;
    const rw = viewWidget(project, w, viewId);
    patchWidget(d, id, { x: rw.x + dx, y: rw.y + dy }, viewId);
  }
}

/**
 * The widget a click on `id` selects, given the container being edited: walk up until the
 * widget's container is the editing container (or a container outside it).
 */
export function selectableAncestor(d: Diagram, id: Id, editing: ContainerKey): Id | null {
  const editingParent = containerParentId(editing);
  let cur: Id | undefined = id;
  const chain = [id, ...ancestors(d, id)];
  for (const c of chain) {
    const w = d.widgets[c];
    if (!w) return null;
    if ((w.parentId ?? null) === editingParent) return c;
    cur = c;
  }
  // Clicked outside the edited container: nothing selectable there.
  return editing.kind === 'root' ? (cur ?? null) : null;
}

export function containerParentId(key: ContainerKey): string | null {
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

/** Widgets directly inside the container being edited (in z-order). */
export function containerWidgets(d: Diagram, key: ContainerKey): Widget[] {
  return getContainerList(d, key)
    .map((id) => d.widgets[id])
    .filter((w): w is Widget => !!w);
}

/** True if the container key still exists in the diagram. */
export function containerExists(d: Diagram, key: ContainerKey): boolean {
  switch (key.kind) {
    case 'root':
      return true;
    case 'group':
      return d.widgets[key.groupId]?.type === 'group';
    case 'state':
      return !!d.widgets[key.panelId]?.props.states?.some((s) => s.id === key.stateId);
    case 'repeater':
      return d.widgets[key.repeaterId]?.type === 'repeater';
  }
}

/** Widgets with names, for target pickers (includes widgets nested in containers). */
export function namedWidgets(d: Diagram): Widget[] {
  return Object.values(d.widgets)
    .filter((w) => w.type !== 'connector')
    .sort((a, b) => widgetLabel(a).localeCompare(widgetLabel(b)));
}

/** Unique-ish asset id for pasted / dropped images. */
export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function imageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') return resolve({ width: 200, height: 150 });
    const img = new Image();
    const done = (w: number, h: number) => resolve({ width: w || 200, height: h || 150 });
    img.onload = () => done(img.naturalWidth, img.naturalHeight);
    img.onerror = () => done(200, 150);
    setTimeout(() => done(img.naturalWidth, img.naturalHeight), 1500);
    img.src = dataUrl;
  });
}

export function viewsById(views: AdaptiveView[]): Record<Id, AdaptiveView> {
  return Object.fromEntries(views.map((v) => [v.id, v]));
}

export { updateWidget };
