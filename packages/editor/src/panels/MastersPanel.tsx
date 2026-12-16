/** Masters: tree with folders, drag to canvas to create instances, behaviors and usage report. */
import { Copy, Folder, FolderOpen, FolderPlus, Layers, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { moveTreeItem, newId, reidWidgets, type Id, type Master, type MasterBehavior } from '@prototyle/core';
import { IconButton, Tree, type MenuEntry } from '../components';
import { t, useT } from '../i18n';
import { apply, openDialog, showContextMenu, useDocStore, useViewport } from '../store';
import { deleteMaster, insertMasterInstance, newMaster, openMaster, renameMaster } from '../commands';
import { DRAG_TYPES } from '../canvas/Canvas';
import { buildTree, dropToMove } from './PagesPanel';

export const BEHAVIOR_LABELS: Record<MasterBehavior, string> = {
  anywhere: 'Place Anywhere',
  lockToLocation: 'Lock to Master Location',
  breakAway: 'Break Away from Master',
};

export function MastersPanel() {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const dref = useViewport((s) => s.diagram);
  const [filter, setFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const masters = project?.masters;
  const nodes = useMemo(
    () =>
      masters
        ? buildTree(masters, filter, (m: Master, children) => ({
            id: m.id,
            label: m.name,
            icon: m.kind === 'folder' ? expanded.has(m.id) ? <FolderOpen size={14} /> : <Folder size={14} /> : <Layers size={14} />,
            children,
            expandable: m.kind === 'folder',
            container: m.kind === 'folder',
            draggable: true,
            data: m,
            trailing: m.kind === 'master' && m.behavior !== 'anywhere' ? <span className="pe-badge" title={t(BEHAVIOR_LABELS[m.behavior])}>{m.behavior === 'lockToLocation' ? 'L' : 'B'}</span> : undefined,
          }))
        : [],
    [masters, filter, expanded],
  );
  if (!project) return null;
  const current = dref?.kind === 'master' ? dref.id : null;
  const selected = sel && project.masters[sel] ? sel : current;
  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const add = (kind: 'master' | 'folder', parent?: Id | null) => {
    const base = selected ? project.masters[selected] : undefined;
    const p = parent !== undefined ? parent : base ? (base.kind === 'folder' ? base.id : base.parentId) : null;
    const id = newMaster(p, kind);
    if (id) {
      if (p) setExpanded((s) => new Set(s).add(p));
      setSel(id);
      setRenaming(id);
    }
  };
  const menu = (id: Id): MenuEntry[] => {
    const m = project.masters[id]!;
    if (m.kind === 'folder')
      return [
        { label: t('Add Master'), disabled: readOnly, onSelect: () => add('master', id) },
        { label: t('Add Folder'), disabled: readOnly, onSelect: () => add('folder', id) },
        'separator',
        { label: t('Rename'), disabled: readOnly, onSelect: () => setRenaming(id) },
        { label: t('Delete'), danger: true, disabled: readOnly, onSelect: () => void deleteMaster(id) },
      ];
    return [
      { label: t('Open'), onSelect: () => openMaster(id) },
      { label: t('Add to Current Page'), disabled: readOnly || dref?.kind !== 'page', onSelect: () => insertMasterInstance(id) },
      'separator',
      { label: t('Add Master'), disabled: readOnly, onSelect: () => add('master') },
      { label: t('Add Folder'), disabled: readOnly, onSelect: () => add('folder') },
      { label: t('Rename'), disabled: readOnly, onSelect: () => setRenaming(id) },
      { label: t('Duplicate'), icon: Copy, disabled: readOnly, onSelect: () => duplicateMaster(id) },
      {
        label: t('Drop Behavior'),
        disabled: readOnly,
        submenu: (Object.keys(BEHAVIOR_LABELS) as MasterBehavior[]).map((b) => ({
          label: t(BEHAVIOR_LABELS[b]),
          checked: m.behavior === b,
          onSelect: () => apply(t('Change Master Behavior'), (p) => void (p.masters[id]!.behavior = b)),
        })),
      },
      { label: t('Usage Report…'), onSelect: () => openDialog('masterUsage', { masterId: id }) },
      'separator',
      { label: t('Delete'), danger: true, disabled: readOnly, onSelect: () => void deleteMaster(id) },
    ];
  };
  return (
    <div className="pe-panel-body pe-masters">
      <div className="pe-panel-tools">
        {searching ? (
          <input className="pe-input pe-panel-search" autoFocus placeholder={t('Search masters')} value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && (setFilter(''), setSearching(false)))} onBlur={() => !filter && setSearching(false)} />
        ) : (
          <span className="pe-spacer" />
        )}
        <IconButton icon={Search} title={t('Search')} size={14} onClick={() => setSearching(!searching)} />
        {!readOnly && <IconButton icon={Plus} title={t('Add Master')} size={14} onClick={() => add('master')} />}
        {!readOnly && <IconButton icon={FolderPlus} title={t('Add Folder')} size={14} onClick={() => add('folder')} />}
      </div>
      <Tree
        nodes={nodes}
        selected={selected ? [selected] : []}
        expanded={filter ? new Set(Object.keys(project.masters)) : expanded}
        onToggle={toggle}
        onSelect={(id) => setSel(id)}
        onOpen={(id) => (project.masters[id]?.kind === 'master' ? openMaster(id) : toggle(id))}
        renamingId={renaming}
        onRename={(id, name) => renameMaster(id, name)}
        onRenameEnd={() => setRenaming(null)}
        onContextMenu={(id, e) => {
          setSel(id);
          showContextMenu(e.clientX, e.clientY, menu(id));
        }}
        onDragStart={(id, e) => {
          if (project.masters[id]?.kind === 'master') {
            e.dataTransfer.setData(DRAG_TYPES.master, id);
            e.dataTransfer.effectAllowed = 'copyMove';
          }
        }}
        onDrop={(dragId, targetId, pos) => {
          if (readOnly) return;
          const target = project.masters[targetId];
          if (!target) return;
          const realPos = pos === 'inside' && target.kind !== 'folder' ? 'after' : pos;
          const { parentId, index } = dropToMove(project.masters, targetId, realPos);
          apply(t('Move Master'), (d) => moveTreeItem(d.masters, dragId, parentId, index));
        }}
        dragType="application/x-prototyle-master-tree"
        emptyText={filter ? t('No matching masters') : t('No masters yet. Right-click widgets and choose "Convert to Master".')}
      />
    </div>
  );
}

function duplicateMaster(id: Id): void {
  apply(t('Duplicate Master'), (p) => {
    const src = p.masters[id];
    if (!src) return;
    const { widgets, rootIds } = reidWidgets({ widgets: src.widgets as never, rootIds: src.rootIds });
    const copyId = newId();
    const sibs = Object.values(p.masters).filter((m) => m.parentId === src.parentId);
    for (const m of sibs) if (m.order > src.order) m.order++;
    p.masters[copyId] = { ...JSON.parse(JSON.stringify(src)), id: copyId, name: `${src.name} ${t('Copy')}`, widgets, rootIds, order: src.order + 1 };
  });
}
