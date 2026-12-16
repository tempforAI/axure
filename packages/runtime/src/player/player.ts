import {
  evaluateCondition,
  evaluateTemplate,
  evaluateTemplateText,
  exprObject,
  firstPage,
  matchAdaptiveView,
  projectViews,
  resolveStyle,
  resolveWidgetForView,
  toBool,
  toNumber,
  type Action,
  type Animation,
  type Diagram,
  type EventName,
  type ExprContext,
  type ExprObject,
  type Interaction,
  type InteractionCase,
  type InteractionStyleKind,
  type LinkTarget,
  type Page,
  type Project,
  type Style,
  type TreeNode,
  type Value,
  type ValueSource,
  type Widget,
} from '@prototyle/core';
import { makeAssetResolver } from '../render/assets';
import { activeStateOf, diagramBounds, viewsFor } from '../render/diagram';
import { filteredRows, initRepeaterState, itemObject, itemPosition, layoutExtent, pageCount, pagedRows, repeaterItemSize, repeaterLayout, type RepeaterRow } from '../render/repeater';
import { CHANGE_EVENT, type ContentChange, type RenderContext } from '../render/types';
import { renderWidgetContent } from '../render/widgets';
import { safeFrameUrl, safeLinkUrl } from '../sanitize';
import { applyCss, fillToCss, styleToCss } from '../style';
import { easingOf, isAnimated, play, rotationTransform, visibilityFrames } from './animate';
import { STYLE_STATE_ORDER, type DragInfo, type Exec, type ItemRef, type ParentKind, type RtWidget, type Scope } from './types';

export interface PlayerOptions {
  project: Project;
  container: HTMLElement;
  pageId?: string;
  /** Adaptive view id, `'auto'` (pick by window width, the default) or null for the base view. */
  viewId?: string | 'auto' | null;
  /** Initial global variable values (override the project defaults). */
  variables?: Record<string, string>;
  onNavigate?(pageId: string): void;
  /** Called for external links and pages opened in another window. Without it the host window opens them. */
  onOpenUrl?(url: string, target: LinkTarget | 'close'): void;
  onStateChange?(): void;
  scale?: number;
  hostWindow?: Window;
}

export type PlayerEventName = 'navigate' | 'stateChange' | 'variableChange' | 'viewChange' | 'pageLoad' | 'error' | 'scaleChange';
type Listener = (...args: unknown[]) => void;

const USER_EVENTS = new Set<EventName>(['onClick', 'onDoubleClick', 'onContextMenu', 'onMouseDown', 'onMouseUp', 'onMouseEnter', 'onMouseLeave', 'onMouseMove', 'onLongPress', 'onKeyDown', 'onKeyUp', 'onDragStart', 'onDrag', 'onDragDrop', 'onSwipeLeft', 'onSwipeRight', 'onSwipeUp', 'onSwipeDown', 'onFocus', 'onBlur', 'onTextChange', 'onSelectionChange']);
const CHECKABLE = new Set(['checkbox', 'radioButton', 'toggle']);
const INPUT_TYPES = new Set(['textField', 'textArea', 'droplist', 'slider']);
const MAX_DEPTH = 40;
const MAX_MASTER_NESTING = 8;

let playerSeq = 0;

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function keyName(e: KeyboardEvent): string {
  const mods = [e.ctrlKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey && e.key.length > 1 ? 'Shift' : '', e.metaKey ? 'Meta' : ''].filter(Boolean);
  let k = e.key;
  if (k === ' ') k = 'Space';
  else if (k.length === 1) k = k.toUpperCase();
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(k)) return k === 'Control' ? 'Ctrl' : k;
  return [...mods, k].join('+');
}

/**
 * Interactive prototype runtime: renders a page with live DOM per widget and runs its
 * interactions (events → cases → actions).
 */
export class Player {
  readonly project: Project;
  readonly container: HTMLElement;
  readonly id = ++playerSeq;
  private opts: PlayerOptions;
  private win: Window;
  private doc: Document;
  private root: HTMLElement;
  private viewport: HTMLElement;
  private stage: HTMLElement;
  private pageEl: HTMLElement;
  private fixedLayer: HTMLElement;
  private vars: Record<string, string> = {};
  private history: string[] = [];
  private pageId = '';
  private viewSetting: string | 'auto' | null;
  private viewId: string | null = null;
  private scale: number;
  private all = new Set<RtWidget>();
  private pageScope!: Scope;
  private rootRts: RtWidget[] = [];
  private pageHandlers: Array<{ interactions: Interaction[]; scope: Scope; thisRt: RtWidget | null }> = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private intervals = new Set<ReturnType<typeof setInterval>>();
  private pageCleanup: Array<() => void> = [];
  private globalCleanup: Array<() => void> = [];
  private listeners = new Map<string, Set<Listener>>();
  private cursor = { x: 0, y: 0 };
  private lastKey = '';
  private genDate = new Date();
  private lightbox: { overlay: HTMLElement; rt: RtWidget } | null = null;
  private token = 0;
  private suppressClickUntil = 0;
  private changeQueued = false;
  private destroyed = false;
  private seq = 0;
  private assetUrl: (src: string) => string;
  private pageSize = { width: 0, height: 0 };

  constructor(opts: PlayerOptions) {
    this.opts = opts;
    this.project = opts.project;
    this.container = opts.container;
    this.doc = opts.container.ownerDocument;
    this.win = opts.hostWindow ?? this.doc.defaultView ?? window;
    this.scale = opts.scale && opts.scale > 0 ? opts.scale : 1;
    this.viewSetting = opts.viewId === undefined ? 'auto' : opts.viewId;
    this.assetUrl = makeAssetResolver(this.project);
    for (const v of this.project.variables ?? []) this.vars[v.name] = v.defaultValue ?? '';
    Object.assign(this.vars, opts.variables ?? {});

    this.root = this.el('div', 'pty-player', { position: 'relative', width: '100%', height: '100%', overflow: 'hidden' });
    this.viewport = this.el('div', 'pty-player-viewport', { position: 'absolute', inset: '0', overflow: 'auto' });
    this.stage = this.el('div', 'pty-player-stage', { position: 'relative' });
    this.pageEl = this.el('div', 'pty-page', { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0' });
    this.fixedLayer = this.el('div', 'pty-player-fixed', { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'hidden' });
    this.stage.appendChild(this.pageEl);
    this.viewport.appendChild(this.stage);
    this.root.append(this.viewport, this.fixedLayer);
    this.container.appendChild(this.root);
    this.wireGlobal();

    const start = (opts.pageId && this.project.pages[opts.pageId]?.kind === 'page' ? opts.pageId : undefined) ?? firstPage(this.project)?.id ?? Object.keys(this.project.pages)[0] ?? '';
    this.viewId = this.pickView();
    this.renderPage(start, false);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  get currentPageId(): string {
    return this.pageId;
  }

  get currentViewId(): string | null {
    return this.viewId;
  }

  get currentScale(): number {
    return this.scale;
  }

  /** Size of the current page content in prototype pixels. */
  get pageContentSize(): { width: number; height: number } {
    return { ...this.pageSize };
  }

  goToPage(pageId: string): void {
    const page = this.project.pages[pageId];
    if (!page || page.kind !== 'page' || this.destroyed) return;
    if (this.pageId) this.history.push(this.pageId);
    this.renderPage(pageId, true);
  }

  back(): void {
    const prev = this.history.pop();
    if (prev && this.project.pages[prev]) this.renderPage(prev, true);
  }

  reload(): void {
    this.renderPage(this.pageId, false);
  }

  setAdaptiveView(id: string | 'auto' | null): void {
    this.viewSetting = id;
    this.updateView();
  }

  setScale(scale: number): void {
    if (!(scale > 0)) return;
    this.scale = scale;
    this.layoutStage();
    this.layoutPinned();
    this.emit('scaleChange', scale);
  }

  getVariables(): Record<string, string> {
    return { ...this.vars };
  }

  setVariable(name: string, value: string): void {
    this.vars[name] = value;
    this.emit('variableChange', name, value);
  }

  on(event: PlayerEventName, cb: Listener): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(cb);
    return () => set!.delete(cb);
  }

  /** Root element of a widget on the current page (first instance), for hosts and tests. */
  widgetElement(widgetId: string): HTMLElement | null {
    for (const rt of this.all) if (rt.src.id === widgetId) return rt.el;
    return null;
  }

  /** Live state of a widget (first instance) on the current page. */
  widgetState(widgetId: string): Widget | null {
    for (const rt of this.all) if (rt.src.id === widgetId) return rt.w;
    return null;
  }

  /** Rows currently in a repeater's dataset (after runtime edits). */
  repeaterRows(widgetId: string): Array<Record<string, string>> {
    for (const rt of this.all) if (rt.src.id === widgetId && rt.rep) return rt.rep.state.rows.map((r) => ({ ...r.values }));
    return [];
  }

  /** Fire an event on a widget (or `'page'`) as if it happened; resolves when its actions finish. */
  async trigger(widgetId: string | 'page', event: EventName): Promise<void> {
    if (widgetId === 'page') return this.firePage(event, null);
    const rt = [...this.all].find((r) => r.src.id === widgetId);
    if (rt) await this.fire(rt, event, {});
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearPage();
    for (const c of this.globalCleanup) c();
    this.globalCleanup = [];
    this.root.remove();
    this.listeners.clear();
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private el(tag: string, className: string, css: Partial<CSSStyleDeclaration> = {}): HTMLElement {
    const e = this.doc.createElement(tag);
    if (className) e.className = className;
    applyCss(e, css);
    return e;
  }

  private emit(event: PlayerEventName, ...args: unknown[]): void {
    for (const cb of this.listeners.get(event) ?? []) {
      try {
        cb(...args);
      } catch (e) {
        console.error(e);
      }
    }
  }

  private changed(): void {
    if (this.changeQueued || this.destroyed) return;
    this.changeQueued = true;
    queueMicrotask(() => {
      this.changeQueued = false;
      if (this.destroyed) return;
      this.opts.onStateChange?.();
      this.emit('stateChange');
    });
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void, global = false, options?: AddEventListenerOptions): void {
    target.addEventListener(type, fn, options);
    (global ? this.globalCleanup : this.pageCleanup).push(() => target.removeEventListener(type, fn, options));
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this.timers.delete(t);
        resolve();
      }, Math.max(0, ms));
      this.timers.add(t);
    });
  }

  private get page(): Page | undefined {
    return this.project.pages[this.pageId];
  }

  private viewportWidth(): number {
    return this.viewport.clientWidth || this.container.clientWidth || this.win.innerWidth || 0;
  }

  private viewportHeight(): number {
    return this.viewport.clientHeight || this.container.clientHeight || this.win.innerHeight || 0;
  }

  private pickView(): string | null {
    if (this.viewSetting === 'auto') {
      const views = this.pageId ? projectViews(this.project, this.pageId) : this.project.adaptiveViews ?? [];
      return matchAdaptiveView(views, this.viewportWidth())?.id ?? null;
    }
    return this.viewSetting && this.project.adaptiveViews.some((v) => v.id === this.viewSetting) ? this.viewSetting : null;
  }

  // -------------------------------------------------------------------------
  // Page rendering
  // -------------------------------------------------------------------------

  private clearPage(): void {
    this.token++;
    for (const t of this.timers) clearTimeout(t);
    for (const t of this.intervals) clearInterval(t);
    this.timers.clear();
    this.intervals.clear();
    for (const c of this.pageCleanup) c();
    this.pageCleanup = [];
    for (const rt of this.all) if (rt.panelTimer) clearInterval(rt.panelTimer);
    this.all.clear();
    this.rootRts = [];
    this.pageHandlers = [];
    this.lightbox = null;
    this.pageEl.innerHTML = '';
    this.fixedLayer.innerHTML = '';
  }

  private renderPage(pageId: string, notify: boolean): void {
    const page = this.project.pages[pageId];
    this.clearPage();
    this.pageId = pageId;
    if (!page) return;
    this.viewId = this.pickView();
    this.pageScope = { byId: new Map(), parent: null, instance: null, item: null, diagram: page };
    this.pageHandlers.push({ interactions: page.interactions ?? [], scope: this.pageScope, thisRt: null });
    applyCss(this.viewport, fillToCss(page.style?.background, { assetUrl: this.assetUrl }));
    for (const id of page.rootIds) {
      const src = page.widgets[id];
      if (src) this.rootRts.push(this.build(src, page, this.pageScope, null, 'root', this.pageEl, null, null, 0));
    }
    this.layoutStage();
    this.layoutPinned();
    this.wirePage();
    if (notify) {
      this.opts.onNavigate?.(pageId);
      this.emit('navigate', pageId);
    }
    this.emit('pageLoad', pageId);
    const token = this.token;
    void (async () => {
      await this.firePage('onPageLoad', null);
      if (token !== this.token) return;
      for (const rt of [...this.all]) {
        if (token !== this.token) return;
        if (!rt.item) await this.fire(rt, 'onLoad', {});
      }
      for (const rt of [...this.all]) if (rt.rep && token === this.token) await this.fireItemLoads(rt);
    })();
  }

  private layoutStage(): void {
    const page = this.page;
    if (!page) return;
    const b = diagramBounds(this.project, page, { viewId: this.viewId });
    const width = Math.max(1, b.x + b.width, page.style?.width ?? 0);
    const height = Math.max(1, b.y + b.height, page.style?.height ?? 0);
    this.pageSize = { width, height };
    applyCss(this.pageEl, { width: `${width}px`, height: `${height}px`, transform: this.scale === 1 ? '' : `scale(${this.scale})` });
    applyCss(this.stage, { width: `${width * this.scale}px`, height: `${height * this.scale}px`, margin: page.style?.align === 'center' ? '0 auto' : '0' });
    if (this.lightbox) this.sizeOverlay(this.lightbox.overlay);
  }

  private originOf(rt: RtWidget): { x: number; y: number } {
    if (rt.parentKind === 'group' && rt.parent) return { x: rt.parent.w.x, y: rt.parent.w.y };
    return { x: 0, y: 0 };
  }

  private build(src: Widget, diagram: Diagram, scope: Scope, parent: RtWidget | null, parentKind: ParentKind, host: HTMLElement, item: ItemRef | null, instance: RtWidget | null, nesting: number): RtWidget {
    const base = resolveWidgetForView(src, viewsFor(this.project, diagram), this.viewId);
    const w = clone(base);
    const override = instance?.w.props.masterOverrides?.[src.id]?.text;
    if (override !== undefined) w.text = override;
    if (CHECKABLE.has(w.type)) w.selected = !!(w.selected || w.props.checked);
    const el = this.el('div', 'pty-w', { position: 'absolute', boxSizing: 'border-box' });
    el.setAttribute('data-widget-id', src.id);
    if (w.name) el.setAttribute('data-widget-name', w.name);
    // Groups and master instances only receive events through their children (no hit area in gaps).
    el.style.pointerEvents = w.type === 'group' || w.type === 'masterInstance' ? 'none' : 'auto';
    const rt: RtWidget = {
      key: `${src.id}#${++this.seq}`,
      src,
      w,
      diagram,
      scope,
      parent,
      parentKind,
      children: [],
      el,
      content: null,
      item,
      instance,
      hover: false,
      down: false,
      focused: false,
      error: false,
      mods: new Set(),
    };
    if (!scope.byId.has(src.id)) scope.byId.set(src.id, rt);
    this.all.add(rt);
    host.appendChild(el);
    this.renderContent(rt);
    this.position(rt);

    switch (w.type) {
      case 'group':
        for (const cid of w.childIds ?? []) {
          const c = diagram.widgets[cid];
          if (c) rt.children.push(this.build(c, diagram, scope, rt, 'group', el, item, instance, nesting));
        }
        break;
      case 'dynamicPanel':
        this.buildPanel(rt, nesting);
        break;
      case 'repeater':
        this.buildRepeater(rt, nesting);
        break;
      case 'masterInstance': {
        const master = w.props.masterId ? this.project.masters[w.props.masterId] : undefined;
        if (master && nesting < MAX_MASTER_NESTING) {
          const iscope: Scope = { byId: new Map(), parent: scope, instance: rt, item, diagram: master };
          rt.instanceScope = iscope;
          el.style.overflow = 'visible';
          for (const id of master.rootIds) {
            const c = master.widgets[id];
            if (c) rt.children.push(this.build(c, master, iscope, rt, 'master', el, item, rt, nesting + 1));
          }
          if (master.interactions?.length) this.pageHandlers.push({ interactions: master.interactions, scope: iscope, thisRt: rt });
          this.position(rt);
        }
        break;
      }
    }
    this.wire(rt);
    if (w.type === 'dynamicPanel' && w.props.pinToBrowser) this.pin(rt);
    return rt;
  }

  private buildPanel(rt: RtWidget, nesting: number): void {
    const w = rt.w;
    rt.stateEls = new Map();
    rt.activeState = activeStateOf(w);
    const clip = this.el('div', 'pty-panel-clip', { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', overflow: w.props.fitToContent ? 'visible' : 'hidden' });
    rt.el.appendChild(clip);
    const scroll = w.props.scrollbars ?? 'never';
    const overflow: Partial<CSSStyleDeclaration> =
      scroll === 'auto' ? { overflow: 'auto' } : scroll === 'always' ? { overflow: 'scroll' } : scroll === 'vertical' ? { overflowX: 'hidden', overflowY: 'auto' } : scroll === 'horizontal' ? { overflowX: 'auto', overflowY: 'hidden' } : { overflow: w.props.fitToContent ? 'visible' : 'hidden' };
    for (const state of w.props.states ?? []) {
      const sd = this.el('div', 'pty-panel-state', { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', display: state.id === rt.activeState ? '' : 'none', ...overflow, ...(state.fill ? fillToCss(state.fill, { assetUrl: this.assetUrl }) : {}) });
      sd.setAttribute('data-state-id', state.id);
      sd.setAttribute('data-state-name', state.name);
      clip.appendChild(sd);
      rt.stateEls.set(state.id, sd);
      for (const cid of state.childIds) {
        const c = rt.diagram.widgets[cid];
        if (c) rt.children.push(this.build(c, rt.diagram, rt.scope, rt, 'state', sd, rt.item, rt.instance, nesting));
      }
      if (scroll !== 'never') {
        this.listen(sd, 'scroll', () => {
          const prev = rt.lastScrollTop ?? 0;
          rt.lastScrollTop = sd.scrollTop;
          void this.fire(rt, 'onScroll', {});
          if (sd.scrollTop > prev) void this.fire(rt, 'onScrollDown', {});
          else if (sd.scrollTop < prev) void this.fire(rt, 'onScrollUp', {});
        });
      }
    }
    this.fitPanel(rt);
  }

  private fitPanel(rt: RtWidget): void {
    if (!rt.w.props.fitToContent) return;
    const state = rt.w.props.states?.find((s) => s.id === rt.activeState);
    let mw = 0;
    let mh = 0;
    for (const c of rt.children) {
      if (c.parentKind !== 'state' || c.w.hidden || !state?.childIds.includes(c.src.id)) continue;
      mw = Math.max(mw, c.w.x + c.w.width);
      mh = Math.max(mh, c.w.y + c.w.height);
    }
    rt.w.width = Math.max(1, mw);
    rt.w.height = Math.max(1, mh);
    this.position(rt);
    if (rt.content) applyCss(rt.content, { width: `${rt.w.width}px`, height: `${rt.w.height}px` });
  }

  // ------------------------------------------------------------------ repeaters

  private buildRepeater(rt: RtWidget, nesting: number): void {
    const host = this.el('div', 'pty-repeater-items', { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', overflow: repeaterLayout(rt.w).fitToContent ? 'visible' : 'hidden' });
    rt.el.appendChild(host);
    rt.rep = { state: initRepeaterState(rt.w), host, items: [], filtered: [] };
    this.renderItems(rt, nesting);
  }

  private repeaterObj(rt: RtWidget): ExprObject {
    const rep = rt.rep;
    const total = rep?.filtered.length ?? 0;
    return exprObject({
      ...this.widgetProps(rt),
      itemCount: rep?.state.rows.length ?? 0,
      dataCount: rep?.state.rows.length ?? 0,
      visibleItemCount: rep?.items.length ?? 0,
      pageCount: rep ? pageCount(rep.state, total) : 1,
      pageIndex: rep ? Math.max(1, Math.min(pageCount(rep.state, total), rep.state.currentPage)) : 1,
    });
  }

  private rulePasses(rule: string, row: RepeaterRow, index: number, total: number, rt: RtWidget, ex?: Exec): boolean {
    const tpl = rule.includes('[[') ? rule : `[[${rule}]]`;
    const itemObj = itemObject(row, index, total);
    const base: Exec = ex ?? { thisRt: rt, scope: rt.scope, item: null, token: this.token, depth: 0 };
    const v = evaluateTemplate(tpl, this.exprCtx({ ...base, itemOverride: itemObj, repeaterOverride: rt }), (e) => this.reportError(e));
    return toBool(v);
  }

  private renderItems(rt: RtWidget, nesting = 0): void {
    const rep = rt.rep!;
    for (const item of rep.items) {
      for (const r of item.rts) this.unregister(r);
      item.el.remove();
    }
    rep.items = [];
    rt.children = rt.children.filter((c) => c.parentKind !== 'item');
    const layout = repeaterLayout(rt.w);
    rep.filtered = filteredRows(rep.state, (rule, row, i, total) => this.rulePasses(rule, row, i, total, rt));
    const pages = pageCount(rep.state, rep.filtered.length);
    if (rep.state.currentPage > pages) rep.state.currentPage = pages;
    const rows = pagedRows(rep.state, rep.filtered);
    const size = repeaterItemSize(rt.diagram, rt.src);
    rows.forEach((row, i) => {
      const pos = itemPosition(layout, i, size);
      const el = this.el('div', 'pty-repeater-item', { position: 'absolute', left: `${pos.x}px`, top: `${pos.y}px`, width: `${size.width}px`, height: `${size.height}px`, background: layout.backgroundAlternate && i % 2 === 1 ? layout.backgroundAlternate : '' });
      el.setAttribute('data-item-index', String(i));
      rep.host.appendChild(el);
      const ref: ItemRef = { repeater: rt, row, index: i, total: rows.length };
      const scope: Scope = { byId: new Map(), parent: rt.scope, instance: rt.instance, item: ref, diagram: rt.diagram };
      const rts: RtWidget[] = [];
      for (const cid of rt.src.props.itemChildIds ?? []) {
        const c = rt.diagram.widgets[cid];
        if (!c) continue;
        const child = this.build(c, rt.diagram, scope, rt, 'item', el, ref, rt.instance, nesting);
        rts.push(child);
        rt.children.push(child);
      }
      rep.items.push({ el, scope, rts });
    });
    if (layout.fitToContent) {
      const ext = layoutExtent(layout, rows.length, size);
      rt.w.width = Math.max(1, ext.width);
      rt.w.height = Math.max(1, ext.height);
      this.position(rt);
      if (rt.content) applyCss(rt.content, { width: `${rt.w.width}px`, height: `${rt.w.height}px` });
    }
  }

  private async fireItemLoads(rt: RtWidget): Promise<void> {
    if (!rt.rep) return;
    const token = this.token;
    for (const item of [...rt.rep.items]) {
      if (token !== this.token) return;
      const ref = item.scope.item!;
      await this.fireOn(rt, 'onItemLoad', { thisRt: rt, scope: item.scope, item: ref, token, depth: 0 });
    }
  }

  private async refreshRepeater(rt: RtWidget): Promise<void> {
    const parentHeight = rt.w.height;
    this.renderItems(rt);
    if (rt.w.height !== parentHeight) this.afterResize(rt);
    await this.fireItemLoads(rt);
    this.changed();
  }

  private unregister(rt: RtWidget): void {
    rt.removed = true;
    if (rt.panelTimer) clearInterval(rt.panelTimer);
    this.all.delete(rt);
    for (const c of rt.children) this.unregister(c);
  }

  // ------------------------------------------------------------------ content & layout

  private styleStates(rt: RtWidget): InteractionStyleKind[] {
    const on: Record<InteractionStyleKind, boolean> = { mouseOver: rt.hover, mouseDown: rt.down, selected: rt.w.selected, focused: rt.focused, error: rt.error, disabled: rt.w.disabled, hint: false };
    return STYLE_STATE_ORDER.filter((k) => on[k]);
  }

  private styleOf(rt: RtWidget): Style {
    return resolveStyle(rt.w, this.project.styles ?? [], this.styleStates(rt));
  }

  private displayText(rt: RtWidget): string {
    const text = rt.w.text ?? '';
    if (!rt.item || !text.includes('[[')) return text;
    return evaluateTemplateText(text, this.exprCtx({ thisRt: rt, scope: rt.scope, item: rt.item, token: this.token, depth: 0 }), (e) => this.reportError(e));
  }

  private renderCtx(rt: RtWidget): RenderContext {
    return {
      project: this.project,
      diagram: rt.diagram,
      mode: 'player',
      viewId: this.viewId,
      text: () => this.displayText(rt),
      style: () => this.styleOf(rt),
      assetUrl: undefined,
      rectOf: (id) => {
        const target = this.resolveTargets(id, rt.scope)[0];
        return target ? this.pageRect(target) : null;
      },
    };
  }

  /** (Re)render the content box of a widget. Inputs that hold focus are updated in place. */
  private renderContent(rt: RtWidget): void {
    const old = rt.content;
    if (old && INPUT_TYPES.has(rt.w.type) && old.contains(this.doc.activeElement)) {
      this.updateInputInPlace(rt, old);
      return;
    }
    const content = renderWidgetContent(rt.w, this.renderCtx(rt));
    applyCss(content, { position: 'absolute', left: '0', top: '0' });
    if (rt.w.type === 'dynamicPanel' || rt.w.type === 'repeater' || rt.w.type === 'masterInstance' || rt.w.type === 'group') content.style.pointerEvents = 'none';
    if (old) rt.el.replaceChild(content, old);
    else rt.el.insertBefore(content, rt.el.firstChild);
    rt.content = content;
    this.wireContent(rt, content);
    const tooltip = rt.w.props.tooltip;
    if (tooltip) rt.el.title = tooltip;
    else rt.el.removeAttribute('title');
    rt.el.style.cursor = this.hasHandler(rt, 'onClick') && !rt.w.disabled ? 'pointer' : '';
  }

  private updateInputInPlace(rt: RtWidget, content: HTMLElement): void {
    const style = this.styleOf(rt);
    applyCss(content, styleToCss(style, rt.w, { assetUrl: this.assetUrl }));
    if (rt.w.type === 'textField' || rt.w.type === 'droplist') {
      content.style.flexDirection = 'row';
      content.style.alignItems = 'center';
    }
    if (rt.w.type === 'droplist') content.style.padding = '0';
    const input = content.querySelector('input,textarea,select') as HTMLInputElement | null;
    if (!input) return;
    if (rt.w.type === 'droplist') input.value = rt.w.props.selectedOption ?? '';
    else if (rt.w.type === 'slider') input.value = String(rt.w.props.value ?? 0);
    else if (input.value !== rt.w.text) input.value = rt.w.text;
    input.disabled = rt.w.disabled;
  }

  private refresh(rt: RtWidget): void {
    if (rt.removed) return;
    this.renderContent(rt);
  }

  private needsStyleRefresh(rt: RtWidget, kind: InteractionStyleKind): boolean {
    return !!rt.w.props.interactionStyles?.[kind];
  }

  private position(rt: RtWidget): void {
    const w = rt.w;
    const o = this.originOf(rt);
    let left = w.x - o.x;
    let top = w.y - o.y;
    if (w.type === 'masterInstance') {
      const master = w.props.masterId ? this.project.masters[w.props.masterId] : undefined;
      if (master?.behavior === 'lockToLocation') {
        left = -o.x;
        top = -o.y;
      }
    }
    if (rt.pinned) {
      this.layoutPinnedOne(rt);
      return;
    }
    applyCss(rt.el, { left: `${left}px`, top: `${top}px`, width: `${w.width}px`, height: `${w.height}px`, transform: rotationTransform(w.rotation), transformOrigin: (w.props.rotateAnchor as string) === 'topLeft' ? '0 0' : 'center center', display: w.hidden ? 'none' : '' });
  }

  /** Rectangle of a widget in page coordinates (unscaled). */
  private pageRect(rt: RtWidget): { x: number; y: number; width: number; height: number } {
    let x = rt.w.x;
    let y = rt.w.y;
    let p: RtWidget | null = rt;
    while (p) {
      const parent: RtWidget | null = p.parent;
      if (!parent) break;
      if (p.parentKind === 'state' || p.parentKind === 'master') {
        x += parent.w.x;
        y += parent.w.y;
        if (p.parentKind === 'state' && parent.stateEls) {
          const sd = parent.stateEls.get(parent.activeState ?? '');
          if (sd) {
            x -= sd.scrollLeft;
            y -= sd.scrollTop;
          }
        }
      } else if (p.parentKind === 'item' && p.item) {
        const layout = repeaterLayout(parent.w);
        const pos = itemPosition(layout, p.item.index, repeaterItemSize(parent.diagram, parent.src));
        x += parent.w.x + pos.x;
        y += parent.w.y + pos.y;
      }
      p = parent;
    }
    return { x, y, width: rt.w.width, height: rt.w.height };
  }

  // ------------------------------------------------------------------ pinning & lightbox

  private pin(rt: RtWidget): void {
    rt.pinned = true;
    this.fixedLayer.appendChild(rt.el);
    rt.el.style.pointerEvents = 'auto';
    this.layoutPinnedOne(rt);
  }

  private layoutPinned(): void {
    for (const rt of this.all) if (rt.pinned) this.layoutPinnedOne(rt);
  }

  private layoutPinnedOne(rt: RtWidget): void {
    const pin = rt.w.props.pinToBrowser;
    if (!pin) return;
    const s = this.scale;
    const vw = this.viewport.clientWidth || this.viewportWidth();
    const vh = this.viewport.clientHeight || this.viewportHeight();
    const w = rt.w.width * s;
    const h = rt.w.height * s;
    const left = pin.horizontal === 'left' ? rt.w.x * s : pin.horizontal === 'center' ? (vw - w) / 2 : vw - w;
    const top = pin.vertical === 'top' ? rt.w.y * s : pin.vertical === 'middle' ? (vh - h) / 2 : vh - h;
    applyCss(rt.el, { left: `${left}px`, top: `${top}px`, width: `${rt.w.width}px`, height: `${rt.w.height}px`, transformOrigin: '0 0', transform: `scale(${s}) ${rotationTransform(rt.w.rotation)}`.trim(), display: rt.w.hidden ? 'none' : '' });
  }

  private sizeOverlay(overlay: HTMLElement): void {
    const w = Math.max(this.pageSize.width, this.viewportWidth() / this.scale);
    const h = Math.max(this.pageSize.height, this.viewportHeight() / this.scale);
    applyCss(overlay, { width: `${w}px`, height: `${h}px` });
  }

  private showLightbox(rt: RtWidget, color?: string): void {
    this.closeLightbox(false);
    const overlay = this.el('div', 'pty-lightbox', { position: 'absolute', left: '0', top: '0', background: color || 'rgba(0,0,0,0.5)', zIndex: '9998' });
    this.sizeOverlay(overlay);
    overlay.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = this.lightbox?.rt;
      if (target) void this.setVisibility(target, false, { type: 'fade', duration: 200 }, {}, this.baseExec(target));
      this.closeLightbox(true);
    });
    (rt.pinned ? this.fixedLayer : this.pageEl).appendChild(overlay);
    if (rt.pinned) overlay.style.pointerEvents = 'auto';
    rt.el.style.zIndex = '9999';
    this.lightbox = { overlay, rt };
  }

  private closeLightbox(_byOverlay: boolean): void {
    if (!this.lightbox) return;
    this.lightbox.overlay.remove();
    this.lightbox.rt.el.style.zIndex = '';
    this.lightbox = null;
  }

  // ------------------------------------------------------------------ event wiring

  private wireGlobal(): void {
    this.listen(this.win, 'resize', () => {
      this.layoutPinned();
      if (this.lightbox) this.sizeOverlay(this.lightbox.overlay);
      if (this.viewSetting === 'auto') this.updateView();
      void this.firePage('onWindowResize', null);
    }, true);
    this.listen(this.viewport, 'scroll', () => void this.firePage('onWindowScroll', null), true);
    this.listen(this.doc, 'keydown', (e) => {
      if (!this.root.isConnected) return;
      this.lastKey = keyName(e as KeyboardEvent);
      void this.firePage('onPageKeyDown', e);
    }, true);
    this.listen(this.doc, 'keyup', (e) => {
      if (!this.root.isConnected) return;
      this.lastKey = keyName(e as KeyboardEvent);
      void this.firePage('onPageKeyUp', e);
    }, true);
    this.listen(this.root, 'pointermove', (e) => this.trackCursor(e as MouseEvent), true);
    this.listen(this.root, 'mousemove', (e) => this.trackCursor(e as MouseEvent), true);
  }

  private trackCursor(e: MouseEvent): void {
    const r = this.pageEl.getBoundingClientRect();
    this.cursor = { x: (e.clientX - r.left) / this.scale, y: (e.clientY - r.top) / this.scale };
  }

  private wirePage(): void {
    this.listen(this.pageEl, 'click', (e) => {
      if (this.suppressed()) return;
      void this.firePage('onPageClick', e);
    });
    this.listen(this.pageEl, 'dblclick', (e) => void this.firePage('onPageDoubleClick', e));
    this.listen(this.pageEl, 'contextmenu', (e) => {
      if (this.pageHandlers.some((h) => h.interactions.some((i) => i.event === 'onPageContextMenu'))) e.preventDefault();
      void this.firePage('onPageContextMenu', e);
    });
  }

  private suppressed(): boolean {
    return Date.now() < this.suppressClickUntil;
  }

  private hasHandler(rt: RtWidget, event: EventName): boolean {
    return (rt.w.interactions ?? []).some((i) => i.event === event && i.cases.length > 0);
  }

  /** Fire a user event once per DOM event, on the innermost widget that handles it. */
  private dispatch(rt: RtWidget, event: EventName, e: Event, extra: Partial<Exec> = {}): void {
    const marked = e as Event & { __ptyHandled?: Set<string> };
    if (!marked.__ptyHandled) marked.__ptyHandled = new Set();
    if (marked.__ptyHandled.has(event)) return;
    if (!this.hasHandler(rt, event)) return;
    if (rt.w.disabled && USER_EVENTS.has(event)) return;
    marked.__ptyHandled.add(event);
    void this.fire(rt, event, { event: e, ...extra });
  }

  private ownTarget(rt: RtWidget, e: Event): boolean {
    if (!(e.target instanceof Node)) return false;
    // A click whose press and release landed on different content (re-rendered on mouse down) targets the widget element itself.
    return e.target === rt.el || (!!rt.content && rt.content.contains(e.target));
  }

  private wire(rt: RtWidget): void {
    const el = rt.el;
    const on = (type: string, fn: (e: Event) => void) => this.listen(el, type, fn);
    on('click', (e) => {
      if (this.suppressed()) {
        e.stopPropagation();
        return;
      }
      if (rt.w.disabled) return;
      if (CHECKABLE.has(rt.w.type) && this.ownTarget(rt, e)) {
        const marked = e as Event & { __ptyChecked?: boolean };
        if (!marked.__ptyChecked) {
          marked.__ptyChecked = true;
          void this.setSelectedValue(rt, rt.w.type === 'radioButton' ? true : 'toggle', this.baseExec(rt));
        }
      }
      this.dispatch(rt, 'onClick', e);
    });
    on('dblclick', (e) => this.dispatch(rt, 'onDoubleClick', e));
    on('contextmenu', (e) => {
      if (this.hasHandler(rt, 'onContextMenu')) e.preventDefault();
      this.dispatch(rt, 'onContextMenu', e);
    });
    on('mouseenter', (e) => {
      rt.hover = true;
      if (this.needsStyleRefresh(rt, 'mouseOver') && !rt.w.disabled) this.refresh(rt);
      if (!rt.w.disabled && this.hasHandler(rt, 'onMouseEnter')) void this.fire(rt, 'onMouseEnter', { event: e });
    });
    on('mouseleave', (e) => {
      const wasDown = rt.down;
      rt.hover = false;
      rt.down = false;
      if ((this.needsStyleRefresh(rt, 'mouseOver') || (wasDown && this.needsStyleRefresh(rt, 'mouseDown'))) && !rt.w.disabled) this.refresh(rt);
      if (!rt.w.disabled && this.hasHandler(rt, 'onMouseLeave')) void this.fire(rt, 'onMouseLeave', { event: e });
    });
    on('mousedown', (e) => {
      if ((e as MouseEvent).button !== 0) return;
      rt.down = true;
      if (this.needsStyleRefresh(rt, 'mouseDown') && !rt.w.disabled) this.refresh(rt);
      this.dispatch(rt, 'onMouseDown', e);
    });
    on('mouseup', (e) => {
      if (rt.down) {
        rt.down = false;
        if (this.needsStyleRefresh(rt, 'mouseDown') && !rt.w.disabled) this.refresh(rt);
      }
      this.dispatch(rt, 'onMouseUp', e);
    });
    on('mousemove', (e) => this.dispatch(rt, 'onMouseMove', e));
    on('keydown', (e) => {
      if (!this.ownTarget(rt, e)) return;
      this.lastKey = keyName(e as KeyboardEvent);
      this.dispatch(rt, 'onKeyDown', e);
    });
    on('keyup', (e) => {
      if (!this.ownTarget(rt, e)) return;
      this.lastKey = keyName(e as KeyboardEvent);
      this.dispatch(rt, 'onKeyUp', e);
    });
    on('focusin', (e) => {
      if (!this.ownTarget(rt, e) || rt.focused) return;
      rt.focused = true;
      if (this.needsStyleRefresh(rt, 'focused')) this.refresh(rt);
      this.dispatch(rt, 'onFocus', e);
    });
    on('focusout', (e) => {
      if (!this.ownTarget(rt, e)) return;
      const next = (e as FocusEvent).relatedTarget;
      if (next instanceof Node && rt.content?.contains(next)) return;
      rt.focused = false;
      if (this.needsStyleRefresh(rt, 'focused')) this.refresh(rt);
      this.dispatch(rt, 'onBlur', e);
    });
    on('input', (e) => {
      if (!this.ownTarget(rt, e)) return;
      const t = e.target as HTMLInputElement | HTMLTextAreaElement;
      if (rt.w.type === 'textField' || rt.w.type === 'textArea') {
        rt.w.text = t.value;
        rt.mods.add('text');
        this.dispatch(rt, 'onTextChange', e);
        this.changed();
      }
    });
    on('change', (e) => {
      if (!this.ownTarget(rt, e)) return;
      if (rt.w.type === 'droplist') {
        rt.w.props.selectedOption = (e.target as HTMLSelectElement).value;
        rt.mods.add('props.selectedOption');
        this.dispatch(rt, 'onSelectionChange', e);
        this.changed();
      }
    });
    on('pointerdown', (e) => this.startGesture(rt, e as PointerEvent));
  }

  private wireContent(rt: RtWidget, content: HTMLElement): void {
    content.addEventListener(CHANGE_EVENT, (e) => {
      const detail = (e as CustomEvent<ContentChange>).detail;
      if (!detail || rt.w.disabled) return;
      this.onContentChange(rt, detail, e);
    });
  }

  private onContentChange(rt: RtWidget, d: ContentChange, e: Event): void {
    const p = rt.w.props;
    switch (d.kind) {
      case 'tab':
        if (p.activeTab === d.index) return;
        p.activeTab = d.index;
        rt.mods.add('props.activeTab');
        this.refresh(rt);
        this.dispatch(rt, 'onSelectionChange', e);
        break;
      case 'option': {
        if (p.multiple) {
          const set = new Set((p.selectedOption ?? '').split(',').map((s) => s.trim()).filter(Boolean));
          if (d.selected) set.add(d.value);
          else set.delete(d.value);
          p.selectedOption = (p.options ?? []).filter((o) => set.has(o)).join(',');
        } else {
          if (p.selectedOption === d.value) return;
          p.selectedOption = d.value;
        }
        rt.mods.add('props.selectedOption');
        this.refresh(rt);
        this.dispatch(rt, 'onSelectionChange', e);
        break;
      }
      case 'tree': {
        const node = this.findNode(p.treeNodes ?? [], d.nodeId);
        if (node) node.expanded = !node.expanded;
        rt.mods.add('props.treeNodes');
        this.refresh(rt);
        break;
      }
      case 'treeSelect':
        p.selectedNodeId = d.nodeId;
        rt.mods.add('props.selectedNodeId');
        this.refresh(rt);
        this.dispatch(rt, 'onSelectionChange', e);
        break;
      case 'menu':
        p.selectedMenuItem = d.text;
        this.dispatch(rt, 'onSelectionChange', e);
        break;
      case 'slider':
        p.value = d.value;
        rt.mods.add('props.value');
        this.dispatch(rt, 'onTextChange', e);
        break;
    }
    this.changed();
  }

  private findNode(nodes: TreeNode[], id: string): TreeNode | null {
    for (const n of nodes) {
      if (n.id === id) return n;
      const c = this.findNode(n.children ?? [], id);
      if (c) return c;
    }
    return null;
  }

  private startGesture(rt: RtWidget, e: PointerEvent): void {
    if (e.button !== undefined && e.button !== 0) return;
    if (rt.w.disabled) return;
    const wantsDrag = this.hasHandler(rt, 'onDragStart') || this.hasHandler(rt, 'onDrag') || this.hasHandler(rt, 'onDragDrop');
    const wantsSwipe = this.hasHandler(rt, 'onSwipeLeft') || this.hasHandler(rt, 'onSwipeRight') || this.hasHandler(rt, 'onSwipeUp') || this.hasHandler(rt, 'onSwipeDown');
    const wantsLong = this.hasHandler(rt, 'onLongPress');
    if (!wantsDrag && !wantsSwipe && !wantsLong) return;
    const marked = e as PointerEvent & { __ptyGesture?: boolean };
    if (marked.__ptyGesture) return;
    marked.__ptyGesture = true;
    if (wantsDrag) e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startT = Date.now();
    let lastX = startX;
    let lastY = startY;
    let dragging = false;
    let longFired = false;
    const longTimer = wantsLong
      ? setTimeout(() => {
          longFired = true;
          this.suppressClickUntil = Date.now() + 400;
          void this.fire(rt, 'onLongPress', { event: e });
        }, 600)
      : null;
    const info = (): DragInfo => ({ dragX: 0, dragY: 0, totalX: 0, totalY: 0, time: Date.now() - startT });
    const move = (ev: Event) => {
      const m = ev as PointerEvent;
      const tx = (m.clientX - startX) / this.scale;
      const ty = (m.clientY - startY) / this.scale;
      if (longTimer && Math.hypot(tx, ty) > 5) clearTimeout(longTimer);
      if (!wantsDrag) return;
      if (!dragging && Math.hypot(tx, ty) >= 3) {
        dragging = true;
        void this.fire(rt, 'onDragStart', { event: m, drag: { ...info(), totalX: tx, totalY: ty } });
      }
      if (dragging) {
        const drag: DragInfo = { dragX: (m.clientX - lastX) / this.scale, dragY: (m.clientY - lastY) / this.scale, totalX: tx, totalY: ty, time: Date.now() - startT };
        lastX = m.clientX;
        lastY = m.clientY;
        void this.fire(rt, 'onDrag', { event: m, drag });
      }
    };
    const up = (ev: Event) => {
      const m = ev as PointerEvent;
      this.doc.removeEventListener('pointermove', move);
      this.doc.removeEventListener('pointerup', up);
      this.doc.removeEventListener('pointercancel', up);
      if (longTimer) clearTimeout(longTimer);
      const tx = (m.clientX - startX) / this.scale;
      const ty = (m.clientY - startY) / this.scale;
      const dt = Date.now() - startT;
      if (dragging) {
        this.suppressClickUntil = Date.now() + 300;
        void this.fire(rt, 'onDragDrop', { event: m, drag: { dragX: 0, dragY: 0, totalX: tx, totalY: ty, time: dt } });
      }
      if (wantsSwipe && !longFired && dt < 1000) {
        const ax = Math.abs(tx);
        const ay = Math.abs(ty);
        let ev2: EventName | null = null;
        if (ax > 30 && ax > ay * 1.5) ev2 = tx < 0 ? 'onSwipeLeft' : 'onSwipeRight';
        else if (ay > 30 && ay > ax * 1.5) ev2 = ty < 0 ? 'onSwipeUp' : 'onSwipeDown';
        if (ev2 && this.hasHandler(rt, ev2)) {
          this.suppressClickUntil = Date.now() + 300;
          void this.fire(rt, ev2, { event: m, drag: { dragX: 0, dragY: 0, totalX: tx, totalY: ty, time: dt } });
        }
      }
    };
    this.doc.addEventListener('pointermove', move);
    this.doc.addEventListener('pointerup', up);
    this.doc.addEventListener('pointercancel', up);
    this.pageCleanup.push(() => {
      this.doc.removeEventListener('pointermove', move);
      this.doc.removeEventListener('pointerup', up);
      this.doc.removeEventListener('pointercancel', up);
    });
  }

  // ------------------------------------------------------------------ adaptive views

  private updateView(): void {
    const next = this.pickView();
    if (next === this.viewId) return;
    this.viewId = next;
    for (const rt of [...this.all]) {
      if (rt.removed) continue;
      const base = clone(resolveWidgetForView(rt.src, viewsFor(this.project, rt.diagram), this.viewId));
      const prev = rt.w;
      const override = rt.instance?.w.props.masterOverrides?.[rt.src.id]?.text;
      if (override !== undefined) base.text = override;
      if (CHECKABLE.has(base.type)) base.selected = !!(base.selected || base.props.checked);
      for (const m of rt.mods) {
        if (m.startsWith('props.')) base.props[m.slice(6)] = prev.props[m.slice(6)];
        else if (m === 'style.opacity') base.style.opacity = prev.style.opacity;
        else (base as unknown as Record<string, unknown>)[m] = (prev as unknown as Record<string, unknown>)[m];
      }
      if (base.type === 'dynamicPanel') base.props.activeStateId = rt.activeState;
      rt.w = base;
    }
    for (const rt of [...this.all]) {
      if (rt.removed) continue;
      this.renderContent(rt);
      this.position(rt);
      if (rt.w.type === 'dynamicPanel') this.fitPanel(rt);
    }
    for (const rt of [...this.all]) if (rt.rep && !rt.removed) this.renderItems(rt);
    this.layoutStage();
    this.layoutPinned();
    this.emit('viewChange', this.viewId);
    void this.firePage('onAdaptiveViewChange', null);
    this.changed();
  }

  // ------------------------------------------------------------------ expressions

  private reportError(e: Error): void {
    this.emit('error', e);
  }

  private textValue(rt: RtWidget): string {
    switch (rt.w.type) {
      case 'droplist':
      case 'listBox':
        return rt.w.props.selectedOption ?? '';
      case 'slider':
        return String(rt.w.props.value ?? '');
      case 'dynamicPanel':
        return rt.w.props.states?.find((s) => s.id === rt.activeState)?.name ?? '';
      default:
        return this.displayText(rt);
    }
  }

  private scrollOf(rt: RtWidget): { x: number; y: number } {
    if (rt.stateEls) {
      const sd = rt.stateEls.get(rt.activeState ?? '');
      if (sd) return { x: sd.scrollLeft, y: sd.scrollTop };
    }
    return { x: 0, y: 0 };
  }

  private widgetProps(rt: RtWidget): Record<string, unknown> {
    const w = rt.w;
    const s = this.scrollOf(rt);
    return {
      x: w.x,
      y: w.y,
      width: w.width,
      height: w.height,
      left: w.x,
      top: w.y,
      right: w.x + w.width,
      bottom: w.y + w.height,
      text: this.textValue(rt),
      name: w.name,
      opacity: Math.round((w.style.opacity ?? 1) * 100),
      rotation: w.rotation,
      scrollX: s.x,
      scrollY: s.y,
      isVisible: !w.hidden,
      isSelected: w.selected,
      isEnabled: !w.disabled,
      selectedOption: w.props.selectedOption ?? '',
    };
  }

  private widgetObj(rt: RtWidget): ExprObject {
    return rt.rep ? this.repeaterObj(rt) : exprObject(this.widgetProps(rt));
  }

  private itemObjOf(ref: ItemRef | null): ExprObject | undefined {
    if (!ref) return undefined;
    const rows = ref.repeater.rep?.filtered ?? [];
    return itemObject(ref.row, ref.index, ref.total, rows.includes(ref.row));
  }

  private findByName(name: string, scope: Scope | null): RtWidget | null {
    for (let s = scope; s; s = s.parent) {
      for (const rt of s.byId.values()) if (rt.w.name === name && !rt.removed) return rt;
    }
    for (const rt of this.all) if (rt.w.name === name) return rt;
    return null;
  }

  private exprCtx(ex: Exec): ExprContext {
    return {
      resolve: (name: string): Value | undefined => {
        switch (name) {
          case 'This':
            return ex.thisRt ? this.widgetObj(ex.thisRt) : undefined;
          case 'Target':
            return ex.target ? this.widgetObj(ex.target) : ex.thisRt ? this.widgetObj(ex.thisRt) : undefined;
          case 'Item':
            return ex.itemOverride ?? this.itemObjOf(ex.item);
          case 'TargetItem':
            return ex.itemOverride ?? this.itemObjOf(ex.target?.item ?? null) ?? this.itemObjOf(ex.item);
          case 'Repeater': {
            const r = ex.repeaterOverride ?? ex.item?.repeater ?? (ex.target?.rep ? ex.target : ex.thisRt?.rep ? ex.thisRt : null);
            return r ? this.repeaterObj(r) : undefined;
          }
          case 'Window':
            return exprObject({ width: this.viewportWidth(), height: this.viewportHeight(), scrollX: this.viewport.scrollLeft / this.scale, scrollY: this.viewport.scrollTop / this.scale });
          case 'Cursor':
            return exprObject({ x: this.cursor.x, y: this.cursor.y });
          case 'PageName':
            return this.page?.name ?? '';
          case 'Now':
            return new Date();
          case 'GenDate':
            return this.genDate;
          case 'DragX':
            return ex.drag?.dragX ?? 0;
          case 'DragY':
            return ex.drag?.dragY ?? 0;
          case 'TotalDragX':
            return ex.drag?.totalX ?? 0;
          case 'TotalDragY':
            return ex.drag?.totalY ?? 0;
          case 'DragTime':
            return ex.drag?.time ?? 0;
        }
        if (Object.prototype.hasOwnProperty.call(this.vars, name)) return this.vars[name];
        const byName = this.findByName(name, ex.scope);
        if (byName) return this.widgetObj(byName);
        return undefined;
      },
    };
  }

  private evalText(tpl: string | undefined, ex: Exec): string {
    if (!tpl) return '';
    return evaluateTemplateText(tpl, this.exprCtx(ex), (e) => this.reportError(e));
  }

  private evalNum(tpl: string | number | undefined, ex: Exec): number | null {
    if (tpl === undefined || tpl === null) return null;
    if (typeof tpl === 'number') return tpl;
    if (!tpl.trim()) return null;
    const v = toNumber(evaluateTemplate(tpl, this.exprCtx(ex), (e) => this.reportError(e)));
    return Number.isFinite(v) ? v : null;
  }

  private rectsOverlap(a: DOMRect, b: DOMRect): boolean {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  }

  private resolveSource(src: ValueSource, ex: Exec): Value {
    const one = (id: string) => this.resolveTargets(id, ex.scope)[0];
    switch (src.kind) {
      case 'value':
        return src.value.includes('[[') ? evaluateTemplate(src.value, this.exprCtx(ex), (e) => this.reportError(e)) : src.value;
      case 'variable':
        return this.vars[src.name] ?? '';
      case 'widgetText': {
        const rt = one(src.widgetId);
        return rt ? this.textValue(rt) : '';
      }
      case 'selectedOption':
        return one(src.widgetId)?.w.props.selectedOption ?? '';
      case 'isSelected':
        return !!one(src.widgetId)?.w.selected;
      case 'isVisible': {
        const rt = one(src.widgetId);
        return !!rt && !rt.w.hidden;
      }
      case 'isEnabled': {
        const rt = one(src.widgetId);
        return !!rt && !rt.w.disabled;
      }
      case 'panelState': {
        const rt = one(src.widgetId);
        return rt?.w.props.states?.find((s) => s.id === rt.activeState)?.name ?? '';
      }
      case 'widgetValue': {
        const rt = one(src.widgetId);
        if (!rt) return '';
        if (src.property === 'scrollX' || src.property === 'scrollY') return this.scrollOf(rt)[src.property === 'scrollX' ? 'x' : 'y'];
        if (src.property === 'opacity') return Math.round((rt.w.style.opacity ?? 1) * 100);
        return rt.w[src.property];
      }
      case 'adaptiveView':
        return this.project.adaptiveViews.find((v) => v.id === this.viewId)?.name ?? 'Base';
      case 'keyPressed':
        return this.lastKey;
      case 'cursorOver': {
        const rt = one(src.widgetId);
        if (!rt) return false;
        const r = this.pageRect(rt);
        return this.cursor.x >= r.x && this.cursor.x <= r.x + r.width && this.cursor.y >= r.y && this.cursor.y <= r.y + r.height;
      }
      case 'areaOf': {
        const a = one(src.widgetId);
        const b = one(src.targetId);
        if (!a || !b) return false;
        const ra = a.el.getBoundingClientRect();
        const rb = b.el.getBoundingClientRect();
        if (ra.width || rb.width) return this.rectsOverlap(ra, rb);
        const pa = this.pageRect(a);
        const pb = this.pageRect(b);
        return pa.x < pb.x + pb.width && pb.x < pa.x + pa.width && pa.y < pb.y + pb.height && pb.y < pa.y + pa.height;
      }
      case 'expression': {
        const e = src.expression;
        return evaluateTemplate(e.includes('[[') ? e : `[[${e}]]`, this.exprCtx(ex), (err) => this.reportError(err));
      }
    }
  }

  // ------------------------------------------------------------------ event execution

  private resolveTargets(id: string, scope: Scope | null): RtWidget[] {
    if (!id) return [];
    for (let s = scope; s; s = s.parent) {
      const r = s.byId.get(id);
      if (r && !r.removed) return [r];
    }
    return [...this.all].filter((r) => r.src.id === id);
  }

  private baseExec(rt: RtWidget | null): Exec {
    return { thisRt: rt, scope: rt?.scope ?? this.pageScope, item: rt?.item ?? null, token: this.token, depth: 0 };
  }

  private async fire(rt: RtWidget, event: EventName, extra: Partial<Exec>): Promise<void> {
    if (this.destroyed || rt.removed) return;
    const ex: Exec = { ...this.baseExec(rt), ...extra };
    await this.fireOn(rt, event, ex);
  }

  private async fireOn(rt: RtWidget, event: EventName, ex: Exec): Promise<void> {
    const list = (rt.w.interactions ?? []).filter((i) => i.event === event);
    for (const inter of list) await this.runCases(inter.cases, ex);
  }

  private async firePage(event: EventName, e: Event | null): Promise<void> {
    if (this.destroyed) return;
    for (const h of [...this.pageHandlers]) {
      const list = h.interactions.filter((i) => i.event === event);
      for (const inter of list) await this.runCases(inter.cases, { thisRt: h.thisRt, scope: h.scope, item: null, token: this.token, depth: 0, event: e ?? undefined });
    }
  }

  private async runCases(cases: InteractionCase[], ex: Exec): Promise<void> {
    if (ex.depth > MAX_DEPTH) return;
    let chainRan = false;
    for (const c of cases) {
      if (ex.token !== this.token || this.destroyed) return;
      if (!c.elseIf) chainRan = false;
      if (chainRan) continue;
      let ok = false;
      try {
        ok = evaluateCondition(c.condition, (src) => this.resolveSource(src, ex));
      } catch (e) {
        this.reportError(e as Error);
      }
      if (!ok) continue;
      chainRan = true;
      await this.runActions(c.actions, ex);
    }
  }

  private async runActions(actions: Action[], ex: Exec): Promise<void> {
    for (const a of actions) {
      if (ex.token !== this.token || this.destroyed) return;
      try {
        await this.runAction(a, ex);
      } catch (e) {
        this.reportError(e as Error);
        console.error('[prototyle] action failed', a.type, e);
      }
      this.changed();
    }
  }

  private targetsOf(id: string, ex: Exec): RtWidget[] {
    return this.resolveTargets(id, ex.scope);
  }

  // ------------------------------------------------------------------ actions

  private async runAction(a: Action, ex: Exec): Promise<void> {
    switch (a.type) {
      case 'comment':
        return;
      case 'openLink':
        return this.openLink(a, ex);
      case 'closeWindow':
        if (this.opts.onOpenUrl) this.opts.onOpenUrl('', 'close');
        else this.win.close();
        return;
      case 'scrollTo':
        return this.scrollToWidget(a.widgetId, a.axis, a.animation, ex);
      case 'setAdaptiveView':
        this.setAdaptiveView(a.viewId);
        return;
      case 'showHide':
        await Promise.all(
          a.targets.flatMap((t) =>
            this.targetsOf(t.widgetId, ex).map((rt) => {
              const show = t.visibility === 'show' ? true : t.visibility === 'hide' ? false : rt.w.hidden;
              return this.setVisibility(rt, show, t.animation, { bringToFront: t.bringToFront, lightbox: t.treatAsLightbox, lightboxColor: t.lightboxColor, push: t.pushWidgets, flyout: t.flyout }, { ...ex, target: rt });
            }),
          ),
        );
        return;
      case 'setPanelState':
        await Promise.all(a.targets.flatMap((t) => this.targetsOf(t.widgetId, ex).filter((rt) => rt.w.type === 'dynamicPanel').map((rt) => this.setPanelState(rt, t, { ...ex, target: rt }))));
        return;
      case 'setText':
        for (const t of a.targets) for (const rt of this.targetsOf(t.widgetId, ex)) this.setText(rt, this.evalText(t.value, { ...ex, target: rt }), ex);
        return;
      case 'setImage':
        for (const t of a.targets) {
          for (const rt of this.targetsOf(t.widgetId, ex)) {
            rt.w.props.imageSrc = this.evalText(t.src, { ...ex, target: rt });
            rt.mods.add('props.imageSrc');
            this.refresh(rt);
          }
        }
        return;
      case 'setSelected':
        for (const t of a.targets) for (const rt of this.targetsOf(t.widgetId, ex)) await this.setSelectedValue(rt, t.value === 'toggle' ? 'toggle' : t.value === 'true', { ...ex, target: rt });
        return;
      case 'setSelectedOption':
        for (const t of a.targets) {
          for (const rt of this.targetsOf(t.widgetId, ex)) {
            const v = this.evalText(t.value, { ...ex, target: rt });
            if (rt.w.props.selectedOption === v) continue;
            rt.w.props.selectedOption = v;
            rt.mods.add('props.selectedOption');
            this.refresh(rt);
            await this.fire(rt, 'onSelectionChange', { depth: ex.depth + 1 });
          }
        }
        return;
      case 'setEnabled':
        for (const t of a.targets) for (const rt of this.targetsOf(t.widgetId, ex)) await this.setEnabled(rt, t.value === 'toggle' ? rt.w.disabled : t.value === 'true', ex);
        return;
      case 'setError':
        for (const t of a.targets) {
          for (const rt of this.targetsOf(t.widgetId, ex)) {
            rt.error = t.value === 'toggle' ? !rt.error : t.value === 'true';
            this.refresh(rt);
          }
        }
        return;
      case 'setOpacity':
        await Promise.all(a.targets.flatMap((t) => this.targetsOf(t.widgetId, ex).map((rt) => this.setOpacity(rt, t.opacity, t.animation))));
        return;
      case 'move':
        await Promise.all(
          a.targets.flatMap((t) =>
            this.targetsOf(t.widgetId, ex).map(async (rt) => {
              const tex = { ...ex, target: rt };
              const x = this.evalNum(t.x, tex);
              const y = this.evalNum(t.y, tex);
              let nx = t.mode === 'by' ? rt.w.x + (x ?? 0) : (x ?? rt.w.x);
              let ny = t.mode === 'by' ? rt.w.y + (y ?? 0) : (y ?? rt.w.y);
              const b = t.bounds;
              if (b) {
                if (b.left !== undefined && b.left !== null) nx = Math.max(b.left, nx);
                if (b.right !== undefined && b.right !== null) nx = Math.min(b.right - rt.w.width, nx);
                if (b.top !== undefined && b.top !== null) ny = Math.max(b.top, ny);
                if (b.bottom !== undefined && b.bottom !== null) ny = Math.min(b.bottom - rt.w.height, ny);
              }
              await this.moveTo(rt, nx, ny, t.animation, ex);
            }),
          ),
        );
        return;
      case 'rotate':
        await Promise.all(
          a.targets.flatMap((t) =>
            this.targetsOf(t.widgetId, ex).map(async (rt) => {
              const d = this.evalNum(t.degrees, { ...ex, target: rt }) ?? 0;
              const next = t.mode === 'by' ? rt.w.rotation + d : d;
              await this.rotateTo(rt, next, t.animation, t.anchor ?? 'center', ex);
            }),
          ),
        );
        return;
      case 'resize':
        await Promise.all(
          a.targets.flatMap((t) =>
            this.targetsOf(t.widgetId, ex).map(async (rt) => {
              const tex = { ...ex, target: rt };
              const nw = this.evalNum(t.width, tex) ?? rt.w.width;
              const nh = this.evalNum(t.height, tex) ?? rt.w.height;
              await this.resizeTo(rt, Math.max(0, nw), Math.max(0, nh), t.anchor, t.animation, ex);
            }),
          ),
        );
        return;
      case 'bringToFront':
      case 'sendToBack':
        for (const t of a.targets) {
          for (const rt of this.targetsOf(t.widgetId, ex)) {
            if (a.type === 'bringToFront') {
              this.bringToFront(rt);
              await this.fire(rt, 'onBringToFront', { depth: ex.depth + 1 });
            } else this.sendToBack(rt);
          }
        }
        return;
      case 'focus': {
        const rt = this.targetsOf(a.widgetId, ex)[0];
        const input = rt?.content?.querySelector('input,textarea,select,[tabindex]') as HTMLInputElement | null;
        if (input) {
          input.focus();
          if (a.selectText && typeof input.select === 'function') input.select();
        } else if (rt) {
          rt.el.tabIndex = -1;
          rt.el.focus();
        }
        return;
      }
      case 'expandCollapse':
        for (const t of a.targets) {
          for (const rt of this.targetsOf(t.widgetId, ex)) {
            const nodes = rt.w.props.treeNodes ?? [];
            const apply = (n: TreeNode) => (n.expanded = t.mode === 'expand' ? true : t.mode === 'collapse' ? false : !n.expanded);
            if (t.nodeId) {
              const n = this.findNode(nodes, t.nodeId);
              if (n) apply(n);
            } else {
              const walk = (list: TreeNode[]) => list.forEach((n) => (n.children?.length ? (apply(n), walk(n.children)) : undefined));
              walk(nodes);
            }
            rt.mods.add('props.treeNodes');
            this.refresh(rt);
          }
        }
        return;
      case 'setListOptions':
        for (const rt of this.targetsOf(a.widgetId, ex)) {
          const raw = this.evalText(a.options, { ...ex, target: rt });
          const options = (raw.includes('\n') ? raw.split('\n') : raw.split(',')).map((s) => s.trim()).filter(Boolean);
          rt.w.props.options = options;
          if (!options.includes(rt.w.props.selectedOption ?? '')) rt.w.props.selectedOption = rt.w.type === 'droplist' ? (options[0] ?? '') : '';
          rt.mods.add('props.options');
          rt.mods.add('props.selectedOption');
          this.refresh(rt);
        }
        return;
      case 'setVariable':
        for (const t of a.targets) {
          if (!t.name) continue;
          const v = this.evalText(t.value, ex);
          this.vars[t.name] = v;
          this.emit('variableChange', t.name, v);
        }
        return;
      case 'wait':
        await this.delay(a.duration);
        return;
      case 'fireEvent':
        for (const t of a.targets) {
          if (t.widgetId === 'page') await this.firePage(t.event, null);
          else for (const rt of this.targetsOf(t.widgetId, ex)) await this.fire(rt, t.event, { depth: ex.depth + 1 });
        }
        return;
      case 'raiseEvent': {
        let s: Scope | null = ex.scope;
        while (s && !s.instance) s = s.parent;
        const inst = s?.instance;
        if (inst && a.name) await this.fire(inst, `custom:${a.name}`, { depth: ex.depth + 1 });
        return;
      }
      case 'addRows':
      case 'markRows':
      case 'deleteRows':
      case 'updateRows':
      case 'addFilter':
      case 'removeFilter':
      case 'addSort':
      case 'removeSort':
      case 'setItemsPerPage':
      case 'setCurrentPage':
        for (const rt of this.targetsOf(a.widgetId, ex)) if (rt.rep) await this.repeaterAction(rt, a, ex);
        return;
    }
  }

  private openLink(a: Extract<Action, { type: 'openLink' }>, ex: Exec): void {
    const d = a.destination;
    if (d.kind === 'back') return this.back();
    if (d.kind === 'reload') return this.reload();
    if (d.kind === 'page') {
      if (!this.project.pages[d.pageId]) return;
      if (a.target === 'currentWindow' || a.target === 'parentFrame') {
        this.goToPage(d.pageId);
        return;
      }
      if (a.target === 'frame' && a.frameId) {
        for (const rt of this.targetsOf(a.frameId, ex)) {
          rt.w.props.src = this.pageUrl(d.pageId);
          this.refresh(rt);
        }
        return;
      }
      this.openExternal(this.pageUrl(d.pageId), a.target, a.popup);
      return;
    }
    const url = safeLinkUrl(this.evalText(d.url, ex));
    if (!url) return;
    if (a.target === 'frame' && a.frameId) {
      const frameUrl = safeFrameUrl(url);
      for (const rt of this.targetsOf(a.frameId, ex)) {
        rt.w.props.src = frameUrl ?? '';
        rt.mods.add('props.src');
        this.refresh(rt);
      }
      return;
    }
    this.openExternal(url, a.target, a.popup);
  }

  private pageUrl(pageId: string): string {
    let base = '';
    try {
      base = this.win.location.href.split('#')[0] ?? '';
    } catch {
      base = '';
    }
    return `${base}#page=${encodeURIComponent(pageId)}`;
  }

  private openExternal(url: string, target: LinkTarget, popup?: { width: number; height: number }): void {
    if (this.opts.onOpenUrl) {
      this.opts.onOpenUrl(url, target);
      return;
    }
    try {
      if (target === 'currentWindow') this.win.location.assign(url);
      else if (target === 'parentFrame') this.win.open(url, '_parent');
      else if (target === 'popup') this.win.open(url, '_blank', `noopener,width=${popup?.width ?? 600},height=${popup?.height ?? 400}`);
      else this.win.open(url, '_blank', 'noopener');
    } catch (e) {
      this.reportError(e as Error);
    }
  }

  private async scrollToWidget(id: string, axis: 'both' | 'horizontal' | 'vertical', anim: Animation, ex: Exec): Promise<void> {
    const rt = this.targetsOf(id, ex)[0];
    if (!rt) return;
    const r = this.pageRect(rt);
    const stageOffset = this.stage.offsetLeft || 0;
    const left = axis === 'vertical' ? this.viewport.scrollLeft : r.x * this.scale + stageOffset;
    const top = axis === 'horizontal' ? this.viewport.scrollTop : r.y * this.scale;
    if (typeof this.viewport.scrollTo === 'function') {
      try {
        this.viewport.scrollTo({ left, top, behavior: isAnimated(anim) ? 'smooth' : 'auto' });
      } catch {
        this.viewport.scrollLeft = left;
        this.viewport.scrollTop = top;
      }
    } else {
      this.viewport.scrollLeft = left;
      this.viewport.scrollTop = top;
    }
    if (isAnimated(anim)) await this.delay(Math.min(anim.duration, 1000));
  }

  // ------------------------------------------------------------------ widget operations

  /** Hide a flyout widget on the next click outside of it. */
  private armFlyout(rt: RtWidget, anim: Animation | undefined, ex: Exec): void {
    const handler = (ev: Event) => {
      if (ev.target instanceof Node && rt.el.contains(ev.target)) return;
      this.doc.removeEventListener('click', handler, true);
      if (!rt.w.hidden && !rt.removed) void this.setVisibility(rt, false, anim, {}, { ...ex, token: this.token });
    };
    const t = setTimeout(() => {
      this.timers.delete(t);
      this.doc.addEventListener('click', handler, true);
    }, 0);
    this.timers.add(t);
    this.pageCleanup.push(() => this.doc.removeEventListener('click', handler, true));
  }

  private async setVisibility(rt: RtWidget, show: boolean, anim: Animation | undefined, o: { bringToFront?: boolean; lightbox?: boolean; lightboxColor?: string; push?: boolean; flyout?: boolean }, ex: Exec): Promise<void> {
    const visible = !rt.w.hidden;
    if (show === visible) {
      if (show && (o.bringToFront || o.lightbox)) this.bringToFront(rt);
      if (show && o.lightbox) this.showLightbox(rt, o.lightboxColor);
      return;
    }
    rt.mods.add('hidden');
    const base = rotationTransform(rt.w.rotation);
    if (show) {
      rt.w.hidden = false;
      rt.el.style.display = '';
      if (o.bringToFront || o.lightbox) this.bringToFront(rt);
      if (o.lightbox) this.showLightbox(rt, o.lightboxColor);
      if (o.flyout) this.armFlyout(rt, anim, ex);
      const work: Array<Promise<void>> = [];
      if (o.push) work.push(this.pushBelow(rt, rt.w.height, anim));
      const frames = isAnimated(anim) ? visibilityFrames(anim.type, 'in', rt.w.width, rt.w.height, base) : null;
      if (frames && anim) work.push(play(rt.el, frames, anim.duration, easingOf(anim.type)));
      this.afterResize(rt);
      await Promise.all(work);
      await this.fire(rt, 'onShow', { depth: ex.depth + 1 });
    } else {
      const work: Array<Promise<void>> = [];
      if (o.push) work.push(this.pushBelow(rt, -rt.w.height, anim));
      const frames = isAnimated(anim) ? visibilityFrames(anim.type, 'out', rt.w.width, rt.w.height, base) : null;
      if (frames && anim) work.push(play(rt.el, frames, anim.duration, easingOf(anim.type)));
      rt.w.hidden = true;
      await Promise.all(work);
      if (rt.w.hidden) rt.el.style.display = 'none';
      if (this.lightbox?.rt === rt) this.closeLightbox(false);
      this.afterResize(rt);
      await this.fire(rt, 'onHide', { depth: ex.depth + 1 });
    }
  }

  private siblingsOf(rt: RtWidget): RtWidget[] {
    if (!rt.parent) return this.rootRts;
    if (rt.parentKind === 'state') {
      const state = rt.parent.w.props.states?.find((s) => s.childIds.includes(rt.src.id));
      return rt.parent.children.filter((c) => c.parentKind === 'state' && state?.childIds.includes(c.src.id));
    }
    if (rt.parentKind === 'item') return rt.parent.rep?.items.find((i) => i.rts.includes(rt))?.rts ?? [];
    return rt.parent.children.filter((c) => c.parentKind === rt.parentKind);
  }

  private async pushBelow(rt: RtWidget, dy: number, anim: Animation | undefined): Promise<void> {
    if (!dy) return;
    const below = this.siblingsOf(rt).filter((s) => s !== rt && !s.removed && s.w.y >= rt.w.y + (dy > 0 ? 0 : 1));
    await Promise.all(below.map((s) => this.moveTo(s, s.w.x, s.w.y + dy, anim, null)));
  }

  private shiftModel(rt: RtWidget, dx: number, dy: number): void {
    rt.w.x += dx;
    rt.w.y += dy;
    rt.mods.add('x');
    rt.mods.add('y');
    if (rt.w.type === 'group') for (const c of rt.children) if (c.parentKind === 'group') this.shiftModel(c, dx, dy);
  }

  private updateGroupBounds(group: RtWidget | null): void {
    while (group && group.w.type === 'group') {
      const kids = group.children.filter((c) => c.parentKind === 'group');
      if (!kids.length) return;
      const x1 = Math.min(...kids.map((c) => c.w.x));
      const y1 = Math.min(...kids.map((c) => c.w.y));
      const x2 = Math.max(...kids.map((c) => c.w.x + c.w.width));
      const y2 = Math.max(...kids.map((c) => c.w.y + c.w.height));
      group.w.x = x1;
      group.w.y = y1;
      group.w.width = x2 - x1;
      group.w.height = y2 - y1;
      this.position(group);
      if (group.content) applyCss(group.content, { width: `${group.w.width}px`, height: `${group.w.height}px` });
      for (const c of kids) this.position(c);
      group = group.parentKind === 'group' ? group.parent : null;
    }
  }

  /** After a widget's size or visibility changed: refit containers that fit to content. */
  private afterResize(rt: RtWidget): void {
    if (rt.parentKind === 'group') this.updateGroupBounds(rt.parent);
    let p: RtWidget | null = rt.parent;
    while (p) {
      if (p.w.type === 'dynamicPanel' && p.w.props.fitToContent) this.fitPanel(p);
      p = p.parent;
    }
  }

  private async moveTo(rt: RtWidget, nx: number, ny: number, anim: Animation | undefined, ex: Exec | null): Promise<void> {
    const dx = nx - rt.w.x;
    const dy = ny - rt.w.y;
    if (!dx && !dy) return;
    this.shiftModel(rt, dx, dy);
    this.position(rt);
    const base = rotationTransform(rt.w.rotation);
    if (isAnimated(anim)) {
      const s = rt.pinned ? this.scale : 1;
      await play(rt.el, [{ transform: `translate(${-dx * s}px, ${-dy * s}px) ${rt.pinned ? `scale(${s})` : ''} ${base}`.trim() }, { transform: `${rt.pinned ? `scale(${s})` : ''} ${base}`.trim() || 'none' }], anim.duration, easingOf(anim.type));
    }
    if (rt.parentKind === 'group') this.updateGroupBounds(rt.parent);
    this.afterResize(rt);
    await this.fire(rt, 'onMove', { depth: (ex?.depth ?? 0) + 1 });
  }

  private async rotateTo(rt: RtWidget, deg: number, anim: Animation | undefined, anchor: 'center' | 'topLeft', ex: Exec): Promise<void> {
    const prev = rt.w.rotation;
    if (prev === deg) return;
    rt.w.rotation = deg;
    rt.w.props.rotateAnchor = anchor;
    rt.mods.add('rotation');
    this.position(rt);
    if (isAnimated(anim)) await play(rt.el, [{ transform: `rotate(${prev}deg)` }, { transform: `rotate(${deg}deg)` }], anim.duration, easingOf(anim.type));
    await this.fire(rt, 'onRotate', { depth: ex.depth + 1 });
  }

  private async resizeTo(rt: RtWidget, nw: number, nh: number, anchor: 'topLeft' | 'center' | 'top' | 'left', anim: Animation | undefined, ex: Exec): Promise<void> {
    const ow = rt.w.width;
    const oh = rt.w.height;
    if (ow === nw && oh === nh) return;
    const ox = rt.w.x;
    const oy = rt.w.y;
    let nx = ox;
    let ny = oy;
    if (anchor === 'center') {
      nx = ox - (nw - ow) / 2;
      ny = oy - (nh - oh) / 2;
    } else if (anchor === 'top') nx = ox - (nw - ow) / 2;
    else if (anchor === 'left') ny = oy - (nh - oh) / 2;
    const o = this.originOf(rt);
    if (isAnimated(anim) && !rt.pinned) {
      await play(rt.el, [{ left: `${ox - o.x}px`, top: `${oy - o.y}px`, width: `${ow}px`, height: `${oh}px` }, { left: `${nx - o.x}px`, top: `${ny - o.y}px`, width: `${nw}px`, height: `${nh}px` }], anim.duration, easingOf(anim.type));
    }
    rt.w.width = nw;
    rt.w.height = nh;
    rt.w.x = nx;
    rt.w.y = ny;
    for (const k of ['x', 'y', 'width', 'height']) rt.mods.add(k);
    this.position(rt);
    this.refresh(rt);
    this.afterResize(rt);
    await this.fire(rt, 'onResize', { depth: ex.depth + 1 });
    if (nx !== ox || ny !== oy) await this.fire(rt, 'onMove', { depth: ex.depth + 1 });
  }

  private bringToFront(rt: RtWidget): void {
    const parent = rt.el.parentElement;
    if (parent) parent.appendChild(rt.el);
    if (rt.parent === null && this.lightbox && this.lightbox.rt !== rt) {
      /* keep lightbox overlay above */
    }
  }

  private sendToBack(rt: RtWidget): void {
    const parent = rt.el.parentElement;
    if (!parent) return;
    const first = Array.from(parent.children).find((c) => c.classList.contains('pty-w'));
    if (first && first !== rt.el) parent.insertBefore(rt.el, first);
  }

  private setText(rt: RtWidget, value: string, ex: Exec): void {
    if (rt.w.type === 'droplist' || rt.w.type === 'listBox') {
      rt.w.props.selectedOption = value;
      rt.mods.add('props.selectedOption');
    } else if (rt.w.type === 'slider') {
      rt.w.props.value = toNumber(value) || 0;
      rt.mods.add('props.value');
    } else {
      if (rt.w.text === value) return;
      rt.w.text = value;
      rt.mods.add('text');
    }
    this.refresh(rt);
    if (rt.w.type === 'textField' || rt.w.type === 'textArea') void this.fire(rt, 'onTextChange', { depth: ex.depth + 1 });
  }

  private async setSelectedValue(rt: RtWidget, value: boolean | 'toggle', ex: Exec): Promise<void> {
    const next = value === 'toggle' ? !rt.w.selected : value;
    if (next === rt.w.selected) return;
    const group = rt.w.props.selectionGroup;
    if (next && group) {
      for (const other of [...this.all]) {
        if (other !== rt && other.w.selected && other.w.props.selectionGroup === group && other.diagram === rt.diagram && other.instance === rt.instance) {
          await this.setSelectedValue(other, false, ex);
        }
      }
    }
    rt.w.selected = next;
    if (CHECKABLE.has(rt.w.type)) rt.w.props.checked = next;
    rt.mods.add('selected');
    rt.mods.add('props.checked');
    this.refresh(rt);
    await this.fire(rt, next ? 'onSelected' : 'onUnselected', { depth: ex.depth + 1 });
    await this.fire(rt, 'onToggle', { depth: ex.depth + 1 });
    this.changed();
  }

  private async setEnabled(rt: RtWidget, enabled: boolean, ex: Exec): Promise<void> {
    const apply = (r: RtWidget) => {
      r.w.disabled = !enabled;
      r.mods.add('disabled');
      this.refresh(r);
      for (const c of r.children) apply(c);
    };
    if (rt.w.disabled === !enabled) return;
    apply(rt);
    await this.fire(rt, enabled ? 'onEnabled' : 'onDisabled', { depth: ex.depth + 1 });
  }

  private async setOpacity(rt: RtWidget, opacity: number, anim: Animation | undefined): Promise<void> {
    const target = Math.max(0, Math.min(1, opacity > 1 ? opacity / 100 : opacity));
    const prev = rt.w.style.opacity ?? 1;
    rt.w.style.opacity = target;
    rt.mods.add('style.opacity');
    if (isAnimated(anim) && rt.content) await play(rt.content, [{ opacity: String(prev) }, { opacity: String(target) }], anim.duration, easingOf(anim.type));
    this.refresh(rt);
  }

  // ------------------------------------------------------------------ dynamic panels

  private async setPanelState(rt: RtWidget, t: Extract<Action, { type: 'setPanelState' }>['targets'][number], ex: Exec): Promise<void> {
    if (rt.panelTimer) {
      clearInterval(rt.panelTimer);
      this.intervals.delete(rt.panelTimer);
      rt.panelTimer = undefined;
    }
    await this.stepPanel(rt, t, ex);
    if (t.repeatEvery && t.repeatEvery > 0 && (t.state.kind === 'next' || t.state.kind === 'previous')) {
      const timer = setInterval(() => {
        if (rt.removed || this.destroyed) return clearInterval(timer);
        void this.stepPanel(rt, t, { ...ex, token: this.token });
      }, Math.max(50, t.repeatEvery));
      rt.panelTimer = timer;
      this.intervals.add(timer);
    }
  }

  private async stepPanel(rt: RtWidget, t: Extract<Action, { type: 'setPanelState' }>['targets'][number], ex: Exec): Promise<void> {
    const states = rt.w.props.states ?? [];
    if (!states.length) return;
    const cur = Math.max(0, states.findIndex((s) => s.id === rt.activeState));
    let next = cur;
    switch (t.state.kind) {
      case 'state':
        next = states.findIndex((s) => s.id === (t.state as { stateId: string }).stateId);
        break;
      case 'next':
        next = cur + 1;
        if (next >= states.length) next = t.wrap ? 0 : cur;
        break;
      case 'previous':
        next = cur - 1;
        if (next < 0) next = t.wrap ? states.length - 1 : cur;
        break;
      case 'value': {
        const v = this.evalText(t.state.expression, ex).trim();
        next = states.findIndex((s) => s.name === v || s.id === v);
        if (next < 0 && /^\d+$/.test(v)) next = Number(v) - 1;
        break;
      }
    }
    if (next < 0 || next >= states.length) return;
    if (t.showIfHidden && rt.w.hidden) await this.setVisibility(rt, true, undefined, {}, ex);
    if (next === cur) return;
    await this.switchState(rt, states[next]!.id, t.animationIn, t.animationOut, !!t.pushWidgets, ex);
  }

  private async switchState(rt: RtWidget, stateId: string, animIn: Animation | undefined, animOut: Animation | undefined, push: boolean, ex: Exec): Promise<void> {
    const oldId = rt.activeState;
    const oldEl = oldId ? rt.stateEls?.get(oldId) : undefined;
    const newEl = rt.stateEls?.get(stateId);
    if (!newEl) return;
    const oldH = rt.w.height;
    rt.activeState = stateId;
    rt.w.props.activeStateId = stateId;
    rt.mods.add('props.activeStateId');
    newEl.style.display = '';
    newEl.style.zIndex = '1';
    if (oldEl) oldEl.style.zIndex = '0';
    this.fitPanel(rt);
    const w = rt.w.width;
    const h = rt.w.height;
    const work: Array<Promise<void>> = [];
    if (isAnimated(animIn)) {
      const f = visibilityFrames(animIn.type, 'in', w, h);
      if (f) work.push(play(newEl, f, animIn.duration, easingOf(animIn.type)));
    }
    if (oldEl && isAnimated(animOut)) {
      const f = visibilityFrames(animOut.type, 'out', w, h);
      if (f) work.push(play(oldEl, f, animOut.duration, easingOf(animOut.type)));
    }
    if (push && rt.w.height !== oldH) work.push(this.pushBelow(rt, rt.w.height - oldH, animIn));
    await Promise.all(work);
    if (oldEl && rt.activeState !== oldId) oldEl.style.display = 'none';
    newEl.style.zIndex = '';
    if (oldEl) oldEl.style.zIndex = '';
    this.afterResize(rt);
    await this.fire(rt, 'onPanelStateChange', { depth: ex.depth + 1 });
  }

  // ------------------------------------------------------------------ repeater actions

  private rowsByMode(rt: RtWidget, mode: 'this' | 'marked' | 'rule' | 'all', rule: string | undefined, ex: Exec): RepeaterRow[] {
    const rep = rt.rep!;
    if (mode === 'all') return rep.state.rows;
    if (mode === 'marked') return rep.state.rows.filter((r) => r.marked);
    if (mode === 'this') {
      let item: ItemRef | null = ex.item;
      let s: Scope | null = ex.scope;
      while (item && item.repeater !== rt) {
        s = s?.parent ?? null;
        item = s?.item ?? null;
      }
      return item ? [item.row] : [];
    }
    const total = rep.state.rows.length;
    return rule ? rep.state.rows.filter((r, i) => this.rulePasses(rule, r, i, total, rt, ex)) : [];
  }

  private async repeaterAction(rt: RtWidget, a: Action, ex: Exec): Promise<void> {
    const rep = rt.rep!;
    const st = rep.state;
    switch (a.type) {
      case 'addRows':
        for (const row of a.rows) {
          const values: Record<string, string> = {};
          for (const [k, v] of Object.entries(row)) values[k] = this.evalText(v, { ...ex, target: rt });
          st.rows.push({ id: st.nextId++, values, marked: false });
        }
        break;
      case 'markRows':
        for (const r of this.rowsByMode(rt, a.mode, a.rule, ex)) r.marked = !a.unmark;
        break;
      case 'deleteRows': {
        const del = new Set(this.rowsByMode(rt, a.mode, a.rule, ex));
        st.rows = st.rows.filter((r) => !del.has(r));
        break;
      }
      case 'updateRows': {
        const rows = this.rowsByMode(rt, a.mode, a.rule, ex);
        for (const r of rows) {
          const idx = st.rows.indexOf(r);
          const itemObj = itemObject(r, idx, st.rows.length);
          const updates: Record<string, string> = {};
          for (const [k, v] of Object.entries(a.values)) updates[k] = this.evalText(v, { ...ex, target: rt, itemOverride: itemObj, repeaterOverride: rt });
          Object.assign(r.values, updates);
        }
        break;
      }
      case 'addFilter':
        if (a.removeOthers) st.filters = [];
        st.filters = st.filters.filter((f) => f.name !== a.name);
        st.filters.push({ name: a.name, rule: a.rule });
        st.currentPage = 1;
        break;
      case 'removeFilter':
        st.filters = a.name ? st.filters.filter((f) => f.name !== a.name) : [];
        st.currentPage = 1;
        break;
      case 'addSort': {
        const existing = st.sorts.find((s) => s.name === a.name);
        const order = a.order === 'toggle' ? (existing && existing.order === 'ascending' ? 'descending' : 'ascending') : a.order;
        st.sorts = st.sorts.filter((s) => s.name !== a.name);
        st.sorts.push({ name: a.name, column: a.column, sortAs: a.sortAs, order });
        break;
      }
      case 'removeSort':
        st.sorts = a.name ? st.sorts.filter((s) => s.name !== a.name) : [];
        break;
      case 'setItemsPerPage':
        st.itemsPerPage = Math.max(0, Math.floor(a.count));
        st.currentPage = 1;
        break;
      case 'setCurrentPage': {
        const raw = a.page.trim().toLowerCase();
        const pages = pageCount(st, filteredRows(st, (rule, row, i, total) => this.rulePasses(rule, row, i, total, rt)).length);
        let p = st.currentPage;
        if (raw === 'next') p = Math.min(pages, p + 1);
        else if (raw === 'previous' || raw === 'prev') p = Math.max(1, p - 1);
        else if (raw === 'first') p = 1;
        else if (raw === 'last') p = pages;
        else p = this.evalNum(a.page, { ...ex, target: rt, repeaterOverride: rt }) ?? p;
        st.currentPage = Math.max(1, Math.min(pages, Math.floor(p)));
        break;
      }
      default:
        return;
    }
    await this.refreshRepeater(rt);
  }
}
