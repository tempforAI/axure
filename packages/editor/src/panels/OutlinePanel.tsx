/** Outline: the layer tree of the open diagram (top of z-order first). */
import clsx from 'clsx';
import { Eye, EyeOff, Lock, Search, Unlock } from 'lucide-react';
import { useMemo, useState } from 'react';
import { getContainerList, getDiagram, getWidgetDefinition, moveToContainer, parentIdToContainerKey, type ContainerKey, type Diagram, type Id } from '@prototyle/core';
import { NamedIcon, Tree, type TreeNode } from '../components';
import { t, useT } from '../i18n';
import { addToSelection, applyToDiagram, select, showContextMenu, toggleSelect, useDocStore, useSelection, useViewport, widgetLabel } from '../store';
import { editPanelState, patchSelection, toggleHidden, toggleLock } from '../commands';
import { widgetMenu } from '../canvas/contextMenu';

type NodeData = { kind: 'widget'; id: Id } | { kind: 'state'; panelId: Id; stateId: Id };

function stateNodeId(panelId: Id, stateId: Id): string {
  return `state:${panelId}:${stateId}`;
}

function parseNodeId(id: string): NodeData {
  if (id.startsWith('state:')) {
    const [, panelId, stateId] = id.split(':');
    return { kind: 'state', panelId: panelId!, stateId: stateId! };
  }
  return { kind: 'widget', id };
}

export function buildOutline(d: Diagram, filter: string, typeFilter: string): TreeNode<NodeData>[] {
  const f = filter.trim().toLowerCase();
  const visit = (ids: Id[]): TreeNode<NodeData>[] => {
    const out: TreeNode<NodeData>[] = [];
    for (const id of [...ids].reverse()) {
      const w = d.widgets[id];
      if (!w) continue;
      let children: TreeNode<NodeData>[] | undefined;
      if (w.type === 'group') children = visit(w.childIds ?? []);
      else if (w.type === 'dynamicPanel')
        children = (w.props.states ?? []).map((s) => ({
          id: stateNodeId(w.id, s.id),
          label: s.name,
          icon: <NamedIcon name="Layers2" size={13} />,
          children: visit(s.childIds),
          expandable: true,
          container: true,
          draggable: false,
          className: s.id === w.props.activeStateId ? 'pe-active-state' : undefined,
          data: { kind: 'state', panelId: w.id, stateId: s.id },
        }));
      else if (w.type === 'repeater') children = visit(w.props.itemChildIds ?? []);
      const label = widgetLabel(w);
      const own = (!f || label.toLowerCase().includes(f)) && (!typeFilter || w.type === typeFilter);
      if (!own && !(children && children.some((c) => c))) continue;
      if (!own && children && !children.length) continue;
      out.push({
        id,
        label,
        icon: <NamedIcon name={getWidgetDefinition(w.type).icon} size={13} />,
        children: children && children.length ? children : children ? [] : undefined,
        expandable: !!children,
        container: w.type === 'group' || w.type === 'repeater',
        draggable: true,
        muted: w.hidden,
        className: clsx(!own && 'pe-filtered-parent'),
        data: { kind: 'widget', id },
        trailing: (
          <span className="pe-outline-actions">
            <button type="button" className={clsx('pe-icon-btn', w.locked && 'pe-on')} title={w.locked ? t('Unlock') : t('Lock')} onClick={(e) => (e.stopPropagation(), toggleLock([id]))}>
              {w.locked ? <Lock size={12} /> : <Unlock size={12} />}
            </button>
            <button type="button" className={clsx('pe-icon-btn', w.hidden && 'pe-on')} title={w.hidden ? t('Show') : t('Hide')} onClick={(e) => (e.stopPropagation(), toggleHidden([id]))}>
              {w.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
            </button>
          </span>
        ),
      });
    }
    return out;
  };
  return visit(d.rootIds);
}

/** All ancestor node ids (groups, panels, state nodes) of a widget, for auto-expanding. */
function ancestorNodes(d: Diagram, id: Id): string[] {
  const out: string[] = [];
  let w = d.widgets[id];
  while (w?.parentId) {
    const pid = w.parentId;
    const colon = pid.indexOf(':');
    if (colon > 0) {
      const panelId = pid.slice(0, colon);
      out.push(stateNodeId(panelId, pid.slice(colon + 1)), panelId);
      w = d.widgets[panelId];
    } else {
      out.push(pid);
      w = d.widgets[pid];
    }
  }
  return out;
}

export function OutlinePanel() {
  useT();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const dref = useViewport((s) => s.diagram);
  const ids = useSelection((s) => s.ids);
  const [filter, setFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const d = project && dref ? getDiagram(project, dref) : undefined;
  const widgets = d?.widgets;
  const rootIds = d?.rootIds;
  const nodes = useMemo(() => (d ? buildOutline(d, filter, typeFilter) : []), [widgets, rootIds, filter, typeFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const expanded = useMemo(() => {
    if (!d) return new Set<string>();
    const all = new Set<string>();
    for (const w of Object.values(d.widgets)) {
      if (w.type === 'group' || w.type === 'repeater' || w.type === 'dynamicPanel') all.add(w.id);
      if (w.type === 'dynamicPanel') for (const s of w.props.states ?? []) all.add(stateNodeId(w.id, s.id));
    }
    for (const c of collapsed) all.delete(c);
    for (const id of ids) for (const a of ancestorNodes(d, id)) all.add(a);
    return all;
  }, [widgets, collapsed, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!project || !d) return null;
  const types = [...new Set(Object.values(d.widgets).map((w) => w.type))].sort();
  return (
    <div className="pe-panel-body pe-outline">
      <div className="pe-panel-tools">
        {searching ? (
          <>
            <input className="pe-input pe-panel-search" autoFocus placeholder={t('Filter by name')} value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && (setFilter(''), setSearching(false)))} />
            <select className="pe-select pe-outline-type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label={t('Widget type')}>
              <option value="">{t('All types')}</option>
              {types.map((ty) => (
                <option key={ty} value={ty}>
                  {t(getWidgetDefinition(ty).label)}
                </option>
              ))}
            </select>
          </>
        ) : (
          <span className="pe-panel-subtitle">{d.name}</span>
        )}
        <span className="pe-spacer" />
        <button type="button" className={clsx('pe-icon-btn', searching && 'pe-on')} title={t('Filter')} onClick={() => (setSearching(!searching), searching && (setFilter(''), setTypeFilter('')))}>
          <Search size={14} />
        </button>
      </div>
      <Tree
        nodes={nodes}
        selected={ids}
        expanded={expanded}
        onToggle={(id) =>
          setCollapsed((s) => {
            const n = new Set(s);
            if (expanded.has(id)) n.add(id);
            else n.delete(id);
            return n;
          })
        }
        onSelect={(id, e) => {
          const n = parseNodeId(id);
          if (n.kind === 'state') {
            editPanelState(n.panelId, n.stateId);
            return;
          }
          if (e.shiftKey) addToSelection([id]);
          else if (e.ctrlKey || e.metaKey) toggleSelect(id);
          else select([id]);
        }}
        onOpen={(id) => {
          const n = parseNodeId(id);
          if (n.kind === 'state') editPanelState(n.panelId, n.stateId);
          else if (!readOnly) setRenaming(id);
        }}
        renamingId={renaming}
        onRename={(id, name) => {
          const n = parseNodeId(id);
          if (n.kind === 'state')
            applyToDiagram(t('Rename State'), (dd) => {
              const s = dd.widgets[n.panelId]?.props.states?.find((x) => x.id === n.stateId);
              if (s) s.name = name;
            });
          else patchSelection(t('Rename'), { name }, undefined, [id]);
        }}
        onRenameEnd={() => setRenaming(null)}
        onContextMenu={(id, e) => {
          const n = parseNodeId(id);
          if (n.kind === 'state') {
            showContextMenu(e.clientX, e.clientY, [
              { label: t('Edit State'), onSelect: () => editPanelState(n.panelId, n.stateId) },
              { label: t('Rename'), disabled: readOnly, onSelect: () => setRenaming(id) },
            ]);
            return;
          }
          if (!ids.includes(id)) select([id]);
          showContextMenu(e.clientX, e.clientY, widgetMenu());
        }}
        onDrop={(dragId, targetId, pos) => {
          if (readOnly) return;
          const moving = ids.includes(dragId) ? ids : [dragId];
          applyToDiagram(t('Move in Outline'), (dd) => {
            const diagram = dd as Diagram;
            const tn = parseNodeId(targetId);
            let key: ContainerKey;
            let anchor: Id | null = null;
            if (tn.kind === 'state') key = { kind: 'state', panelId: tn.panelId, stateId: tn.stateId };
            else if (pos === 'inside') {
              const tw = diagram.widgets[tn.id]!;
              key = tw.type === 'repeater' ? { kind: 'repeater', repeaterId: tw.id } : { kind: 'group', groupId: tw.id };
            } else {
              key = parentIdToContainerKey(diagram, diagram.widgets[tn.id]?.parentId ?? null);
              anchor = tn.id;
            }
            // Insert bottom-most first so the visual order is kept.
            const order = [...moving].sort((a, b) => zIndexOf(diagram, a) - zIndexOf(diagram, b));
            for (const id of order) {
              if (id === anchor) continue;
              const list = getContainerList(diagram, key).filter((x) => x !== id);
              let index = list.length;
              if (anchor) {
                const ai = list.indexOf(anchor);
                // Outline is reversed: "before" (above) = higher z = after in the list.
                index = pos === 'before' ? ai + 1 : ai;
              }
              moveToContainer(diagram, id, key, index);
            }
          });
        }}
        dragType="application/x-prototyle-outline"
        emptyText={filter || typeFilter ? t('No matching widgets') : t('No widgets on this page')}
      />
    </div>
  );
}

function zIndexOf(d: Diagram, id: Id): number {
  const w = d.widgets[id];
  if (!w) return 0;
  const list = getContainerList(d, parentIdToContainerKey(d, w.parentId ?? null));
  return list.indexOf(id);
}
