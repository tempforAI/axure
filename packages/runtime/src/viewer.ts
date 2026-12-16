import { pageTree, type Page, type Project, type Widget } from '@prototyle/core';
import { iconSvg } from './icons';
import { Player, type PlayerOptions } from './player/player';

export interface ViewerOptions {
  startPageId?: string;
  showSitemap?: boolean;
  showNotes?: boolean;
  watermark?: boolean;
  onPageChange?(pageId: string): void;
  /** Extra panel content (e.g. comments) shown under the notes for a page. */
  commentsSlot?: (pageId: string) => HTMLElement | null;
  variables?: Record<string, string>;
  viewId?: string | 'auto' | null;
  hostWindow?: Window;
  onOpenUrl?: PlayerOptions['onOpenUrl'];
  /** Initial zoom: 'fit' scales the page down to the available width. */
  scale?: 'fit' | number;
}

export interface ViewerHandle {
  player: Player;
  goToPage(pageId: string): void;
  destroy(): void;
}

const CSS = `
.pty-viewer{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-height:0;font:13px/1.4 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#1f2329;background:#f4f5f7;overflow:hidden;box-sizing:border-box}
.pty-viewer *{box-sizing:border-box}
.pty-topbar{flex:0 0 46px;display:flex;align-items:center;gap:6px;padding:0 10px;background:#fff;border-bottom:1px solid #e6e8eb;min-width:0}
.pty-title{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px}
.pty-title span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pty-project{color:#8f959e;font-weight:500}
.pty-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;min-width:30px;padding:0 8px;border:1px solid transparent;border-radius:7px;background:transparent;color:#3b4049;font:inherit;cursor:pointer}
.pty-btn:hover{background:#f0f1f3}
.pty-btn.pty-on{background:#e8efff;color:#2f5fe0}
.pty-btn svg{width:16px;height:16px}
.pty-btn:disabled{opacity:.35;cursor:default;background:transparent}
.pty-select{height:30px;border:1px solid #dfe1e5;border-radius:7px;background:#fff;color:#1f2329;font:inherit;padding:0 6px;cursor:pointer}
.pty-sep{width:1px;height:20px;background:#e6e8eb;margin:0 2px}
.pty-body{flex:1 1 auto;display:flex;min-height:0}
.pty-sitemap{flex:0 0 248px;display:flex;flex-direction:column;background:#fff;border-right:1px solid #e6e8eb;min-height:0}
.pty-sitemap.pty-hidden,.pty-notes.pty-hidden{display:none}
.pty-search{margin:10px 10px 6px;height:32px;border:1px solid #dfe1e5;border-radius:8px;padding:0 10px;font:inherit;outline:none;background:#f7f8fa}
.pty-search:focus{border-color:#3370ff;background:#fff}
.pty-tree{flex:1 1 auto;overflow:auto;padding:4px 8px 12px}
.pty-node{display:flex;align-items:center;gap:6px;height:30px;padding:0 8px;border-radius:7px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#3b4049}
.pty-node:hover{background:#f2f3f5}
.pty-node.pty-active{background:#e8efff;color:#2f5fe0;font-weight:600}
.pty-node svg{flex:0 0 14px;width:14px;height:14px;opacity:.7}
.pty-folder{cursor:default;color:#8f959e;font-size:12px;font-weight:600}
.pty-folder:hover{background:transparent}
.pty-empty{padding:14px;color:#8f959e;font-size:12px}
.pty-stage{flex:1 1 auto;position:relative;min-width:0;background:#fff}
.pty-notes{flex:0 0 300px;display:flex;flex-direction:column;background:#fff;border-left:1px solid #e6e8eb;overflow:auto;padding:14px 16px}
.pty-notes h3{margin:4px 0 10px;font-size:14px}
.pty-notes h4{margin:14px 0 6px;font-size:12px;color:#8f959e;text-transform:uppercase;letter-spacing:.04em}
.pty-note{padding:8px 10px;border-radius:8px;background:#f7f8fa;margin-bottom:8px;cursor:default}
.pty-note b{display:block;margin-bottom:3px}
.pty-note-field{color:#646a73;font-size:12px;margin-top:4px;white-space:pre-wrap}
.pty-note-field i{font-style:normal;color:#8f959e}
.pty-note.pty-widget-note{cursor:pointer}
.pty-note.pty-widget-note:hover{background:#eef3ff}
.pty-watermark{position:absolute;right:16px;bottom:16px;display:flex;align-items:center;gap:6px;padding:6px 12px 6px 8px;border-radius:999px;background:rgba(31,35,41,.86);color:#fff;font-size:12px;font-weight:600;letter-spacing:.01em;pointer-events:none;z-index:20;box-shadow:0 4px 14px rgba(0,0,0,.18)}
.pty-watermark i{display:inline-block;width:16px;height:16px;border-radius:5px;background:linear-gradient(135deg,#5b8cff,#8f5bff)}
.pty-flash{outline:2px solid #ff8a00!important;outline-offset:2px;transition:outline-color .3s}
@media (max-width:720px){.pty-sitemap{position:absolute;top:46px;bottom:0;left:0;z-index:30;box-shadow:4px 0 16px rgba(0,0,0,.12)}.pty-notes{position:absolute;top:46px;bottom:0;right:0;z-index:30;box-shadow:-4px 0 16px rgba(0,0,0,.12)}.pty-project{display:none}}
`;

function injectCss(doc: Document): void {
  if (doc.getElementById('pty-viewer-css')) return;
  const style = doc.createElement('style');
  style.id = 'pty-viewer-css';
  style.textContent = CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function iconButton(doc: Document, icon: string, title: string): HTMLButtonElement {
  const b = el(doc, 'button', 'pty-btn');
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.innerHTML = iconSvg(icon, { strokeWidth: 2 });
  return b;
}

function hasNotes(notes: Record<string, string> | undefined): boolean {
  return !!notes && Object.values(notes).some((v) => v && String(v).trim());
}

/**
 * Mount a prototype viewer: collapsible sitemap with search, top bar with page name,
 * adaptive view and zoom controls, a notes panel and an optional watermark badge.
 */
export function mountPrototypeViewer(container: HTMLElement, project: Project, opts: ViewerOptions = {}): ViewerHandle {
  const doc = container.ownerDocument;
  const win = opts.hostWindow ?? doc.defaultView ?? window;
  injectCss(doc);
  const root = el(doc, 'div', 'pty-viewer');
  const top = el(doc, 'div', 'pty-topbar');
  const body = el(doc, 'div', 'pty-body');
  const sitemap = el(doc, 'aside', 'pty-sitemap');
  const stage = el(doc, 'main', 'pty-stage');
  const notes = el(doc, 'aside', 'pty-notes');
  body.append(sitemap, stage, notes);
  root.append(top, body);
  container.appendChild(root);

  // ---------------------------------------------------------------- top bar
  const toggleMap = iconButton(doc, 'menu', 'Pages');
  const title = el(doc, 'div', 'pty-title');
  const projectName = el(doc, 'span', 'pty-project', project.name);
  const slash = el(doc, 'span', 'pty-project', '/');
  const pageName = el(doc, 'span');
  title.append(projectName, slash, pageName);
  const prevBtn = iconButton(doc, 'chevronleft', 'Previous page');
  const nextBtn = iconButton(doc, 'chevronright', 'Next page');
  const viewSelect = el(doc, 'select', 'pty-select');
  viewSelect.title = 'Adaptive view';
  const scaleSelect = el(doc, 'select', 'pty-select');
  scaleSelect.title = 'Zoom';
  for (const [v, label] of [['fit', 'Fit'], ['0.5', '50%'], ['0.75', '75%'], ['1', '100%'], ['1.5', '150%'], ['2', '200%']] as const) {
    const o = el(doc, 'option', '', label);
    o.value = v;
    scaleSelect.appendChild(o);
  }
  const notesBtn = iconButton(doc, 'file', 'Notes');
  top.append(toggleMap, title, prevBtn, nextBtn, el(doc, 'div', 'pty-sep'), viewSelect, scaleSelect, notesBtn);

  const views = project.adaptiveViews ?? [];
  if (views.length) {
    for (const [v, label] of [['auto', 'Auto'], ['base', 'Base'], ...views.map((x) => [x.id, x.name] as const)] as Array<readonly [string, string]>) {
      const o = el(doc, 'option', '', label);
      o.value = v;
      viewSelect.appendChild(o);
    }
  } else viewSelect.style.display = 'none';

  let sitemapOpen = opts.showSitemap !== false;
  let notesOpen = !!opts.showNotes;
  const syncPanels = () => {
    sitemap.classList.toggle('pty-hidden', !sitemapOpen);
    notes.classList.toggle('pty-hidden', !notesOpen);
    toggleMap.classList.toggle('pty-on', sitemapOpen);
    notesBtn.classList.toggle('pty-on', notesOpen);
  };

  // ---------------------------------------------------------------- watermark
  if (opts.watermark) {
    const wm = el(doc, 'div', 'pty-watermark');
    wm.append(el(doc, 'i'), doc.createTextNode('Made with Prototyle'));
    stage.appendChild(wm);
  }

  // ---------------------------------------------------------------- player
  const orderedPages = pageTree(project.pages).filter((e) => e.item.kind === 'page').map((e) => e.item);
  let scaleMode: 'fit' | number = opts.scale ?? 'fit';
  scaleSelect.value = String(scaleMode);
  const player = new Player({
    project,
    container: stage,
    pageId: opts.startPageId,
    viewId: opts.viewId ?? 'auto',
    variables: opts.variables,
    hostWindow: win,
    onOpenUrl: opts.onOpenUrl,
    onNavigate: (id) => {
      onPage(id);
      opts.onPageChange?.(id);
    },
  });
  if (views.length) viewSelect.value = opts.viewId === null ? 'base' : (opts.viewId ?? 'auto');

  const applyScale = () => {
    if (scaleMode === 'fit') {
      const avail = (stage.clientWidth || win.innerWidth || 0) - 4;
      const w = player.pageContentSize.width;
      player.setScale(w > 0 && avail > 0 ? Math.min(1, avail / w) : 1);
    } else player.setScale(scaleMode);
  };

  // ---------------------------------------------------------------- sitemap
  const search = el(doc, 'input', 'pty-search');
  search.type = 'search';
  search.placeholder = 'Search pages';
  const tree = el(doc, 'div', 'pty-tree');
  sitemap.append(search, tree);
  const renderTree = () => {
    tree.textContent = '';
    const q = search.value.trim().toLowerCase();
    const entries = pageTree(project.pages).filter((e) => !q || (e.item.kind === 'page' && e.item.name.toLowerCase().includes(q)));
    if (!entries.length) {
      tree.appendChild(el(doc, 'div', 'pty-empty', 'No pages found'));
      return;
    }
    for (const { item, depth } of entries) {
      const node = el(doc, 'div', item.kind === 'folder' ? 'pty-node pty-folder' : 'pty-node');
      node.style.paddingLeft = `${8 + (q ? 0 : depth) * 14}px`;
      node.innerHTML = iconSvg(item.kind === 'folder' ? 'folder' : 'file');
      node.appendChild(doc.createTextNode(item.name));
      node.title = item.name;
      if (item.kind === 'page') {
        node.setAttribute('data-page-id', item.id);
        if (item.id === player.currentPageId) node.classList.add('pty-active');
        node.addEventListener('click', () => {
          player.goToPage(item.id);
          if ((stage.clientWidth || 1000) < 500) {
            sitemapOpen = false;
            syncPanels();
          }
        });
      }
      tree.appendChild(node);
    }
  };
  search.addEventListener('input', renderTree);

  // ---------------------------------------------------------------- notes
  const nameOf = (w: Widget) => w.name || w.type;
  const renderNotes = (page: Page | undefined) => {
    notes.textContent = '';
    if (!page) return;
    notes.appendChild(el(doc, 'h3', '', page.name));
    const fields = project.noteFields ?? [];
    const fieldBlock = (n: Record<string, string>, parent: HTMLElement) => {
      for (const f of fields) {
        const v = n[f.id];
        if (!v || !String(v).trim()) continue;
        const row = el(doc, 'div', 'pty-note-field');
        row.append(el(doc, 'i', '', `${f.name}: `), doc.createTextNode(String(v)));
        parent.appendChild(row);
      }
      for (const [k, v] of Object.entries(n)) {
        if (fields.some((f) => f.id === k) || !v || !String(v).trim()) continue;
        const row = el(doc, 'div', 'pty-note-field');
        row.append(el(doc, 'i', '', `${k}: `), doc.createTextNode(String(v)));
        parent.appendChild(row);
      }
    };
    if (hasNotes(page.notes)) {
      notes.appendChild(el(doc, 'h4', '', 'Page notes'));
      const box = el(doc, 'div', 'pty-note');
      fieldBlock(page.notes, box);
      notes.appendChild(box);
    }
    const widgetNotes = Object.values(page.widgets).filter((w) => hasNotes(w.notes));
    if (widgetNotes.length) {
      notes.appendChild(el(doc, 'h4', '', 'Widget notes'));
      widgetNotes.forEach((w, i) => {
        const box = el(doc, 'div', 'pty-note pty-widget-note');
        box.appendChild(el(doc, 'b', '', `${i + 1}. ${nameOf(w)}`));
        fieldBlock(w.notes, box);
        box.addEventListener('click', () => {
          const target = player.widgetElement(w.id);
          if (!target) return;
          target.scrollIntoView?.({ block: 'center', inline: 'center', behavior: 'smooth' });
          target.classList.add('pty-flash');
          setTimeout(() => target.classList.remove('pty-flash'), 1400);
        });
        notes.appendChild(box);
      });
    }
    if (!hasNotes(page.notes) && !widgetNotes.length) notes.appendChild(el(doc, 'div', 'pty-empty', 'No notes on this page'));
    const slot = opts.commentsSlot?.(page.id);
    if (slot) {
      notes.appendChild(el(doc, 'h4', '', 'Comments'));
      notes.appendChild(slot);
    }
  };

  // ---------------------------------------------------------------- page change
  const onPage = (id: string) => {
    const page = project.pages[id];
    pageName.textContent = page?.name ?? '';
    const idx = orderedPages.findIndex((p) => p.id === id);
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx < 0 || idx >= orderedPages.length - 1;
    for (const n of Array.from(tree.querySelectorAll('.pty-node[data-page-id]'))) n.classList.toggle('pty-active', n.getAttribute('data-page-id') === id);
    renderNotes(page);
    applyScale();
  };

  toggleMap.addEventListener('click', () => {
    sitemapOpen = !sitemapOpen;
    syncPanels();
    applyScale();
  });
  notesBtn.addEventListener('click', () => {
    notesOpen = !notesOpen;
    syncPanels();
    applyScale();
  });
  prevBtn.addEventListener('click', () => {
    const idx = orderedPages.findIndex((p) => p.id === player.currentPageId);
    if (idx > 0) player.goToPage(orderedPages[idx - 1]!.id);
  });
  nextBtn.addEventListener('click', () => {
    const idx = orderedPages.findIndex((p) => p.id === player.currentPageId);
    if (idx >= 0 && idx < orderedPages.length - 1) player.goToPage(orderedPages[idx + 1]!.id);
  });
  viewSelect.addEventListener('change', () => {
    const v = viewSelect.value;
    player.setAdaptiveView(v === 'auto' ? 'auto' : v === 'base' ? null : v);
    applyScale();
  });
  scaleSelect.addEventListener('change', () => {
    scaleMode = scaleSelect.value === 'fit' ? 'fit' : Number(scaleSelect.value);
    applyScale();
  });

  const onResize = () => scaleMode === 'fit' && applyScale();
  let ro: ResizeObserver | null = null;
  const RO = (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
  if (RO) {
    ro = new RO(onResize);
    ro.observe(stage);
  } else win.addEventListener('resize', onResize);

  syncPanels();
  renderTree();
  onPage(player.currentPageId);

  return {
    player,
    goToPage: (id: string) => player.goToPage(id),
    destroy: () => {
      ro?.disconnect();
      win.removeEventListener('resize', onResize);
      player.destroy();
      root.remove();
    },
  };
}
