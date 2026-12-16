import {
  evaluateTemplateText,
  exprObject,
  projectViews,
  resolveWidgetForView,
  type AdaptiveView,
  type Diagram,
  type Master,
  type Page,
  type Project,
  type Value,
  type Widget,
} from '@prototyle/core';
import { applyCss, fillToCss } from '../style';
import { makeAssetResolver } from './assets';
import { initRepeaterState, itemObject, itemPosition, layoutExtent, pagedRows, repeaterItemSize, repeaterLayout } from './repeater';
import type { RenderContext, RenderMode } from './types';
import { renderWidgetContent } from './widgets';

export interface StaticRenderOptions {
  viewId?: string | null;
  mode?: 'editor' | 'export';
  /** Active state per dynamic panel id (overrides `activeStateId`). */
  panelStates?: Record<string, string>;
  /** Map image sources (asset ids are resolved from the project otherwise). */
  assetUrl?: (src: string) => string;
  /** Render hidden widgets (dimmed) instead of skipping them. */
  showHidden?: boolean;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MAX_MASTER_DEPTH = 8;

export function isPage(d: Diagram): d is Page {
  return (d as Page).style !== undefined && ((d as Page).kind === 'page' || (d as Page).kind === 'folder');
}

export function isMaster(d: Diagram): d is Master {
  return (d as Master).behavior !== undefined;
}

/** Views that apply to a diagram (pages may restrict them). */
export function viewsFor(project: Project, diagram: Diagram): AdaptiveView[] {
  return isPage(diagram) ? projectViews(project, diagram.id) : project.adaptiveViews ?? [];
}

/** Active state id of a dynamic panel. */
export function activeStateOf(w: Widget, override?: string): string | undefined {
  const states = w.props.states ?? [];
  if (override && states.some((s) => s.id === override)) return override;
  if (w.props.activeStateId && states.some((s) => s.id === w.props.activeStateId)) return w.props.activeStateId;
  return states[0]?.id;
}

/** Item context resolver used for `[[Item.Column]]` substitutions in static renders. */
function itemTextResolver(project: Project, item: Value | null, repeater: Value | null) {
  const vars = new Map((project.variables ?? []).map((v) => [v.name, v.defaultValue]));
  return (text: string): string => {
    if (!text || !text.includes('[[')) return text;
    return evaluateTemplateText(text, {
      resolve: (name) => {
        if (name === 'Item' || name === 'TargetItem') return item ?? undefined;
        if (name === 'Repeater') return repeater ?? undefined;
        if (name === 'Now') return new Date();
        if (name === 'GenDate') return new Date(project.updatedAt || Date.now());
        if (vars.has(name)) return vars.get(name);
        return undefined;
      },
    });
  };
}

interface Walk {
  project: Project;
  mode: RenderMode;
  viewId: string | null;
  panelStates: Record<string, string>;
  assetUrl: (src: string) => string;
  showHidden: boolean;
  depth: number;
}

function contextFor(walk: Walk, diagram: Diagram, textOf: (w: Widget) => string): RenderContext {
  return { project: walk.project, diagram, mode: walk.mode, viewId: walk.viewId, assetUrl: walk.assetUrl, text: textOf };
}

/** Extent of a repeater as rendered (fit to content uses the item layout). */
export function repeaterRenderedSize(diagram: Diagram, w: Widget): { width: number; height: number } {
  const layout = repeaterLayout(w);
  if (!layout.fitToContent) return { width: w.width, height: w.height };
  const state = initRepeaterState(w);
  const count = pagedRows(state, state.rows).length;
  const ext = layoutExtent(layout, count, repeaterItemSize(diagram, w));
  return { width: Math.max(1, ext.width), height: Math.max(1, ext.height) };
}

function renderIds(ids: string[], diagram: Diagram, walk: Walk, parent: HTMLElement, origin: { x: number; y: number }, text: (w: Widget) => string, overrides?: Record<string, { text?: string }>): void {
  const views = viewsFor(walk.project, diagram);
  for (const id of ids) {
    const src = diagram.widgets[id];
    if (!src) continue;
    const w = resolveWidgetForView(src, views, walk.viewId);
    if (w.hidden && !walk.showHidden) continue;
    const textOf = (x: Widget) => {
      const o = overrides?.[x.id]?.text;
      return text(o !== undefined ? { ...x, text: o } : x);
    };
    const ctx = contextFor(walk, diagram, textOf);
    const el = document.createElement('div');
    el.setAttribute('data-widget-id', w.id);
    applyCss(el, { position: 'absolute', left: `${w.x - origin.x}px`, top: `${w.y - origin.y}px`, width: `${w.width}px`, height: `${w.height}px`, transform: w.rotation ? `rotate(${w.rotation}deg)` : '', transformOrigin: 'center center' });
    if (w.hidden) el.style.opacity = '0.35';
    const content = renderWidgetContent(w, ctx);
    content.style.position = 'absolute';
    content.style.left = '0';
    content.style.top = '0';
    el.appendChild(content);
    switch (w.type) {
      case 'group':
        renderIds(w.childIds ?? [], diagram, walk, el, { x: w.x, y: w.y }, text, overrides);
        break;
      case 'dynamicPanel': {
        const stateId = activeStateOf(w, walk.panelStates[w.id]);
        const state = (w.props.states ?? []).find((s) => s.id === stateId);
        const layer = document.createElement('div');
        applyCss(layer, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', overflow: w.props.fitToContent ? 'visible' : 'hidden', ...(state?.fill ? fillToCss(state.fill, { assetUrl: walk.assetUrl }) : {}) });
        el.appendChild(layer);
        if (state) {
          renderIds(state.childIds, diagram, walk, layer, { x: 0, y: 0 }, text, overrides);
          if (w.props.fitToContent) {
            let mw = 0;
            let mh = 0;
            for (const cid of state.childIds) {
              const c = diagram.widgets[cid];
              if (!c || c.hidden) continue;
              mw = Math.max(mw, c.x + c.width);
              mh = Math.max(mh, c.y + c.height);
            }
            el.style.width = content.style.width = `${Math.max(1, mw)}px`;
            el.style.height = content.style.height = `${Math.max(1, mh)}px`;
          }
        }
        break;
      }
      case 'repeater': {
        const layout = repeaterLayout(w);
        const size = repeaterItemSize(diagram, w);
        const state = initRepeaterState(w);
        const rows = pagedRows(state, state.rows);
        const repObj = exprObject({ itemCount: state.rows.length, visibleItemCount: rows.length, dataCount: state.rows.length, pageCount: 1, pageIndex: 1, name: w.name, x: w.x, y: w.y, width: w.width, height: w.height });
        const host = document.createElement('div');
        applyCss(host, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', overflow: layout.fitToContent ? 'visible' : 'hidden' });
        el.appendChild(host);
        rows.forEach((row, i) => {
          const pos = itemPosition(layout, i, size);
          const item = document.createElement('div');
          item.setAttribute('data-item-index', String(i));
          applyCss(item, { position: 'absolute', left: `${pos.x}px`, top: `${pos.y}px`, width: `${size.width}px`, height: `${size.height}px`, background: layout.backgroundAlternate && i % 2 === 1 ? layout.backgroundAlternate : '' });
          host.appendChild(item);
          const resolveText = itemTextResolver(walk.project, itemObject(row, i, rows.length), repObj);
          renderIds(w.props.itemChildIds ?? [], diagram, walk, item, { x: 0, y: 0 }, (x) => resolveText(text(x)), overrides);
        });
        if (layout.fitToContent) {
          const ext = layoutExtent(layout, rows.length, size);
          el.style.width = content.style.width = `${Math.max(1, ext.width)}px`;
          el.style.height = content.style.height = `${Math.max(1, ext.height)}px`;
        }
        break;
      }
      case 'masterInstance': {
        const master = w.props.masterId ? walk.project.masters[w.props.masterId] : undefined;
        if (master && walk.depth < MAX_MASTER_DEPTH) {
          if (master.behavior === 'lockToLocation') {
            el.style.left = `${-origin.x}px`;
            el.style.top = `${-origin.y}px`;
          }
          el.style.overflow = 'visible';
          const inner: Walk = { ...walk, depth: walk.depth + 1 };
          renderIds(master.rootIds, master, inner, el, { x: 0, y: 0 }, text, w.props.masterOverrides);
        }
        break;
      }
    }
    parent.appendChild(el);
  }
}

/**
 * Static render of a whole diagram: every widget absolutely positioned, groups flattened,
 * dynamic panels showing their active state, repeaters expanded per dataset row and master
 * instances rendering their master. Used for thumbnails, master previews and exports.
 */
export function renderDiagramStatic(project: Project, diagram: Diagram, opts: StaticRenderOptions = {}): HTMLElement {
  const walk: Walk = {
    project,
    mode: opts.mode ?? 'export',
    viewId: opts.viewId ?? null,
    panelStates: opts.panelStates ?? {},
    assetUrl: makeAssetResolver(project, opts.assetUrl),
    showHidden: !!opts.showHidden,
    depth: 0,
  };
  const b = diagramBounds(project, diagram, { viewId: walk.viewId });
  const page = isPage(diagram) ? diagram : null;
  const width = Math.max(1, b.x + b.width, page?.style.width ?? 0);
  const height = Math.max(1, b.y + b.height, page?.style.height ?? 0);
  const root = document.createElement('div');
  root.className = 'pty-static';
  root.setAttribute('data-diagram-id', diagram.id);
  applyCss(root, { position: 'relative', width: `${width}px`, height: `${height}px`, overflow: walk.mode === 'export' ? 'hidden' : 'visible', boxSizing: 'border-box' });
  if (page) applyCss(root, fillToCss(page.style.background, { assetUrl: walk.assetUrl }));
  const identity = (w: Widget) => w.text ?? '';
  renderIds(diagram.rootIds, diagram, walk, root, { x: 0, y: 0 }, identity);
  return root;
}

function widgetExtent(project: Project, diagram: Diagram, w: Widget, viewId: string | null, depth: number): Bounds | null {
  if (w.type === 'masterInstance') {
    const master = w.props.masterId ? project.masters[w.props.masterId] : undefined;
    if (master && depth < MAX_MASTER_DEPTH) {
      const inner = diagramBounds(project, master, { viewId }, depth + 1);
      if (master.behavior === 'lockToLocation') return inner.width || inner.height ? inner : null;
      return { x: w.x, y: w.y, width: Math.max(w.width, inner.x + inner.width), height: Math.max(w.height, inner.y + inner.height) };
    }
  }
  if (w.type === 'repeater') {
    const s = repeaterRenderedSize(diagram, w);
    return { x: w.x, y: w.y, width: s.width, height: s.height };
  }
  return { x: w.x, y: w.y, width: w.width, height: w.height };
}

/** Content bounds of a diagram (root widgets, view overrides applied, hidden widgets excluded). */
export function diagramBounds(project: Project, diagram: Diagram, opts: { viewId?: string | null; includeHidden?: boolean } = {}, depth = 0): Bounds {
  const views = viewsFor(project, diagram);
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const id of diagram.rootIds) {
    const src = diagram.widgets[id];
    if (!src) continue;
    const w = resolveWidgetForView(src, views, opts.viewId ?? null);
    if (w.hidden && !opts.includeHidden) continue;
    const r = widgetExtent(project, diagram, w, opts.viewId ?? null, depth);
    if (!r) continue;
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.width);
    y2 = Math.max(y2, r.y + r.height);
  }
  if (!Number.isFinite(x1)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}
