/**
 * The design canvas: infinite pan/zoom surface with rulers, grid, widgets, selection and all
 * direct-manipulation gestures (select, marquee, move with snapping, resize, rotate, draw,
 * connect, pan, pinch). Drags only touch transient state; the document changes once on release.
 */
import clsx from 'clsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeSnap,
  containerOf,
  containerOffset,
  descendants,
  getDiagram,
  getWidgetDefinition,
  insertNewWidget,
  isRelativeContainer,
  normalizeRect,
  rectContains,
  rectsIntersect,
  resizeRect,
  type ConnectorEnd,
  type ContainerKey,
  type Diagram,
  type Id,
  type ResizeHandle,
  type WidgetType,
} from '@prototyle/core';
import { t, useT } from '../i18n';
import {
  applyToDiagram,
  clearSelection,
  containerExists,
  containerWidgets,
  currentDiagram,
  getSelection,
  patchWidget,
  resetTransient,
  RULER,
  select,
  selectableAncestor,
  setHover,
  setTool,
  setZoom,
  showContextMenu,
  toggleSelect,
  useDocStore,
  useTransient,
  useUi,
  useViewport,
  viewRect,
  type Rect,
} from '../store';
import {
  copySelectionData,
  editPanelState,
  enterContainer,
  exitContainer,
  insertImageFile,
  insertLibraryItem,
  insertMasterInstance,
  insertWidget,
  moveSelectionBy,
  openMaster,
  pasteClipboardData,
  replaceImage,
} from '../commands';
import { DiagramLayer } from './WidgetLayer';
import { Overlay } from './Overlay';
import { Rulers } from './Rulers';
import { TextEditor } from './TextEditor';
import { canvasMenu, widgetMenu } from './contextMenu';
import { scaleRectInto, snapEnv, snapMove, spacingMeasures } from './snapping';
import { Breadcrumb } from './Breadcrumb';
import { CollabCanvasLayer, useCommentClick } from '../collab/CanvasLayer';

export const DRAG_TYPES = {
  widget: 'application/x-prototyle-widget',
  libraryItem: 'application/x-prototyle-library-item',
  master: 'application/x-prototyle-master',
  icon: 'application/x-prototyle-icon',
};

const TOOL_WIDGET: Partial<Record<string, WidgetType>> = { box: 'box', ellipse: 'ellipse', label: 'label', line: 'horizontalLine', image: 'image', hotspot: 'hotspot' };

type Point = { x: number; y: number };

type Gesture =
  | { kind: 'pan'; sx: number; sy: number; px: number; py: number }
  | { kind: 'move'; sx: number; sy: number; start: Point; ids: Id[]; moveIds: Set<Id>; startRect: Rect; started: boolean; alt: boolean; env?: ReturnType<typeof snapEnv>; clickToggle?: Id; deselectOthers?: Id }
  | { kind: 'marquee'; start: Point; additive: boolean; base: Id[] }
  | { kind: 'resize'; handle: ResizeHandle; start: Point; bounds: Rect; abs: Map<Id, { rect: Rect; key: ContainerKey }>; selected: Id[]; env: ReturnType<typeof snapEnv> }
  | { kind: 'rotate'; id: Id; center: Point; startAngle: number; startRotation: number; rect: Rect }
  | { kind: 'draw'; type: WidgetType; start: Point; sx: number; sy: number }
  | { kind: 'connector'; fromId: Id; anchor: Point | null; start: Point };

function anchorTowards(r: Rect, p: Point): Point {
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  const dx = (p.x - cx) / Math.max(1, r.width);
  const dy = (p.y - cy) / Math.max(1, r.height);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? { x: 1, y: 0.5 } : { x: 0, y: 0.5 };
  return dy > 0 ? { x: 0.5, y: 1 } : { x: 0.5, y: 0 };
}

export function Canvas() {
  useT();
  const rootRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ dist: number; zoom: number; mid: Point } | null>(null);
  const [space, setSpace] = useState(false);
  const [panning, setPanning] = useState(false);
  const dref = useViewport((s) => s.diagram);
  const container = useViewport((s) => s.container);
  const viewId = useViewport((s) => s.viewId);
  const zoom = useViewport((s) => s.zoom);
  const panX = useViewport((s) => s.panX);
  const panY = useViewport((s) => s.panY);
  const tool = useUi((s) => s.tool);
  const showGrid = useUi((s) => s.showGrid);
  const showRulers = useUi((s) => s.showRulers);
  const gridSize = useDocStore((s) => s.project?.settings.gridSize ?? 10);
  const readOnly = useDocStore((s) => s.readOnly);
  const pageStyle = useDocStore((s) => (s.project && dref?.kind === 'page' ? s.project.pages[dref.id]?.style : undefined));
  const exists = useDocStore((s) => !!(s.project && dref && getDiagram(s.project, dref)));
  const onCommentClick = useCommentClick();

  // Keep the edit container valid (e.g. after undo removed the panel state).
  const containerValid = useDocStore((s) => {
    if (!s.project || !dref) return true;
    const d = getDiagram(s.project, dref);
    return !d || containerExists(d, container);
  });
  useEffect(() => {
    if (!containerValid) useViewport.setState({ container: { kind: 'root' } });
  }, [containerValid]);

  // Canvas size
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const update = () => useViewport.setState({ canvasWidth: el.clientWidth || 800, canvasHeight: el.clientHeight || 600 });
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Space-to-pan
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isTyping(e.target)) {
        if (!space) setSpace(true);
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpace(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [space]);

  // Wheel: pan, ctrl/cmd + wheel (and trackpad pinch) zooms around the cursor.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const v = useViewport.getState();
        const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
        setZoom(v.zoom * factor, { x: e.clientX - r.left, y: e.clientY - r.top });
      } else {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        const k = e.deltaMode === 1 ? 16 : 1;
        useViewport.setState((s) => ({ panX: s.panX - dx * k, panY: s.panY - dy * k }));
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const local = useCallback((e: { clientX: number; clientY: number }): Point => {
    const r = rootRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }, []);
  const toDiagramPt = useCallback(
    (e: { clientX: number; clientY: number }): Point => {
      const p = local(e);
      const v = useViewport.getState();
      return { x: (p.x - v.panX) / v.zoom, y: (p.y - v.panY) / v.zoom };
    },
    [local],
  );

  const targetWidget = (el: EventTarget | null, d: Diagram): Id | null => {
    const node = (el as HTMLElement | null)?.closest?.('[data-wid]') as HTMLElement | null;
    const id = node?.getAttribute('data-wid');
    if (!id || !d.widgets[id]) return null;
    return selectableAncestor(d, id, useViewport.getState().container);
  };

  const finishGesture = useCallback(() => {
    gesture.current = null;
    setPanning(false);
    resetTransient();
  }, []);

  // ------------------------------------------------------------------ pointer move / up
  const onMove = useCallback(
    (e: PointerEvent) => {
      if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, local(e));
      if (pinch.current && pointers.current.size >= 2) {
        const [a, b] = [...pointers.current.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        setZoom(pinch.current.zoom * (dist / Math.max(1, pinch.current.dist)), pinch.current.mid);
        return;
      }
      const g = gesture.current;
      const project = useDocStore.getState().project;
      const d = currentDiagram();
      if (!g || !project || !d) return;
      const v = useViewport.getState();
      const p = toDiagramPt(e);
      switch (g.kind) {
        case 'pan':
          useViewport.setState({ panX: g.px + e.clientX - g.sx, panY: g.py + e.clientY - g.sy });
          break;
        case 'move': {
          if (!g.started) {
            if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 3) return;
            g.started = true;
            if (g.alt) {
              // Alt-drag duplicates the selection in place and drags the copy.
              const data = copySelectionData();
              if (data) {
                const ids = pasteClipboardData(data, data.origin, t('Duplicate'));
                g.ids = ids;
                g.moveIds = movingSet(d.id === currentDiagram()?.id ? currentDiagram()! : d, ids);
              }
            }
            const dd = currentDiagram()!;
            g.env = snapEnv(project, dd, useViewport.getState().container, g.moveIds, v.viewId, v.zoom, { widgets: project.settings.snapToWidgets !== false && !e.ctrlKey, guides: project.settings.snapToGuides !== false, grid: !!project.settings.snapToGrid });
            useTransient.setState({ moveIds: g.moveIds });
          }
          let dx = p.x - g.start.x;
          let dy = p.y - g.start.y;
          if (e.shiftKey) {
            if (Math.abs(dx) > Math.abs(dy)) dy = 0;
            else dx = 0;
          }
          let lines: ReturnType<typeof snapMove>['lines'] = [];
          if (g.env && !e.ctrlKey && !e.metaKey) {
            const s = snapMove({ ...g.startRect, x: g.startRect.x + dx, y: g.startRect.y + dy }, g.env);
            dx += s.dx;
            dy += s.dy;
            lines = s.lines;
          }
          dx = Math.round(dx);
          dy = Math.round(dy);
          const moved = { ...g.startRect, x: g.startRect.x + dx, y: g.startRect.y + dy };
          useTransient.setState({ dx, dy, snapLines: lines, measures: g.env ? spacingMeasures(moved, g.env.targets) : [] });
          break;
        }
        case 'marquee': {
          const r = normalizeRect(g.start, p);
          useTransient.setState({ marquee: r });
          const key = v.container;
          const hits = containerWidgets(d, key)
            .filter((w) => !w.locked && (!w.hidden || useUi.getState().showHidden))
            .filter((w) => {
              const wr = viewRect(project, d, w.id, v.viewId);
              return e.altKey ? rectContains(r, wr) : rectsIntersect(r, wr);
            })
            .map((w) => w.id);
          select(g.additive ? [...new Set([...g.base, ...hits])] : hits);
          break;
        }
        case 'resize': {
          const dx = p.x - g.start.x;
          const dy = p.y - g.start.y;
          const single = g.selected.length === 1 ? d.widgets[g.selected[0]!] : undefined;
          const keepRatio = e.shiftKey || !!(single?.props.lockAspect as boolean | undefined) || single?.type === 'group' && e.shiftKey;
          let nb = resizeRect(g.bounds, g.handle, dx, dy, { keepRatio, fromCenter: e.altKey, min: 1 });
          let lines: ReturnType<typeof snapMove>['lines'] = [];
          if (!keepRatio && !e.altKey && !e.ctrlKey && !e.metaKey) {
            const edges = { x: [] as Array<'start' | 'end'>, y: [] as Array<'start' | 'end'> };
            if (g.handle.includes('w')) edges.x.push('start');
            if (g.handle.includes('e')) edges.x.push('end');
            if (g.handle.includes('n')) edges.y.push('start');
            if (g.handle.includes('s')) edges.y.push('end');
            const s = snapEdges(nb, g.env, edges);
            nb = resizeRect(g.bounds, g.handle, dx + s.dx, dy + s.dy, { min: 1 });
            lines = s.lines;
          }
          const rects: Record<Id, Rect & { rotation?: number }> = {};
          for (const [id, { rect, key }] of g.abs) {
            const sr = g.selected.length === 1 && id === g.selected[0] ? nb : scaleRectInto(rect, g.bounds, nb);
            const off = containerOffset(d, key);
            const w = d.widgets[id];
            rects[id] = { x: sr.x - off.x, y: sr.y - off.y, width: sr.width, height: sr.height, rotation: w?.rotation };
          }
          useTransient.setState({ rects, snapLines: lines });
          break;
        }
        case 'rotate': {
          const ang = (Math.atan2(p.y - g.center.y, p.x - g.center.x) * 180) / Math.PI;
          let rot = g.startRotation + ang - g.startAngle;
          rot = ((rot % 360) + 360) % 360;
          if (e.shiftKey) rot = Math.round(rot / 15) * 15;
          else rot = Math.round(rot);
          useTransient.setState({ rects: { [g.id]: { ...g.rect, rotation: rot % 360 } } });
          break;
        }
        case 'draw': {
          let r = normalizeRect(g.start, p);
          if (e.shiftKey) {
            const s = Math.max(r.width, r.height);
            r = { x: p.x < g.start.x ? g.start.x - s : g.start.x, y: p.y < g.start.y ? g.start.y - s : g.start.y, width: s, height: s };
          }
          useTransient.setState({ drawRect: r });
          break;
        }
        case 'connector': {
          const el = document.elementFromPoint?.(e.clientX, e.clientY) ?? null;
          const target = targetWidget(el, d);
          useTransient.setState({ connector: { from: g.start, to: p, targetId: target && target !== g.fromId ? target : null } });
          break;
        }
      }
    },
    [local, toDiagramPt],
  );

  const onUp = useCallback(
    (e: PointerEvent) => {
      pointers.current.delete(e.pointerId);
      if (pinch.current) {
        if (pointers.current.size < 2) pinch.current = null;
        return;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const g = gesture.current;
      const project = useDocStore.getState().project;
      const d = currentDiagram();
      const tr = useTransient.getState();
      if (!g || !project || !d) return finishGesture();
      const v = useViewport.getState();
      switch (g.kind) {
        case 'move': {
          if (g.started && (tr.dx || tr.dy)) moveSelectionBy(tr.dx, tr.dy, g.ids);
          else if (!g.started && g.deselectOthers) select([g.deselectOthers]);
          break;
        }
        case 'resize': {
          const rects = tr.rects;
          if (Object.keys(rects).length) {
            applyToDiagram(t('Resize'), (dd) => {
              const ids = v.viewId ? Object.keys(rects) : g.selected;
              for (const id of ids) {
                const r = rects[id];
                if (r) patchWidget(dd as Diagram, id, { x: r.x, y: r.y, width: r.width, height: r.height }, v.viewId);
              }
            });
          }
          break;
        }
        case 'rotate': {
          const r = tr.rects[g.id];
          if (r && r.rotation !== undefined) applyToDiagram(t('Rotate'), (dd) => patchWidget(dd as Diagram, g.id, { rotation: r.rotation }, v.viewId));
          break;
        }
        case 'draw': {
          const r = tr.drawRect;
          let type = g.type;
          let init: Record<string, unknown> = {};
          if (r && (r.width > 3 || r.height > 3)) {
            if (type === 'horizontalLine') {
              const p = toDiagramPt(e);
              const vertical = Math.abs(p.y - g.start.y) > Math.abs(p.x - g.start.x);
              type = vertical ? 'verticalLine' : 'horizontalLine';
              init = vertical ? { width: 1, height: Math.max(2, Math.round(r.height)) } : { width: Math.max(2, Math.round(r.width)), height: 1 };
              insertWidget(type, vertical ? { x: Math.round(g.start.x), y: Math.round(r.y) } : { x: Math.round(r.x), y: Math.round(g.start.y) }, init);
            } else insertWidget(type, { x: Math.round(r.x), y: Math.round(r.y) }, { width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) });
          } else {
            const def = getWidgetDefinition(type);
            insertWidget(type, { x: Math.round(g.start.x), y: Math.round(g.start.y) }, { width: def.width, height: def.height });
          }
          if (!e.shiftKey) setTool('select');
          break;
        }
        case 'connector': {
          const c = tr.connector;
          if (c && Math.hypot(c.to.x - c.from.x, c.to.y - c.from.y) > 4) {
            const fromRect = viewRect(project, d, g.fromId, v.viewId);
            const toRect = c.targetId ? viewRect(project, d, c.targetId, v.viewId) : null;
            const from: ConnectorEnd = { widgetId: g.fromId, anchor: g.anchor ?? anchorTowards(fromRect, toRect ? { x: toRect.x + toRect.width / 2, y: toRect.y + toRect.height / 2 } : c.to), arrow: 'none' };
            const to: ConnectorEnd = c.targetId ? { widgetId: c.targetId, anchor: anchorTowards(toRect!, { x: fromRect.x + fromRect.width / 2, y: fromRect.y + fromRect.height / 2 }), arrow: 'arrow' } : { point: { x: 0, y: 0 }, arrow: 'arrow' };
            let newId: Id | null = null;
            const key = v.container;
            applyToDiagram(t('Add Connector'), (dd) => {
              const off = containerOffset(dd as Diagram, key);
              const x = Math.min(c.from.x, c.to.x) - off.x;
              const y = Math.min(c.from.y, c.to.y) - off.y;
              if (!c.targetId) to.point = { x: c.to.x - off.x - x, y: c.to.y - off.y - y };
              const w = insertNewWidget(dd as Diagram, 'connector', x, y, key, { props: { lineStyle: 'elbow', from, to }, width: Math.max(1, Math.abs(c.to.x - c.from.x)), height: Math.max(1, Math.abs(c.to.y - c.from.y)), text: '' });
              newId = w.id;
            });
            if (newId) select([newId]);
          }
          break;
        }
      }
      finishGesture();
    },
    [finishGesture, onMove, toDiagramPt],
  );

  const startGesture = (g: Gesture) => {
    gesture.current = g;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // ------------------------------------------------------------------ pointer down
  const onPointerDown = (e: React.PointerEvent) => {
    const project = useDocStore.getState().project;
    const d = currentDiagram();
    if (!project || !d) return;
    if ((e.target as HTMLElement).closest('.pe-canvas-ui, .pe-text-editor, .pe-comment-composer, .pe-comment-pin')) return;
    pointers.current.set(e.pointerId, local(e));
    if (e.pointerType === 'touch' && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = null;
      resetTransient();
      pinch.current = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: useViewport.getState().zoom, mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 } };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      return;
    }
    const v = useViewport.getState();
    const ui = useUi.getState();
    if (ui.textEdit) return;
    // Pan: middle button, space, pan tool
    if (e.button === 1 || space || ui.tool === 'pan') {
      e.preventDefault();
      setPanning(true);
      return startGesture({ kind: 'pan', sx: e.clientX, sy: e.clientY, px: v.panX, py: v.panY });
    }
    if (e.button !== 0) return;
    const p = toDiagramPt(e);
    if (ui.tool === 'comment') {
      onCommentClick(p, targetWidget(e.target, d));
      return;
    }
    if (readOnly) {
      const id = targetWidget(e.target, d);
      select(id ? [id] : []);
      return;
    }
    const target = e.target as HTMLElement;
    // Resize / rotate handles
    const handle = target.closest('[data-handle]')?.getAttribute('data-handle') as ResizeHandle | null;
    if (handle) {
      e.stopPropagation();
      const selected = getSelection().filter((id) => d.widgets[id] && !d.widgets[id]!.locked);
      if (!selected.length) return;
      const abs = new Map<Id, { rect: Rect; key: ContainerKey }>();
      for (const id of selected) {
        abs.set(id, { rect: viewRect(project, d, id, v.viewId), key: containerOf(d, id) });
        if (d.widgets[id]!.type === 'group')
          for (const c of descendants(d, id)) {
            const k = containerOf(d, c);
            if (!isRelativeContainer(k)) abs.set(c, { rect: viewRect(project, d, c, v.viewId), key: k });
          }
      }
      const bounds = boundsOfRects(selected.map((id) => abs.get(id)!.rect));
      const env = snapEnv(project, d, v.container, new Set(abs.keys()), v.viewId, v.zoom, { widgets: project.settings.snapToWidgets !== false, guides: project.settings.snapToGuides !== false, grid: !!project.settings.snapToGrid });
      return startGesture({ kind: 'resize', handle, start: p, bounds, abs, selected, env });
    }
    if (target.closest('[data-rotate]')) {
      e.stopPropagation();
      const id = getSelection()[0];
      if (!id || !d.widgets[id] || d.widgets[id]!.locked) return;
      const r = viewRect(project, d, id, v.viewId);
      const off = containerOffset(d, containerOf(d, id));
      const center = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      return startGesture({ kind: 'rotate', id, center, startAngle: (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI, startRotation: d.widgets[id]!.rotation || 0, rect: { x: r.x - off.x, y: r.y - off.y, width: r.width, height: r.height } });
    }
    const conn = target.closest('[data-conn]')?.getAttribute('data-conn');
    if (conn) {
      e.stopPropagation();
      const [wid, ax, ay] = conn.split('|');
      const r = viewRect(project, d, wid!, v.viewId);
      const anchor = { x: Number(ax), y: Number(ay) };
      const start = { x: r.x + r.width * anchor.x, y: r.y + r.height * anchor.y };
      return startGesture({ kind: 'connector', fromId: wid!, anchor, start });
    }
    // Guides
    const guideEl = target.closest('[data-guide]');
    if (guideEl) return; // handled by the overlay
    const toolType = TOOL_WIDGET[ui.tool];
    if (toolType) {
      e.preventDefault();
      return startGesture({ kind: 'draw', type: toolType, start: { x: Math.round(p.x), y: Math.round(p.y) }, sx: e.clientX, sy: e.clientY });
    }
    const hit = targetWidget(e.target, d);
    if (ui.tool === 'connect') {
      if (hit) {
        const r = viewRect(project, d, hit, v.viewId);
        return startGesture({ kind: 'connector', fromId: hit, anchor: null, start: { x: r.x + r.width / 2, y: r.y + r.height / 2 } });
      }
      return;
    }
    if (hit) {
      const sel = getSelection();
      let deselectOthers: Id | undefined;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        toggleSelect(hit);
        if (!getSelection().includes(hit)) return;
      } else if (!sel.includes(hit)) select([hit]);
      else if (sel.length > 1) deselectOthers = hit;
      const ids = getSelection().filter((id) => d.widgets[id] && !d.widgets[id]!.locked);
      if (!ids.length) return;
      const rects = ids.map((id) => viewRect(project, d, id, v.viewId));
      return startGesture({ kind: 'move', sx: e.clientX, sy: e.clientY, start: p, ids, moveIds: movingSet(d, ids), startRect: boundsOfRects(rects), started: false, alt: e.altKey, deselectOthers });
    }
    // Empty canvas: marquee
    const base = e.shiftKey || e.ctrlKey || e.metaKey ? getSelection() : [];
    if (!base.length) clearSelection();
    startGesture({ kind: 'marquee', start: p, additive: !!base.length, base });
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const project = useDocStore.getState().project;
    const d = currentDiagram();
    if (!project || !d || readOnly) return;
    if ((e.target as HTMLElement).closest('.pe-canvas-ui, .pe-text-editor')) return;
    const node = (e.target as HTMLElement).closest('[data-wid]') as HTMLElement | null;
    const rawId = node?.getAttribute('data-wid') ?? null;
    const id = rawId ? selectableAncestor(d, rawId, useViewport.getState().container) : null;
    if (!id) {
      exitContainer();
      return;
    }
    const w = d.widgets[id]!;
    if (w.type === 'group') {
      enterContainer({ kind: 'group', groupId: id });
      const inner = rawId && rawId !== id ? selectableAncestor(d, rawId, { kind: 'group', groupId: id }) : null;
      if (inner) select([inner]);
      return;
    }
    if (w.type === 'dynamicPanel') return editPanelState(id);
    if (w.type === 'repeater') return enterContainer({ kind: 'repeater', repeaterId: id });
    if (w.type === 'masterInstance') {
      if (w.props.masterId) openMaster(w.props.masterId);
      return;
    }
    if (w.type === 'image') {
      pickFile('image/*').then((f) => f && replaceImage(id, f));
      return;
    }
    if (getWidgetDefinition(w.type).hasText || w.type === 'connector') {
      select([id]);
      useUi.setState({ textEdit: { widgetId: id } });
    }
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const d = currentDiagram();
    if (!d) return;
    const id = targetWidget(e.target, d);
    if (id && !getSelection().includes(id)) select([id]);
    const p = toDiagramPt(e);
    showContextMenu(e.clientX, e.clientY, id ? widgetMenu() : canvasMenu(p));
  };

  const onHover = (e: React.PointerEvent) => {
    if (gesture.current) return;
    const d = currentDiagram();
    if (!d) return;
    const node = (e.target as HTMLElement).closest?.('[data-wid]') as HTMLElement | null;
    const id = node ? selectableAncestor(d, node.getAttribute('data-wid')!, useViewport.getState().container) : null;
    if (!(e.target as HTMLElement).closest?.('[data-conn]')) setHover(id);
  };

  // ------------------------------------------------------------------ drag & drop from panels / desktop
  const onDragOver = (e: React.DragEvent) => {
    const types = Array.from(e.dataTransfer.types ?? []);
    if (types.some((t) => t.startsWith('application/x-prototyle') || t === 'Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const p = toDiagramPt(e);
    const dt = e.dataTransfer;
    const widgetType = dt.getData(DRAG_TYPES.widget);
    const icon = dt.getData(DRAG_TYPES.icon);
    const lib = dt.getData(DRAG_TYPES.libraryItem);
    const master = dt.getData(DRAG_TYPES.master);
    if (icon) {
      insertWidget('icon', { x: Math.round(p.x - 12), y: Math.round(p.y - 12) }, { props: { icon } });
    } else if (widgetType) {
      const def = getWidgetDefinition(widgetType as WidgetType);
      insertWidget(widgetType as WidgetType, { x: Math.round(p.x - def.width / 2), y: Math.round(p.y - def.height / 2) });
    } else if (lib) {
      const [libId, itemId] = lib.split('|');
      const item = useDocStore.getState().project?.libraries.find((l) => l.id === libId)?.items.find((i) => i.id === itemId);
      if (item) insertLibraryItem(item, { x: Math.round(p.x - item.width / 2), y: Math.round(p.y - item.height / 2) });
    } else if (master) {
      const m = useDocStore.getState().project?.masters[master];
      if (m) insertMasterInstance(master, { x: Math.round(p.x - (m.width || 0) / 2), y: Math.round(p.y - (m.height || 0) / 2) });
    } else if (dt.files?.length) {
      for (const f of Array.from(dt.files)) if (f.type.startsWith('image/')) await insertImageFile(f, p, f.name);
    }
  };

  if (!dref || !exists) return <div className="pe-canvas-wrap pe-canvas-empty">{t('No page open')}</div>;

  const grid = gridSize * zoom;
  const pageW = pageStyle?.width;
  const pageH = pageStyle?.height;
  return (
    <div className={clsx('pe-canvas-wrap', showRulers && 'pe-with-rulers')}>
      {showRulers && <Rulers />}
      <div
        ref={rootRef}
        className={clsx('pe-canvas', `pe-tool-${tool}`, (space || panning) && 'pe-panning', readOnly && 'pe-readonly')}
        data-testid="canvas"
        style={{
          top: showRulers ? RULER : 0,
          left: showRulers ? RULER : 0,
          backgroundImage: showGrid && grid >= 4 ? `radial-gradient(circle, var(--pe-grid) 1px, transparent 1.2px)` : undefined,
          backgroundSize: showGrid ? `${grid}px ${grid}px` : undefined,
          backgroundPosition: showGrid ? `${panX - grid / 2}px ${panY - grid / 2}px` : undefined,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onHover}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onAuxClick={(e) => e.button === 1 && e.preventDefault()}
      >
        <div className="pe-world" style={{ transform: `translate(${panX}px, ${panY}px) scale(${zoom})` }}>
          {dref.kind === 'page' && (
            <div
              className="pe-page-bg"
              style={{
                width: pageW ?? 100000,
                height: pageH ?? 100000,
                background: pageStyle?.background.type === 'solid' ? pageStyle.background.color : undefined,
              }}
            />
          )}
          {dref.kind === 'page' && pageW ? <div className="pe-page-bounds" style={{ width: pageW, height: pageH ?? 0 }} /> : null}
          <DiagramLayer dref={dref} viewId={viewId} container={container} />
          <TextEditor />
        </div>
        <Overlay />
        <CollabCanvasLayer />
      </div>
      <Breadcrumb />
    </div>
  );
}

function boundsOfRects(rects: Rect[]): Rect {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.width);
    y2 = Math.max(y2, r.y + r.height);
  }
  return rects.length ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : { x: 0, y: 0, width: 0, height: 0 };
}

/** Ids whose DOM must move with a drag: the widgets plus flattened group descendants. */
function movingSet(d: Diagram, ids: Id[]): Set<Id> {
  const out = new Set<Id>();
  for (const id of ids) {
    out.add(id);
    if (d.widgets[id]?.type === 'group') for (const c of descendants(d, id)) if (containerOf(d, c).kind === 'group') out.add(c);
  }
  return out;
}

function snapEdges(r: Rect, env: ReturnType<typeof snapEnv>, edges: { x: Array<'start' | 'end'>; y: Array<'start' | 'end'> }) {
  // Re-use computeSnap through snapMove semantics with restricted edges.
  const res = { dx: 0, dy: 0, lines: [] as ReturnType<typeof snapMove>['lines'] };
  const s = snapMoveEdges(r, env, edges);
  res.dx = s.dx;
  res.dy = s.dy;
  res.lines = s.lines;
  return res;
}

function snapMoveEdges(r: Rect, env: ReturnType<typeof snapEnv>, edges: { x: Array<'start' | 'end'>; y: Array<'start' | 'end'> }) {
  return computeSnap({ moving: r, targets: env.targets, guides: env.guides, grid: env.grid, threshold: env.threshold, edges });
}

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

/** Open the OS file picker. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}
