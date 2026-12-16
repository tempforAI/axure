/** Canvas header: adaptive view tabs and the editing-context breadcrumb (page › panel › state). */
import clsx from 'clsx';
import { ArrowLeft, Check, ChevronRight, Monitor, Plus } from 'lucide-react';
import { getDiagram, projectViews } from '@prototyle/core';
import { t, useT } from '../i18n';
import { clearSelection, openDialog, useDocStore, useViewport, widgetLabel } from '../store';
import { addState, enterContainer, exitContainer, goBack } from '../commands';

export function Breadcrumb() {
  useT();
  const project = useDocStore((s) => s.project);
  const dref = useViewport((s) => s.diagram);
  const container = useViewport((s) => s.container);
  const viewId = useViewport((s) => s.viewId);
  const back = useViewport((s) => s.backStack.length);
  if (!project || !dref) return null;
  const d = getDiagram(project, dref);
  if (!d) return null;
  const views = dref.kind === 'page' ? projectViews(project, dref.id) : project.adaptiveViews;
  const crumbs: Array<{ label: string; onClick?: () => void }> = [{ label: d.name, onClick: container.kind !== 'root' ? () => useViewport.setState({ container: { kind: 'root' } }) : undefined }];
  let stateSwitcher: React.ReactNode = null;
  if (container.kind === 'group') crumbs.push({ label: widgetLabel(d.widgets[container.groupId]) });
  if (container.kind === 'repeater') crumbs.push({ label: widgetLabel(d.widgets[container.repeaterId]) }, { label: t('Item template') });
  if (container.kind === 'state') {
    const panel = d.widgets[container.panelId];
    crumbs.push({ label: widgetLabel(panel) });
    const states = panel?.props.states ?? [];
    stateSwitcher = (
      <span className="pe-crumb-states">
        <select
          className="pe-select pe-select-sm"
          aria-label={t('Panel state')}
          value={container.stateId}
          onChange={(e) => {
            enterContainer({ kind: 'state', panelId: container.panelId, stateId: e.target.value });
          }}
        >
          {states.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="pe-icon-btn"
          title={t('Add State')}
          onClick={() => {
            const sid = addState(container.panelId);
            if (sid) enterContainer({ kind: 'state', panelId: container.panelId, stateId: sid });
          }}
        >
          <Plus size={14} />
        </button>
      </span>
    );
  }
  const showViews = views.length > 0;
  const showCrumbs = container.kind !== 'root' || dref.kind === 'master';
  if (!showViews && !showCrumbs) return null;
  return (
    <div className="pe-canvas-header pe-canvas-ui">
      {showCrumbs && (
        <div className="pe-breadcrumb">
          {dref.kind === 'master' && back > 0 && (
            <button type="button" className="pe-icon-btn" title={t('Back')} onClick={goBack}>
              <ArrowLeft size={14} />
            </button>
          )}
          {dref.kind === 'master' && <span className="pe-crumb-kind">{t('Master')}</span>}
          {crumbs.map((c, i) => (
            <span key={i} className="pe-crumb">
              {i > 0 && <ChevronRight size={12} />}
              {c.onClick ? (
                <button type="button" className="pe-link" onClick={c.onClick}>
                  {c.label}
                </button>
              ) : (
                <span>{c.label}</span>
              )}
            </span>
          ))}
          {stateSwitcher}
          {container.kind !== 'root' && (
            <button type="button" className="pe-btn pe-btn-sm pe-btn-primary" onClick={() => (container.kind === 'state' || container.kind === 'repeater' ? (useViewport.setState({ container: { kind: 'root' } }), clearSelection()) : exitContainer())}>
              <Check size={13} /> {t('Done')}
            </button>
          )}
        </div>
      )}
      {showViews && (
        <div className="pe-view-tabs" role="tablist" aria-label={t('Adaptive views')}>
          <Monitor size={13} />
          <button type="button" role="tab" aria-selected={!viewId} className={clsx('pe-view-tab', !viewId && 'pe-active')} onClick={() => useViewport.setState({ viewId: null })}>
            {t('Base')}
          </button>
          {views.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={viewId === v.id} className={clsx('pe-view-tab', viewId === v.id && 'pe-active')} title={`${v.condition} ${v.width}`} onClick={() => useViewport.setState({ viewId: v.id })}>
              {v.name}
            </button>
          ))}
          <button type="button" className="pe-icon-btn" title={t('Adaptive Views…')} onClick={() => openDialog('adaptiveViews')}>
            <Plus size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
