/** Left (Pages/Outline over Libraries/Masters) and right (Style/Interactions/Notes/Comments) sidebars. */
import clsx from 'clsx';
import { PanelLeftClose, PanelRightClose } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { getDiagram } from '@prototyle/core';
import { IconButton, ResizeHandle, Tabs } from '../components';
import { t, useT } from '../i18n';
import { useDocStore, useSelection, useUi, useViewport, type LeftPanel, type RightTab } from '../store';
import { PagesPanel } from './PagesPanel';
import { LibrariesPanel } from './LibrariesPanel';
import { MastersPanel } from './MastersPanel';
import { OutlinePanel } from './OutlinePanel';
import { StylePanel } from './style/StylePanel';
import { NotesPanel } from './NotesPanel';
import { CommentsPanel } from './CommentsPanel';
import { InteractionsPanel } from '../interactions/InteractionsPanel';
import { threadsForPage, useCollab } from '../collab/store';

const LEFT_LABELS: Record<LeftPanel, string> = { pages: 'Pages', outline: 'Outline', libraries: 'Libraries', masters: 'Masters' };

function leftContent(p: LeftPanel): ReactNode {
  switch (p) {
    case 'pages':
      return <PagesPanel />;
    case 'outline':
      return <OutlinePanel />;
    case 'libraries':
      return <LibrariesPanel />;
    case 'masters':
      return <MastersPanel />;
  }
}

export function LeftSidebar() {
  useT();
  const open = useUi((s) => s.leftOpen);
  const width = useUi((s) => s.leftWidth);
  const top = useUi((s) => s.leftTop);
  const bottom = useUi((s) => s.leftBottom);
  const split = useUi((s) => s.leftSplit);
  const ref = useRef<HTMLDivElement>(null);
  if (!open) return null;
  const topTabs: LeftPanel[] = ['pages', 'outline'];
  const bottomTabs: LeftPanel[] = ['libraries', 'masters'];
  return (
    <aside className="pe-sidebar pe-left" style={{ width }} ref={ref} data-testid="left-sidebar">
      <div className="pe-stack" style={{ flexBasis: `${split * 100}%` }}>
        <Tabs
          tabs={topTabs.map((id) => ({ id, label: t(LEFT_LABELS[id]) }))}
          value={topTabs.includes(top) ? top : 'pages'}
          onChange={(v) => useUi.setState({ leftTop: v })}
          right={<IconButton icon={PanelLeftClose} size={14} title={t('Hide left panels')} onClick={() => useUi.setState({ leftOpen: false })} />}
        />
        {leftContent(topTabs.includes(top) ? top : 'pages')}
      </div>
      <ResizeHandle
        axis="y"
        side="top"
        value={split * (ref.current?.clientHeight ?? 600)}
        min={80}
        max={Math.max(120, (ref.current?.clientHeight ?? 600) - 80)}
        onChange={(v) => useUi.setState({ leftSplit: v / Math.max(1, ref.current?.clientHeight ?? 600) })}
      />
      <div className="pe-stack" style={{ flexBasis: `${(1 - split) * 100}%` }}>
        <Tabs tabs={bottomTabs.map((id) => ({ id, label: t(LEFT_LABELS[id]) }))} value={bottomTabs.includes(bottom) ? bottom : 'libraries'} onChange={(v) => useUi.setState({ leftBottom: v })} />
        {leftContent(bottomTabs.includes(bottom) ? bottom : 'libraries')}
      </div>
      <ResizeHandle className="pe-sidebar-resize" side="left" value={width} min={180} max={520} onChange={(v) => useUi.setState({ leftWidth: v })} />
    </aside>
  );
}

export function RightSidebar() {
  useT();
  const open = useUi((s) => s.rightOpen);
  const width = useUi((s) => s.rightWidth);
  const tab = useUi((s) => s.rightTab);
  const enabled = useCollab((s) => s.enabled);
  const comments = useCollab((s) => s.comments);
  const ids = useSelection((s) => s.ids);
  const project = useDocStore((s) => s.project);
  const dref = useViewport((s) => s.diagram);
  if (!open) return null;
  const d = project && dref ? getDiagram(project, dref) : undefined;
  const owner = d && ids.length === 1 ? d.widgets[ids[0]!] : undefined;
  const intCount = owner ? owner.interactions.length : ids.length ? 0 : d?.interactions.length ?? 0;
  const open_ = dref?.kind === 'page' ? threadsForPage(comments, dref.id, false).length : 0;
  const tabs: Array<{ id: RightTab; label: string; badge?: number }> = [
    { id: 'style', label: t('Style') },
    { id: 'interactions', label: t('Interactions'), badge: intCount || undefined },
    { id: 'notes', label: t('Notes') },
    ...(enabled ? [{ id: 'comments' as const, label: t('Comments'), badge: open_ || undefined }] : []),
  ];
  const current = tab === 'comments' && !enabled ? 'style' : tab;
  return (
    <aside className={clsx('pe-sidebar pe-right')} style={{ width }} data-testid="right-sidebar">
      <ResizeHandle className="pe-sidebar-resize" side="right" value={width} min={240} max={560} onChange={(v) => useUi.setState({ rightWidth: v })} />
      <Tabs tabs={tabs} value={current} onChange={(v) => useUi.setState({ rightTab: v })} right={<IconButton icon={PanelRightClose} size={14} title={t('Hide right panels')} onClick={() => useUi.setState({ rightOpen: false })} />} />
      <div className="pe-right-body">
        {current === 'style' && <StylePanel />}
        {current === 'interactions' && <InteractionsPanel />}
        {current === 'notes' && <NotesPanel />}
        {current === 'comments' && <CommentsPanel />}
      </div>
    </aside>
  );
}
