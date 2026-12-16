/** Widget libraries: built-in (Default, Forms, Containers, Flowchart, Markup, Icons), project and imported libraries. */
import clsx from 'clsx';
import { ChevronDown, ChevronRight, FolderInput, MoreHorizontal, Plus, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { getWidgetDefinition, parseProject, WIDGET_DEFINITIONS, newId, type LibraryId, type WidgetLibrary, type WidgetLibraryItem, type WidgetType } from '@prototyle/core';
import { ICON_NAMES } from '@prototyle/runtime';
import { Dropdown, IconButton, NamedIcon, RuntimeIcon, Select, type MenuEntry } from '../components';
import { t, useT } from '../i18n';
import { apply, openDialog, promptDialog, showContextMenu, toast, useDocStore, useSelection } from '../store';
import { insertLibraryItem, insertWidget, viewportCenter } from '../commands';
import { DRAG_TYPES, pickFile } from '../canvas/Canvas';
import { DiagramThumb } from './Thumbnail';

export const BUILTIN_LIBRARIES: Array<{ id: LibraryId; label: string }> = [
  { id: 'basic', label: 'Default' },
  { id: 'forms', label: 'Forms' },
  { id: 'containers', label: 'Containers' },
  { id: 'flow', label: 'Flowchart' },
  { id: 'markup', label: 'Markup' },
  { id: 'icons', label: 'Icons' },
];

function matches(q: string, ...texts: Array<string | undefined>): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return texts.some((x) => x && x.toLowerCase().includes(s));
}

export function LibrariesPanel() {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const hasSelection = useSelection((s) => s.ids.length > 0);
  const [lib, setLib] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(['icons']));
  const toggle = (id: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const custom = project?.libraries ?? [];
  const iconList = useMemo(() => ICON_NAMES.filter((n) => matches(query, n, n.replace(/-/g, ' '))), [query]);
  if (!project) return null;
  const sections: Array<{ id: string; label: string; content: React.ReactNode; count: number; custom?: WidgetLibrary }> = [];
  for (const b of BUILTIN_LIBRARIES) {
    if (lib !== 'all' && lib !== b.id) continue;
    if (b.id === 'icons') {
      const shown = query ? iconList : iconList.slice(0, 400);
      sections.push({
        id: b.id,
        label: t(b.label),
        count: iconList.length,
        content: (
          <div className="pe-lib-icons">
            {shown.map((n) => (
              <button
                key={n}
                type="button"
                className="pe-lib-icon"
                title={n}
                draggable={!readOnly}
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_TYPES.icon, n);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => !readOnly && insertWidget('icon', centered(24, 24), { props: { icon: n } })}
              >
                <RuntimeIcon name={n} size={18} />
              </button>
            ))}
            {shown.length < iconList.length && <div className="pe-muted pe-lib-more">{t('Search to find more icons ({n} total)', { n: iconList.length })}</div>}
          </div>
        ),
      });
      continue;
    }
    const defs = WIDGET_DEFINITIONS.filter((d) => d.library === b.id && matches(query, d.label, t(d.label), ...(d.keywords ?? [])));
    sections.push({
      id: b.id,
      label: t(b.label),
      count: defs.length,
      content: (
        <div className="pe-lib-grid">
          {defs.map((d) => (
            <button
              key={d.type}
              type="button"
              className="pe-lib-item"
              data-testid={`lib-${d.type}`}
              title={t(d.label)}
              draggable={!readOnly}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPES.widget, d.type);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => !readOnly && insertBuiltin(d.type)}
            >
              <span className="pe-lib-icon-box">
                <NamedIcon name={d.icon} size={20} strokeWidth={1.5} />
              </span>
              <span className="pe-lib-label">{t(d.label)}</span>
            </button>
          ))}
        </div>
      ),
    });
  }
  for (const l of custom) {
    if (lib !== 'all' && lib !== l.id) continue;
    const items = l.items.filter((i) => matches(query, i.name));
    sections.push({
      id: l.id,
      label: l.name,
      count: items.length,
      custom: l,
      content: (
        <div className="pe-lib-grid">
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              className="pe-lib-item"
              title={it.name}
              draggable={!readOnly}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPES.libraryItem, `${l.id}|${it.id}`);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => !readOnly && insertLibraryItem(it, centered(it.width, it.height))}
              onContextMenu={(e) => {
                e.preventDefault();
                showContextMenu(e.clientX, e.clientY, itemMenu(l, it));
              }}
            >
              <span className="pe-lib-icon-box pe-lib-thumb">{it.thumbnail ? <img src={it.thumbnail} alt="" /> : <DiagramThumb project={project} widgets={it.widgets} rootIds={it.rootIds} width={it.width} height={it.height} box={44} />}</span>
              <span className="pe-lib-label">{it.name}</span>
            </button>
          ))}
          {!items.length && <div className="pe-muted pe-lib-more">{query ? t('No matches') : t('Select widgets and choose "Save as Library Item".')}</div>}
        </div>
      ),
    });
  }
  const libOptions = [{ value: 'all', label: t('All Libraries') }, ...BUILTIN_LIBRARIES.map((b) => ({ value: b.id, label: t(b.label) })), ...custom.map((l) => ({ value: l.id, label: l.name }))];
  return (
    <div className="pe-panel-body pe-libraries">
      <div className="pe-panel-tools">
        <Select value={lib} options={libOptions} onChange={setLib} aria-label={t('Library')} className="pe-lib-select" />
        <Dropdown
          className="pe-icon-btn"
          title={t('Library options')}
          trigger={<MoreHorizontal size={14} />}
          items={() => [
            { label: t('Add Library…'), icon: FolderInput, disabled: readOnly, onSelect: () => void importLibrary() },
            { label: t('New Project Library'), icon: Plus, disabled: readOnly, onSelect: () => newLibrary() },
            { label: t('Save Selection as Library Item…'), disabled: readOnly || !hasSelection, onSelect: () => openDialog('libraryItem') },
          ]}
        />
      </div>
      <div className="pe-search-box">
        <Search size={13} />
        <input className="pe-input" placeholder={t('Search widgets')} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} aria-label={t('Search widgets')} />
        {query && (
          <button type="button" className="pe-icon-btn" onClick={() => setQuery('')} aria-label={t('Clear')}>
            <X size={12} />
          </button>
        )}
      </div>
      <div className="pe-lib-scroll">
        {sections.map((s) =>
          query && !s.count ? null : (
            <section key={s.id} className={clsx('pe-lib-section', collapsed.has(s.id) && !query && 'pe-collapsed')}>
              <header
                className="pe-lib-head"
                onClick={() => toggle(s.id)}
                onContextMenu={(e) => {
                  if (!s.custom) return;
                  e.preventDefault();
                  showContextMenu(e.clientX, e.clientY, libraryMenu(s.custom));
                }}
              >
                {collapsed.has(s.id) && !query ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                <span>{s.label}</span>
                <span className="pe-muted pe-lib-count">{s.count}</span>
              </header>
              {(!collapsed.has(s.id) || query) && s.content}
            </section>
          ),
        )}
      </div>
    </div>
  );
}

function centered(w: number, h: number) {
  const c = viewportCenter();
  return { x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2) };
}

function insertBuiltin(type: WidgetType) {
  const def = getWidgetDefinition(type);
  insertWidget(type, centered(def.width, def.height));
}

function newLibrary() {
  apply(t('New Library'), (p) => {
    p.libraries.push({ id: newId(), name: t('Library {n}', { n: p.libraries.length + 1 }), items: [], source: 'project' });
  });
}

function libraryMenu(l: WidgetLibrary): MenuEntry[] {
  return [
    {
      label: t('Rename'),
      onSelect: async () => {
        const name = await promptDialog(t('Rename Library'), l.name);
        if (name) apply(t('Rename Library'), (p) => void (p.libraries.find((x) => x.id === l.id)!.name = name));
      },
    },
    { label: t('Remove Library'), danger: true, onSelect: () => apply(t('Remove Library'), (p) => void (p.libraries = p.libraries.filter((x) => x.id !== l.id))) },
  ];
}

function itemMenu(l: WidgetLibrary, it: WidgetLibraryItem): MenuEntry[] {
  return [
    { label: t('Insert'), onSelect: () => insertLibraryItem(it, centered(it.width, it.height)) },
    {
      label: t('Rename'),
      onSelect: async () => {
        const name = await promptDialog(t('Rename Library Item'), it.name);
        if (name) apply(t('Rename Library Item'), (p) => void (p.libraries.find((x) => x.id === l.id)!.items.find((x) => x.id === it.id)!.name = name));
      },
    },
    {
      label: t('Delete'),
      danger: true,
      onSelect: () =>
        apply(t('Delete Library Item'), (p) => {
          const lib = p.libraries.find((x) => x.id === l.id)!;
          lib.items = lib.items.filter((x) => x.id !== it.id);
        }),
    },
  ];
}

/** Import libraries from a .prototyle file. Pages without libraries become one item per page. */
export async function importLibrary(file?: File | null): Promise<void> {
  const f = file ?? (await pickFile('.prototyle,application/json'));
  if (!f) return;
  try {
    const src = parseProject(await f.text());
    let libs: WidgetLibrary[] = src.libraries.map((l) => ({ ...l, id: newId(), source: 'imported' as const }));
    if (!libs.length || libs.every((l) => !l.items.length)) {
      const items: WidgetLibraryItem[] = Object.values(src.pages)
        .filter((p) => p.kind === 'page' && p.rootIds.length)
        .sort((a, b) => a.order - b.order)
        .map((p) => {
          let x1 = Infinity;
          let y1 = Infinity;
          let x2 = -Infinity;
          let y2 = -Infinity;
          for (const id of p.rootIds) {
            const w = p.widgets[id]!;
            x1 = Math.min(x1, w.x);
            y1 = Math.min(y1, w.y);
            x2 = Math.max(x2, w.x + w.width);
            y2 = Math.max(y2, w.y + w.height);
          }
          const widgets = JSON.parse(JSON.stringify(p.widgets)) as typeof p.widgets;
          // Group children are stored in diagram coordinates; panel/repeater children are relative.
          for (const w of Object.values(widgets)) {
            const parent = w.parentId ? widgets[w.parentId.split(':')[0]!] : undefined;
            if (!w.parentId || parent?.type === 'group') {
              w.x -= x1;
              w.y -= y1;
            }
          }
          return { id: newId(), name: p.name, widgets, rootIds: p.rootIds.slice(), width: Math.round(x2 - x1), height: Math.round(y2 - y1) };
        });
      libs = [{ id: newId(), name: src.name || f.name.replace(/\.[^.]+$/, ''), items, source: 'imported' }];
    }
    apply(t('Add Library'), (p) => {
      p.libraries.push(...libs);
      // Images used by the library come along.
      for (const [id, a] of Object.entries(src.assets ?? {})) if (!p.assets[id]) p.assets[id] = a;
      for (const [id, m] of Object.entries(src.masters ?? {})) if (!p.masters[id]) p.masters[id] = m;
    });
    toast(t('Library added'), 'success');
  } catch (err) {
    toast(t('Could not read library: {error}', { error: (err as Error).message }), 'error');
  }
}
