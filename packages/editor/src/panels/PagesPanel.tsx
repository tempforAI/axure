/** Pages tree: folders, add / rename / delete / duplicate, drag reorder & nest, double-click to open. */
import { FileText, Folder, FolderOpen, FolderPlus, GitBranch, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { addPage, createAction, createInteraction, createWidget, moveTreeItem, type Id, type Page } from '@prototyle/core';
import { IconButton, Tree, type MenuEntry, type TreeNode } from '../components';
import { t, useT } from '../i18n';
import { apply, openDialog, showContextMenu, syncConnectors, useDocStore, useViewport } from '../store';
import { deletePage, duplicatePageCmd, newPage, openPage, openPreview, renamePage } from '../commands';

export function buildTree<T extends { id: Id; name: string; parentId: Id | null; order: number; kind: string }>(items: Record<Id, T>, filter: string, make: (item: T, children: TreeNode<T>[] | undefined) => TreeNode<T>): TreeNode<T>[] {
  const f = filter.trim().toLowerCase();
  const build = (parentId: Id | null): TreeNode<T>[] => {
    const out: TreeNode<T>[] = [];
    for (const it of Object.values(items)
      .filter((i) => i.parentId === parentId)
      .sort((a, b) => a.order - b.order)) {
      const children = it.kind === 'folder' || Object.values(items).some((x) => x.parentId === it.id) ? build(it.id) : undefined;
      if (f && !it.name.toLowerCase().includes(f) && !(children && children.length)) continue;
      out.push(make(it, children));
    }
    return out;
  };
  return build(null);
}

/** Map a Tree drop (before/after/inside) to moveTreeItem(parentId, index). */
export function dropToMove<T extends { id: Id; parentId: Id | null; order: number; kind: string }>(items: Record<Id, T>, targetId: Id, pos: 'before' | 'after' | 'inside'): { parentId: Id | null; index: number } {
  const target = items[targetId]!;
  if (pos === 'inside') {
    const n = Object.values(items).filter((i) => i.parentId === targetId).length;
    return { parentId: targetId, index: n };
  }
  const sibs = Object.values(items)
    .filter((i) => i.parentId === target.parentId)
    .sort((a, b) => a.order - b.order);
  const idx = sibs.findIndex((s) => s.id === targetId);
  return { parentId: target.parentId, index: pos === 'before' ? idx : idx + 1 };
}

export function PagesPanel() {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const dref = useViewport((s) => s.diagram);
  const [filter, setFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(project ? Object.values(project.pages).filter((p) => p.kind === 'folder').map((p) => p.id) : []));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const pages = project?.pages;
  const nodes = useMemo(
    () =>
      pages
        ? buildTree(pages, filter, (p: Page, children) => ({
            id: p.id,
            label: p.name,
            icon: p.kind === 'folder' ? expanded.has(p.id) ? <FolderOpen size={14} /> : <Folder size={14} /> : p.diagramType === 'flowchart' ? <GitBranch size={14} /> : <FileText size={14} />,
            children,
            expandable: p.kind === 'folder',
            container: true,
            draggable: !readOnly,
            data: p,
          }))
        : [],
    [pages, filter, expanded, readOnly],
  );
  if (!project) return null;
  const current = dref?.kind === 'page' ? dref.id : null;
  const selected = sel && project.pages[sel] ? sel : current;
  const add = (kind: 'page' | 'folder', diagramType?: 'flowchart') => {
    const base = selected ? project.pages[selected] : undefined;
    const parent = base ? (base.kind === 'folder' ? base.id : base.parentId) : null;
    const id = newPage(parent, base && base.kind !== 'folder' ? base.id : undefined, kind);
    if (id && diagramType) apply(t('Add Flow Page'), (p) => void (p.pages[id]!.diagramType = diagramType));
    if (id) {
      if (parent) setExpanded((s) => new Set(s).add(parent));
      setSel(id);
      setRenaming(id);
    }
  };
  const menu = (id: Id): MenuEntry[] => {
    const p = project.pages[id]!;
    return [
      ...(p.kind === 'page' ? [{ label: t('Open'), onSelect: () => openPage(id) }, { label: t('Preview Page'), onSelect: () => openPreview(id) }, 'separator' as const] : []),
      { label: t('Add Page'), disabled: readOnly, onSelect: () => (setSel(id), add('page')) },
      { label: t('Add Child Page'), disabled: readOnly, onSelect: () => {
        const nid = newPage(id, undefined, 'page');
        if (nid) setExpanded((s) => new Set(s).add(id)), setRenaming(nid);
      } },
      { label: t('Add Folder'), disabled: readOnly, onSelect: () => (setSel(id), add('folder')) },
      { label: t('Add Flowchart Page'), disabled: readOnly, onSelect: () => (setSel(id), add('page', 'flowchart')) },
      'separator',
      { label: t('Rename'), shortcut: 'F2', disabled: readOnly, onSelect: () => setRenaming(id) },
      ...(p.kind === 'page' ? [{ label: t('Duplicate'), disabled: readOnly, onSelect: () => duplicatePageCmd(id) }] : []),
      {
        label: t('Diagram Type'),
        disabled: readOnly || p.kind !== 'page',
        submenu: [
          { label: t('Wireframe'), checked: p.diagramType !== 'flowchart', onSelect: () => apply(t('Change Diagram Type'), (d) => void (d.pages[id]!.diagramType = 'wireframe')) },
          { label: t('Flowchart'), checked: p.diagramType === 'flowchart', onSelect: () => apply(t('Change Diagram Type'), (d) => void (d.pages[id]!.diagramType = 'flowchart')) },
        ],
      },
      {
        label: t('Move'),
        disabled: readOnly,
        submenu: [
          { label: t('Move Up'), onSelect: () => move(id, -1) },
          { label: t('Move Down'), onSelect: () => move(id, 1) },
          { label: t('Indent'), onSelect: () => indent(id, 1) },
          { label: t('Outdent'), onSelect: () => indent(id, -1) },
        ],
      },
      'separator',
      { label: t('Delete'), danger: true, disabled: readOnly, onSelect: () => void deletePage(id) },
    ];
  };
  const move = (id: Id, dir: -1 | 1) =>
    apply(t('Move Page'), (d) => {
      const p = d.pages[id]!;
      const sibs = Object.values(d.pages)
        .filter((x) => x.parentId === p.parentId)
        .sort((a, b) => a.order - b.order);
      const i = sibs.findIndex((s) => s.id === id);
      moveTreeItem(d.pages, id, p.parentId, Math.max(0, Math.min(sibs.length - 1, i + dir)) + (dir > 0 ? 1 : 0));
    });
  const indent = (id: Id, dir: -1 | 1) =>
    apply(t('Move Page'), (d) => {
      const p = d.pages[id]!;
      if (dir > 0) {
        const sibs = Object.values(d.pages)
          .filter((x) => x.parentId === p.parentId)
          .sort((a, b) => a.order - b.order);
        const i = sibs.findIndex((s) => s.id === id);
        const prev = sibs[i - 1];
        if (!prev) return;
        moveTreeItem(d.pages, id, prev.id, Object.values(d.pages).filter((x) => x.parentId === prev.id).length);
      } else if (p.parentId) {
        const parent = d.pages[p.parentId]!;
        const sibs = Object.values(d.pages)
          .filter((x) => x.parentId === parent.parentId)
          .sort((a, b) => a.order - b.order);
        moveTreeItem(d.pages, id, parent.parentId, sibs.findIndex((s) => s.id === parent.id) + 1);
      }
    });
  return (
    <div className="pe-panel-body pe-pages">
      <div className="pe-panel-tools">
        {searching ? (
          <input className="pe-input pe-panel-search" autoFocus placeholder={t('Search pages')} value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && (setFilter(''), setSearching(false)))} onBlur={() => !filter && setSearching(false)} />
        ) : (
          <span className="pe-spacer" />
        )}
        <IconButton icon={Search} title={t('Search')} size={14} onClick={() => setSearching(!searching)} />
        {!readOnly && <IconButton icon={Plus} title={t('Add Page')} size={14} onClick={() => add('page')} />}
        {!readOnly && <IconButton icon={FolderPlus} title={t('Add Folder')} size={14} onClick={() => add('folder')} />}
        <IconButton icon={GitBranch} title={t('Generate Flowchart from Pages')} size={14} disabled={readOnly} onClick={() => openDialog('confirm', { message: t('Add a flowchart page that links all pages?'), resolve: (v: unknown) => v && generateSitemap() })} />
      </div>
      <Tree
        nodes={nodes}
        selected={selected ? [selected] : []}
        expanded={filter ? new Set(Object.keys(project.pages)) : expanded}
        onToggle={(id) => setExpanded((s) => {
          const n = new Set(s);
          if (n.has(id)) n.delete(id);
          else n.add(id);
          return n;
        })}
        onSelect={(id) => {
          setSel(id);
          if (project.pages[id]?.kind === 'page') openPage(id);
        }}
        onOpen={(id) => {
          if (project.pages[id]?.kind === 'page') openPage(id);
          else setExpanded((s) => {
            const n = new Set(s);
            if (n.has(id)) n.delete(id);
            else n.add(id);
            return n;
          });
        }}
        renamingId={renaming}
        onRename={(id, name) => renamePage(id, name)}
        onRenameEnd={() => setRenaming(null)}
        onContextMenu={(id, e) => {
          setSel(id);
          showContextMenu(e.clientX, e.clientY, menu(id));
        }}
        onDrop={(dragId, targetId, pos) => {
          if (readOnly) return;
          const target = project.pages[targetId];
          if (!target) return;
          const realPos = pos === 'inside' && target.kind !== 'folder' && target.kind !== 'page' ? 'after' : pos;
          const { parentId, index } = dropToMove(project.pages, targetId, realPos);
          apply(t('Move Page'), (d) => moveTreeItem(d.pages, dragId, parentId, index));
          if (realPos === 'inside') setExpanded((s) => new Set(s).add(targetId));
        }}
        dragType="application/x-prototyle-page"
        emptyText={filter ? t('No matching pages') : t('No pages')}
      />
    </div>
  );
}

/** Flowchart page with one box per page, connected parent → child (Axure "Generate Flow Diagram"). */
function generateSitemap(): void {
  const project = useDocStore.getState().project;
  if (!project) return;
  let newId: Id | null = null;
  apply(t('Generate Flowchart'), (p) => {
    const flat: Array<{ page: Page; depth: number; row: number }> = [];
    const walk = (parentId: Id | null, depth: number) => {
      for (const pg of Object.values(project.pages)
        .filter((x) => x.parentId === parentId)
        .sort((a, b) => a.order - b.order)) {
        if (pg.kind === 'page') flat.push({ page: pg, depth, row: flat.length });
        walk(pg.id, depth + (pg.kind === 'page' ? 1 : 0));
      }
    };
    walk(null, 0);
    const page = addPage(p as never, t('Sitemap'), null, undefined, 'page') as Page;
    page.diagramType = 'flowchart';
    newId = page.id;
    const boxes = new Map<Id, Id>();
    for (const f of flat) {
      const w = createWidget('flowDocument', { x: 60 + f.depth * 200, y: 40 + f.row * 90, width: 140, height: 56, text: f.page.name });
      const action = createAction('openLink');
      if (action.type === 'openLink') action.destination = { kind: 'page', pageId: f.page.id };
      w.interactions = [createInteraction('onClick', [action])];
      page.widgets[w.id] = w;
      page.rootIds.push(w.id);
      boxes.set(f.page.id, w.id);
    }
    for (const f of flat) {
      let parentId = f.page.parentId;
      while (parentId && !boxes.has(parentId)) parentId = project.pages[parentId]?.parentId ?? null;
      const from = parentId ? boxes.get(parentId) : undefined;
      const to = boxes.get(f.page.id);
      if (!from || !to) continue;
      const c = createWidget('connector', { props: { from: { widgetId: from, anchor: { x: 0.5, y: 1 }, arrow: 'none' }, to: { widgetId: to, anchor: { x: 0, y: 0.5 }, arrow: 'arrow' }, lineStyle: 'elbow' } });
      page.widgets[c.id] = c;
      page.rootIds.push(c.id);
    }
    syncConnectors(page);
  });
  if (newId) openPage(newId);
}
