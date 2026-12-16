/**
 * Editor commands shared by the menu bar, native menus, toolbar, context menus and keyboard
 * shortcuts. Everything here edits the document through `apply` so it is undoable and
 * broadcast to collaborators.
 */
import {
  absoluteRect,
  addMaster,
  addPage,
  addPanelState,
  boundsOf,
  breakAwayMasterInstance,
  containerOf,
  containerOffset,
  convertToDynamicPanel,
  convertToMaster,
  convertToRepeater,
  copyWidgets,
  createProject,
  createWidget,
  deleteTreeItem,
  deleteWidgets,
  descendants,
  duplicatePage,
  firstPage,
  getContainerList,
  getDiagram,
  getWidgetDefinition,
  groupWidgets,
  insertNewWidget,
  moveWidgetsBy,
  newId,
  pageTree,
  pasteWidgets,
  reidWidgets,
  reorderWidgets,
  ungroup,
  updateMasterBounds,
  type AlignMode,
  type ContainerKey,
  type Diagram,
  type Id,
  type Master,
  type Page,
  type Project,
  type Widget,
  type WidgetLibraryItem,
  type WidgetType,
  type ZOrderMove,
} from '@prototyle/core';
import type { Draft } from 'immer';
import { getEnv, maybeEnv } from './context';
import { t } from './i18n';
import type { MenuCommand } from './platform';
import { flushSave, saveNow } from './persistence';
import {
  apply,
  applyToDiagram,
  attachDependencies,
  clearSelection,
  closeDialog,
  confirmDialog,
  containerExists,
  currentDiagram,
  getMemoryClipboard,
  getSelection,
  imageSize,
  moveInView,
  nextPasteOffset,
  openDialog,
  openDiagramRef,
  patchWidget,
  readFileAsDataUrl,
  readSystemClipboard,
  redo,
  select,
  setMemoryClipboard,
  setTool,
  setZoom,
  toast,
  undo,
  useDocStore,
  useSelection,
  useUi,
  useViewport,
  viewRect,
  writeSystemClipboard,
  zoomStep,
  zoomToRect,
  type ClipboardRead,
  type EditorClipboardData,
  type WidgetPatch,
} from './store';
import { diagramBounds } from '@prototyle/runtime';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function project(): Project | null {
  return useDocStore.getState().project;
}

function editingContainer(d: Diagram): ContainerKey {
  const key = useViewport.getState().container;
  return containerExists(d, key) ? key : { kind: 'root' };
}

/** Diagram-space point at the center of the visible canvas. */
export function viewportCenter(): { x: number; y: number } {
  const v = useViewport.getState();
  return { x: (v.canvasWidth / 2 - v.panX) / v.zoom, y: (v.canvasHeight / 2 - v.panY) / v.zoom };
}

function unlocked(d: Diagram, ids: Id[]): Id[] {
  return ids.filter((id) => d.widgets[id] && !d.widgets[id]!.locked);
}

// ---------------------------------------------------------------------------
// insert
// ---------------------------------------------------------------------------

/** Insert a new widget; `at` is the diagram-space top-left (defaults to the viewport center). */
export function insertWidget(type: WidgetType, at?: { x: number; y: number }, init: Partial<Widget> = {}): Id | null {
  const d = currentDiagram();
  if (!d) return null;
  const def = getWidgetDefinition(type);
  const key = editingContainer(d);
  const off = containerOffset(d, key);
  const w = init.width ?? def.width;
  const h = init.height ?? def.height;
  const c = viewportCenter();
  const pos = at ?? { x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2) };
  let id: Id | null = null;
  applyToDiagram(t('Insert {name}', { name: t(def.label) }), (dd) => {
    const widget = insertNewWidget(dd as Diagram, type, pos.x - off.x, pos.y - off.y, key, init);
    id = widget.id;
  });
  if (id) select([id]);
  return id;
}

export function insertLibraryItem(item: WidgetLibraryItem, at?: { x: number; y: number }): Id[] {
  const d = currentDiagram();
  if (!d) return [];
  const roots = item.rootIds.map((id) => item.widgets[id]).filter((w): w is Widget => !!w);
  const b = roots.length ? boundsOf(roots) : { x: 0, y: 0, width: item.width, height: item.height };
  const c = viewportCenter();
  const pos = at ?? { x: Math.round(c.x - b.width / 2), y: Math.round(c.y - b.height / 2) };
  const data: EditorClipboardData = { format: 'prototyle/widgets', version: 1, widgets: item.widgets, rootIds: item.rootIds, origin: { x: b.x, y: b.y } };
  return pasteClipboardData(data, pos, t('Insert {name}', { name: item.name }));
}

export function insertMasterInstance(masterId: Id, at?: { x: number; y: number }): Id | null {
  const p = project();
  const d = currentDiagram();
  const m = p?.masters[masterId];
  if (!p || !d || !m || m.kind === 'folder') return null;
  if (useViewport.getState().diagram?.kind === 'master' && useViewport.getState().diagram?.id === masterId) {
    toast(t('A master cannot contain an instance of itself.'), 'error');
    return null;
  }
  const bounds = diagramBounds(p, m);
  const width = Math.max(1, m.width || bounds.x + bounds.width || 100);
  const height = Math.max(1, m.height || bounds.y + bounds.height || 100);
  const c = viewportCenter();
  const pos = m.behavior === 'lockToLocation' ? { x: 0, y: 0 } : at ?? { x: Math.round(c.x - width / 2), y: Math.round(c.y - height / 2) };
  return insertWidget('masterInstance', pos, {
    name: m.name,
    width,
    height,
    props: { masterId },
    style: { ...createWidget('masterInstance').style, fill: { type: 'none' }, border: { width: 0, color: '#000000', style: 'none' } },
  });
}

/** Store an image as a project asset and insert an image widget. */
export async function insertImageFile(file: Blob, at?: { x: number; y: number }, name = 'image'): Promise<Id | null> {
  const dataUrl = await readFileAsDataUrl(file);
  const size = await imageSize(dataUrl);
  const scale = Math.min(1, 800 / Math.max(size.width, size.height));
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  const assetId = newId();
  apply(t('Add image'), (p) => {
    p.assets[assetId] = { id: assetId, name, mime: file.type || 'image/png', dataUrl, size: file.size };
  });
  const id = insertWidget('image', at ? { x: at.x - width / 2, y: at.y - height / 2 } : undefined, { width, height, props: { imageSrc: `asset:${assetId}` } });
  return id;
}

export async function replaceImage(widgetId: Id, file: Blob): Promise<void> {
  const dataUrl = await readFileAsDataUrl(file);
  const assetId = newId();
  const viewId = useViewport.getState().viewId;
  applyToDiagram(t('Set image'), (d, p) => {
    p.assets[assetId] = { id: assetId, name: (file as File).name ?? 'image', mime: file.type || 'image/png', dataUrl, size: file.size };
    patchWidget(d as Diagram, widgetId, { props: { imageSrc: `asset:${assetId}` } }, viewId);
  });
}

// ---------------------------------------------------------------------------
// selection, clipboard
// ---------------------------------------------------------------------------

export function selectAll(): void {
  const d = currentDiagram();
  if (!d) return;
  const key = editingContainer(d);
  select(getContainerList(d, key).filter((id) => d.widgets[id] && !d.widgets[id]!.locked));
}

export function deleteSelection(): void {
  const ids = getSelection();
  if (!ids.length) return;
  applyToDiagram(t('Delete'), (d) => deleteWidgets(d as Diagram, ids));
  clearSelection();
}

export function copySelectionData(): EditorClipboardData | null {
  const p = project();
  const d = currentDiagram();
  const ids = getSelection();
  if (!p || !d || !ids.length) return null;
  const data = attachDependencies(p, copyWidgets(d, ids));
  data.sourceDiagramId = d.id;
  return data;
}

export async function copySelection(): Promise<void> {
  const data = copySelectionData();
  if (!data) return;
  setMemoryClipboard(data);
  await writeSystemClipboard(data);
}

export async function cutSelection(): Promise<void> {
  await copySelection();
  deleteSelection();
}

/** Paste widgets into the current container. `at` = diagram top-left; default in place or offset. */
export function pasteClipboardData(data: EditorClipboardData, at?: { x: number; y: number } | null, label = t('Paste')): Id[] {
  const d = currentDiagram();
  const p = project();
  if (!d || !p) return [];
  const key = editingContainer(d);
  let pos = at ?? null;
  if (!pos) {
    const same = data.sourceDiagramId === d.id && data.sourceProjectId === p.id;
    const n = same ? nextPasteOffset() : 0;
    pos = { x: data.origin.x + n * 10, y: data.origin.y + n * 10 };
  }
  let ids: Id[] = [];
  applyToDiagram(label, (dd, pp) => {
    if (data.masters) {
      for (const m of Object.values(data.masters)) if (!pp.masters[m.id]) pp.masters[m.id] = JSON.parse(JSON.stringify({ ...m, parentId: null })) as Master;
    }
    if (data.assets) for (const a of Object.values(data.assets)) if (!pp.assets[a.id]) pp.assets[a.id] = { ...a };
    ids = pasteWidgets(dd as Diagram, data, pos, key);
  });
  select(ids);
  return ids;
}

/** Handle clipboard contents: our widgets, images, or plain text (becomes a text label). */
export async function pasteFromClipboard(read?: ClipboardRead): Promise<void> {
  const r = read ?? (await readSystemClipboard());
  if (r.data) {
    pasteClipboardData(r.data);
    return;
  }
  if (r.images.length) {
    for (const img of r.images) await insertImageFile(img);
    return;
  }
  if (r.text && r.text.trim()) {
    const text = r.text.slice(0, 20000);
    const lines = text.split('\n');
    const width = Math.min(600, Math.max(40, Math.max(...lines.map((l) => l.length)) * 7.5));
    const height = Math.max(18, lines.length * 18);
    insertWidget(lines.length > 1 ? 'paragraph' : 'label', undefined, { text, width: Math.round(width), height });
    return;
  }
  const mem = getMemoryClipboard();
  if (mem) pasteClipboardData(mem);
}

export function duplicateSelection(): void {
  const data = copySelectionData();
  if (!data) return;
  pasteClipboardData(data, { x: data.origin.x + 10, y: data.origin.y + 10 }, t('Duplicate'));
}

// ---------------------------------------------------------------------------
// arrange
// ---------------------------------------------------------------------------

export function groupSelection(): void {
  const ids = getSelection();
  if (ids.length < 1) return;
  let gid: Id | null = null;
  applyToDiagram(t('Group'), (d) => {
    gid = groupWidgets(d as Diagram, ids);
  });
  if (gid) select([gid]);
  else toast(t('Widgets must be in the same container to group them.'), 'error');
}

export function ungroupSelection(): void {
  const d = currentDiagram();
  const ids = getSelection().filter((id) => d?.widgets[id]?.type === 'group');
  if (!ids.length) return;
  let children: Id[] = [];
  applyToDiagram(t('Ungroup'), (dd) => {
    for (const id of ids) children = [...children, ...ungroup(dd as Diagram, id)];
  });
  select([...getSelection().filter((id) => !ids.includes(id)), ...children]);
}

export function reorderSelection(move: ZOrderMove): void {
  const ids = getSelection();
  if (!ids.length) return;
  const labels: Record<ZOrderMove, string> = { front: 'Bring to Front', back: 'Send to Back', forward: 'Bring Forward', backward: 'Send Backward' };
  applyToDiagram(t(labels[move]), (d) => reorderWidgets(d as Diagram, ids, move));
}

/** View-aware move by a delta (arrow-key nudge, drag commit). */
export function moveSelectionBy(dx: number, dy: number, ids = getSelection(), mergeKey?: string): void {
  const d = currentDiagram();
  const p = project();
  if (!d || !p || (!dx && !dy)) return;
  const movable = unlocked(d, ids);
  if (!movable.length) return;
  const viewId = useViewport.getState().viewId;
  applyToDiagram(
    t('Move'),
    (dd, pp) => {
      if (viewId) moveInView(pp as Project, dd as Diagram, movable, dx, dy, viewId);
      else moveWidgetsBy(dd as Diagram, movable, dx, dy);
    },
    { mergeKey },
  );
}

export function alignSelection(mode: AlignMode): void {
  const d = currentDiagram();
  const p = project();
  if (!d || !p) return;
  const ids = unlocked(d, getSelection());
  if (!ids.length) return;
  const viewId = useViewport.getState().viewId;
  const rects = ids.map((id) => ({ id, r: viewRect(p, d, id, viewId) }));
  // A single widget aligns to the page (or its container).
  const page = d as Page;
  const bounds = rects.length === 1 ? { x: 0, y: 0, width: page.style?.width ?? p.settings.defaultPageWidth, height: page.style?.height ?? p.settings.defaultPageHeight } : boundsOf(rects.map((e) => e.r));
  applyToDiagram(t('Align'), (dd, pp) => {
    for (const { id, r } of rects) {
      let dx = 0;
      let dy = 0;
      if (mode === 'left') dx = bounds.x - r.x;
      if (mode === 'center') dx = bounds.x + bounds.width / 2 - (r.x + r.width / 2);
      if (mode === 'right') dx = bounds.x + bounds.width - (r.x + r.width);
      if (mode === 'top') dy = bounds.y - r.y;
      if (mode === 'middle') dy = bounds.y + bounds.height / 2 - (r.y + r.height / 2);
      if (mode === 'bottom') dy = bounds.y + bounds.height - (r.y + r.height);
      dx = Math.round(dx);
      dy = Math.round(dy);
      if (!dx && !dy) continue;
      if (viewId) moveInView(pp as Project, dd as Diagram, [id], dx, dy, viewId);
      else moveWidgetsBy(dd as Diagram, [id], dx, dy);
    }
  });
}

export function distributeSelection(axis: 'horizontal' | 'vertical'): void {
  const d = currentDiagram();
  const p = project();
  if (!d || !p) return;
  const ids = unlocked(d, getSelection());
  if (ids.length < 3) return;
  const viewId = useViewport.getState().viewId;
  const rects = ids.map((id) => ({ id, r: viewRect(p, d, id, viewId) }));
  const h = axis === 'horizontal';
  rects.sort((a, b) => (h ? a.r.x - b.r.x : a.r.y - b.r.y));
  const first = rects[0]!.r;
  const last = rects[rects.length - 1]!.r;
  const total = rects.reduce((s, e) => s + (h ? e.r.width : e.r.height), 0);
  const gap = ((h ? last.x + last.width - first.x : last.y + last.height - first.y) - total) / (rects.length - 1);
  applyToDiagram(t('Distribute'), (dd, pp) => {
    let pos = h ? first.x : first.y;
    for (const { id, r } of rects) {
      const delta = Math.round(pos - (h ? r.x : r.y));
      if (delta) {
        if (viewId) moveInView(pp as Project, dd as Diagram, [id], h ? delta : 0, h ? 0 : delta, viewId);
        else moveWidgetsBy(dd as Diagram, [id], h ? delta : 0, h ? 0 : delta);
      }
      pos += (h ? r.width : r.height) + gap;
    }
  });
}

/** Patch all selected widgets (view-aware). */
export function patchSelection(label: string, patch: WidgetPatch | ((w: Widget) => WidgetPatch), mergeKey?: string, ids = getSelection()): void {
  if (!ids.length) return;
  const viewId = useViewport.getState().viewId;
  applyToDiagram(
    label,
    (d) => {
      for (const id of ids) {
        const w = d.widgets[id] as Widget | undefined;
        if (!w) continue;
        patchWidget(d as Diagram, id, typeof patch === 'function' ? patch(w) : patch, viewId);
      }
    },
    { mergeKey },
  );
}

export function toggleLock(ids = getSelection()): void {
  const d = currentDiagram();
  if (!d || !ids.length) return;
  const lock = !ids.every((id) => d.widgets[id]?.locked);
  applyToDiagram(lock ? t('Lock') : t('Unlock'), (dd) => {
    for (const id of ids) if (dd.widgets[id]) dd.widgets[id]!.locked = lock;
  });
}

export function toggleHidden(ids = getSelection()): void {
  const d = currentDiagram();
  if (!d || !ids.length) return;
  const hide = !ids.every((id) => d.widgets[id]?.hidden);
  patchSelection(hide ? t('Hide') : t('Show'), { hidden: hide }, undefined, ids);
}

// ---------------------------------------------------------------------------
// convert
// ---------------------------------------------------------------------------

export function convertSelectionToDynamicPanel(): void {
  const ids = getSelection();
  if (!ids.length) return;
  let pid: Id | null = null;
  applyToDiagram(t('Convert to Dynamic Panel'), (d) => {
    pid = convertToDynamicPanel(d as Diagram, ids);
  });
  if (pid) select([pid]);
}

export function convertSelectionToRepeater(): void {
  const ids = getSelection();
  if (!ids.length) return;
  let rid: Id | null = null;
  applyToDiagram(t('Convert to Repeater'), (d) => {
    rid = convertToRepeater(d as Diagram, ids);
  });
  if (rid) select([rid]);
}

export function convertSelectionToMaster(name?: string): void {
  const ids = getSelection();
  const p = project();
  if (!ids.length || !p) return;
  const base = name ?? t('New Master');
  const existing = new Set(Object.values(p.masters).map((m) => m.name));
  let finalName = base;
  for (let i = 2; existing.has(finalName); i++) finalName = `${base} ${i}`;
  let instanceId: Id | null = null;
  applyToDiagram(t('Convert to Master'), (d, pp) => {
    const r = convertToMaster(pp as Project, d as Diagram, ids, finalName);
    instanceId = r?.instanceId ?? null;
  });
  if (instanceId) select([instanceId]);
}

export function breakAwaySelection(): void {
  const d = currentDiagram();
  const ids = getSelection().filter((id) => d?.widgets[id]?.type === 'masterInstance');
  if (!ids.length) return;
  let out: Id[] = [];
  applyToDiagram(t('Break Away from Master'), (dd, pp) => {
    for (const id of ids) out = [...out, ...breakAwayMasterInstance(pp as Project, dd as Diagram, id)];
  });
  select(out);
}

/** Save the selection as an item of the project's own widget library. */
export function saveSelectionAsLibraryItem(name: string, libraryId?: Id): void {
  const d = currentDiagram();
  const ids = getSelection();
  if (!d || !ids.length) return;
  const data = copyWidgets(d, ids);
  const roots = data.rootIds.map((id) => data.widgets[id]!);
  const b = boundsOf(roots);
  const { widgets, rootIds } = reidWidgets(data);
  for (const id of rootIds) {
    widgets[id]!.parentId = null;
  }
  // Normalize root coordinates (and group descendants) to the item origin.
  const shift = (w: Widget) => {
    w.x -= b.x;
    w.y -= b.y;
  };
  const visit = (id: Id) => {
    const w = widgets[id];
    if (!w) return;
    shift(w);
    if (w.type === 'group') for (const c of w.childIds ?? []) visit(c);
  };
  rootIds.forEach(visit);
  const item: WidgetLibraryItem = { id: newId(), name, widgets, rootIds, width: Math.round(b.width), height: Math.round(b.height) };
  apply(t('Create Library Item'), (p) => {
    let lib = libraryId ? p.libraries.find((l) => l.id === libraryId) : p.libraries.find((l) => l.source === 'project');
    if (!lib) {
      lib = { id: newId(), name: t('Project Library'), items: [], source: 'project' };
      p.libraries.push(lib);
      lib = p.libraries[p.libraries.length - 1]!;
    }
    lib.items.push(item);
  });
  toast(t('Added "{name}" to the library', { name }), 'success');
}

// ---------------------------------------------------------------------------
// dynamic panels / containers
// ---------------------------------------------------------------------------

export function enterContainer(key: ContainerKey): void {
  useViewport.setState({ container: key });
  clearSelection();
}

export function exitContainer(): void {
  const v = useViewport.getState();
  const d = currentDiagram();
  if (v.container.kind === 'root' || !d) return;
  const ownerId = v.container.kind === 'group' ? v.container.groupId : v.container.kind === 'state' ? v.container.panelId : v.container.repeaterId;
  const owner = d.widgets[ownerId];
  const parentKey: ContainerKey = owner ? containerOf(d, ownerId) : { kind: 'root' };
  useViewport.setState({ container: parentKey });
  select(owner ? [ownerId] : []);
}

export function editPanelState(panelId: Id, stateId?: Id): void {
  const d = currentDiagram();
  const panel = d?.widgets[panelId];
  if (!panel || panel.type !== 'dynamicPanel') return;
  const sid = stateId ?? panel.props.activeStateId ?? panel.props.states?.[0]?.id;
  if (!sid) return;
  enterContainer({ kind: 'state', panelId, stateId: sid });
}

export function addState(panelId: Id, duplicateFrom?: Id): Id | null {
  let sid: Id | null = null;
  applyToDiagram(duplicateFrom ? t('Duplicate State') : t('Add State'), (d) => {
    sid = addPanelState(d as Diagram, panelId, undefined, duplicateFrom)?.id ?? null;
  });
  return sid;
}

// ---------------------------------------------------------------------------
// pages & masters
// ---------------------------------------------------------------------------

export function openPage(id: Id): void {
  openDiagramRef({ kind: 'page', id });
  clearSelection();
}

export function openMaster(id: Id): void {
  openDiagramRef({ kind: 'master', id }, { keepBack: true });
  clearSelection();
}

export function goBack(): void {
  const v = useViewport.getState();
  const prev = v.backStack[v.backStack.length - 1];
  if (!prev) return;
  useViewport.setState({ backStack: v.backStack.slice(0, -1) });
  openDiagramRef(prev);
  clearSelection();
}

export function newPage(parentId: Id | null = null, afterId?: Id, kind: 'page' | 'folder' = 'page'): Id | null {
  const p = project();
  if (!p) return null;
  const base = kind === 'folder' ? t('New Folder') : t('Page');
  const names = new Set(Object.values(p.pages).map((x) => x.name));
  let name = kind === 'folder' ? base : `${base} 1`;
  for (let i = 2; names.has(name); i++) name = kind === 'folder' ? `${base} ${i}` : `${base} ${i}`;
  let id: Id | null = null;
  apply(kind === 'folder' ? t('Add Folder') : t('Add Page'), (pp) => {
    id = addPage(pp as Project, name, parentId, afterId, kind).id;
  });
  if (id && kind === 'page') openPage(id);
  return id;
}

export function newMaster(parentId: Id | null = null, kind: 'master' | 'folder' = 'master'): Id | null {
  const p = project();
  if (!p) return null;
  const base = kind === 'folder' ? t('New Folder') : t('Master');
  const names = new Set(Object.values(p.masters).map((x) => x.name));
  let name = kind === 'folder' ? base : `${base} 1`;
  for (let i = 2; names.has(name); i++) name = `${base} ${i}`;
  let id: Id | null = null;
  apply(kind === 'folder' ? t('Add Folder') : t('Add Master'), (pp) => {
    id = addMaster(pp as Project, name, parentId, kind).id;
  });
  return id;
}

export async function deletePage(id: Id): Promise<void> {
  const p = project();
  const page = p?.pages[id];
  if (!p || !page) return;
  const pages = Object.values(p.pages).filter((x) => x.kind === 'page');
  if (page.kind === 'page' && pages.length <= 1) {
    toast(t('A project needs at least one page.'), 'error');
    return;
  }
  const ok = await confirmDialog(t('Delete "{name}"? Child pages are deleted too.', { name: page.name }), { danger: true, ok: t('Delete') });
  if (!ok) return;
  let removed: Id[] = [];
  apply(t('Delete Page'), (pp) => {
    removed = deleteTreeItem(pp.pages as Record<Id, Page>, id);
    for (const r of removed) delete pp.pageGuides[r];
  });
  const cur = useViewport.getState().diagram;
  if (cur?.kind === 'page' && removed.includes(cur.id)) {
    const first = firstPage(project()!);
    if (first) openPage(first.id);
  }
}

export async function deleteMaster(id: Id): Promise<void> {
  const p = project();
  const m = p?.masters[id];
  if (!p || !m) return;
  const used = Object.values(p.pages).some((pg) => Object.values(pg.widgets).some((w) => w.type === 'masterInstance' && w.props.masterId === id));
  const ok = await confirmDialog(used ? t('"{name}" is used on pages. Delete it and its instances?', { name: m.name }) : t('Delete "{name}"?', { name: m.name }), { danger: true, ok: t('Delete') });
  if (!ok) return;
  let removed: Id[] = [];
  apply(t('Delete Master'), (pp) => {
    removed = deleteTreeItem(pp.masters as Record<Id, Master>, id);
    const diagrams: Diagram[] = [...Object.values(pp.pages), ...Object.values(pp.masters)] as Diagram[];
    for (const d of diagrams) {
      const inst = Object.values(d.widgets).filter((w) => w.type === 'masterInstance' && w.props.masterId && removed.includes(w.props.masterId)).map((w) => w.id);
      if (inst.length) deleteWidgets(d, inst);
    }
  });
  const cur = useViewport.getState().diagram;
  if (cur?.kind === 'master' && removed.includes(cur.id)) {
    const first = firstPage(project()!);
    if (first) openPage(first.id);
  }
}

export function duplicatePageCmd(id: Id): void {
  let nid: Id | null = null;
  apply(t('Duplicate Page'), (pp) => {
    nid = duplicatePage(pp as Project, id)?.id ?? null;
  });
  if (nid) openPage(nid);
}

export function renamePage(id: Id, name: string): void {
  apply(t('Rename'), (p) => {
    if (p.pages[id]) p.pages[id]!.name = name;
  });
}

export function renameMaster(id: Id, name: string): void {
  apply(t('Rename'), (p) => {
    if (p.masters[id]) p.masters[id]!.name = name;
  });
}

export function refreshMasterBounds(id: Id): void {
  apply(t('Update Master'), (p) => {
    const m = p.masters[id];
    if (m) updateMasterBounds(m as Master);
    for (const d of [...Object.values(p.pages), ...Object.values(p.masters)] as Draft<Diagram>[])
      for (const w of Object.values(d.widgets)) if (w.type === 'masterInstance' && w.props.masterId === id && m) {
        w.width = Math.max(1, m.width);
        w.height = Math.max(1, m.height);
      }
  });
}

// ---------------------------------------------------------------------------
// view
// ---------------------------------------------------------------------------

export function zoomToFit(): void {
  const p = project();
  const d = currentDiagram();
  if (!p || !d) return;
  const b = diagramBounds(p, d, { includeHidden: true });
  const page = d as Page;
  const w = Math.max(b.x + b.width, page.style?.width ?? 0, 200);
  const h = Math.max(b.y + b.height, page.style?.height ?? 0, 200);
  zoomToRect({ x: Math.min(0, b.x), y: Math.min(0, b.y), width: w - Math.min(0, b.x), height: h - Math.min(0, b.y) });
}

export function zoomToSelection(): void {
  const p = project();
  const d = currentDiagram();
  const ids = getSelection();
  if (!p || !d || !ids.length) return zoomToFit();
  zoomToRect(boundsOf(ids.map((id) => absoluteRect(d, id))), 2);
}

// ---------------------------------------------------------------------------
// file
// ---------------------------------------------------------------------------

export async function newProjectCmd(): Promise<void> {
  const env = getEnv();
  if (useDocStore.getState().dirty) await flushSave();
  const p = createProject(t('Untitled'));
  try {
    const item = await env.storage.createProject(p);
    const { openProjectById, openProjectObject } = await import('./session');
    if (env.storage.kind === 'file') openProjectObject({ project: p });
    else await openProjectById(item.id);
  } catch (err) {
    toast(t('Could not create the project: {message}', { message: (err as Error).message }), 'error');
  }
}

export async function closeProject(): Promise<void> {
  await flushSave();
  maybeEnv()?.onExit?.();
}

export function openPreview(pageId?: Id | null): void {
  const env = maybeEnv();
  const p = project();
  if (!p) return;
  const cur = useViewport.getState().diagram;
  const pid = pageId ?? (cur?.kind === 'page' ? cur.id : firstPage(p)?.id ?? null);
  if (env?.platform.openPreview) env.platform.openPreview(p, pid);
  else useUi.setState({ preview: { pageId: pid } });
}

// ---------------------------------------------------------------------------
// dispatcher
// ---------------------------------------------------------------------------

export function runCommand(cmd: MenuCommand | string): void {
  const ui = useUi.getState();
  switch (cmd) {
    case 'file.new':
      void newProjectCmd();
      break;
    case 'file.open':
      openDialog('open');
      break;
    case 'file.save':
      void saveNow({});
      break;
    case 'file.saveAs':
      void import('./dialogs/fileActions').then((m) => m.saveAsCmd());
      break;
    case 'file.import':
      openDialog('open', { tab: 'import' });
      break;
    case 'file.exportHtml':
      openDialog('export', { format: 'html' });
      break;
    case 'file.exportImage':
      openDialog('export', { format: 'png' });
      break;
    case 'file.exportPdf':
      openDialog('export', { format: 'pdf' });
      break;
    case 'file.exportSpec':
      openDialog('export', { format: 'spec' });
      break;
    case 'file.close':
      void closeProject();
      break;
    case 'edit.undo':
      undo();
      break;
    case 'edit.redo':
      redo();
      break;
    case 'edit.cut':
      void cutSelection();
      break;
    case 'edit.copy':
      void copySelection();
      break;
    case 'edit.paste':
      void pasteFromClipboard();
      break;
    case 'edit.duplicate':
      duplicateSelection();
      break;
    case 'edit.delete':
      deleteSelection();
      break;
    case 'edit.selectAll':
      selectAll();
      break;
    case 'edit.find':
      openDialog('find');
      break;
    case 'view.zoomIn':
      zoomStep(1);
      break;
    case 'view.zoomOut':
      zoomStep(-1);
      break;
    case 'view.zoomFit':
      zoomToFit();
      break;
    case 'view.zoom100':
      setZoom(1);
      break;
    case 'view.toggleGrid':
      useUi.setState({ showGrid: !ui.showGrid });
      break;
    case 'view.toggleRulers':
      useUi.setState({ showRulers: !ui.showRulers });
      break;
    case 'view.toggleLeftPanels':
      useUi.setState({ leftOpen: !ui.leftOpen });
      break;
    case 'view.toggleRightPanels':
      useUi.setState({ rightOpen: !ui.rightOpen });
      break;
    case 'arrange.group':
      groupSelection();
      break;
    case 'arrange.ungroup':
      ungroupSelection();
      break;
    case 'arrange.bringToFront':
      reorderSelection('front');
      break;
    case 'arrange.sendToBack':
      reorderSelection('back');
      break;
    case 'arrange.bringForward':
      reorderSelection('forward');
      break;
    case 'arrange.sendBackward':
      reorderSelection('backward');
      break;
    case 'project.adaptiveViews':
      openDialog('adaptiveViews');
      break;
    case 'project.variables':
      openDialog('variables');
      break;
    case 'project.styles':
      openDialog('styles');
      break;
    case 'project.noteFields':
      openDialog('noteFields');
      break;
    case 'project.settings':
      openDialog('settings');
      break;
    case 'publish.preview':
      openPreview();
      break;
    case 'publish.share':
      openDialog('share');
      break;
    case 'publish.versions':
      openDialog('versions');
      break;
    case 'help.shortcuts':
      openDialog('shortcuts');
      break;
    case 'help.about':
      openDialog('about');
      break;
    case 'tool.select':
      setTool('select');
      break;
    case 'escape':
      if (ui.contextMenu) useUi.setState({ contextMenu: null });
      else if (ui.tool !== 'select') setTool('select');
      else if (useSelection.getState().ids.length) clearSelection();
      else exitContainer();
      break;
    default:
      if (cmd.startsWith('dialog.close')) closeDialog();
  }
}

export function pageListForPicker(p: Project): Array<{ id: Id; name: string; depth: number }> {
  return pageTree(p.pages)
    .filter((e) => e.item.kind === 'page')
    .map((e) => ({ id: e.item.id, name: e.item.name, depth: e.depth }));
}

export function diagramOf(p: Project, ref: { kind: 'page' | 'master'; id: Id }): Diagram | undefined {
  return getDiagram(p, ref);
}

export function descendantsOf(d: Diagram, id: Id): Id[] {
  return descendants(d, id);
}
