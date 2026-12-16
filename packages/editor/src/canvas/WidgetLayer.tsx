/**
 * Widgets on the canvas, drawn with the runtime's own renderer (`renderWidgetContent`) so the
 * canvas matches the preview. Each node subscribes to its own widget in the store, so an edit
 * re-renders only the widgets that changed; drags apply transient offsets.
 */
import clsx from 'clsx';
import { createContext, memo, useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { ancestors, evaluateTemplateText, exprObject, getDiagram, type ContainerKey, type Diagram, type DiagramRef, type Id, type Project, type Widget } from '@prototyle/core';
import { activeStateOf, initRepeaterState, itemObject, itemPosition, layoutExtent, pagedRows, renderDiagramStatic, renderWidgetContent, repeaterItemSize, repeaterLayout, type RenderContext } from '@prototyle/runtime';
import { useDocStore } from '../store/document';
import { viewWidget } from '../store/helpers';
import { useTransient } from '../store/transient';
import { useUi } from '../store/ui';

interface LayerCtx {
  dref: DiagramRef;
  viewId: Id | null;
  container: ContainerKey;
  /** Owner of the edited container and its ancestors (rendered undimmed). */
  editPath: ReadonlySet<Id>;
  showHidden: boolean;
  /** Repeater item text resolver (inside repeater rows). */
  itemText?: (text: string) => string;
  ghost?: boolean;
}

const Ctx = createContext<LayerCtx | null>(null);

function selectWidget(p: Project | null, ref: DiagramRef, id: Id): Widget | undefined {
  if (!p) return undefined;
  return getDiagram(p, ref)?.widgets[id];
}

const IMAGE_TYPES = new Set(['image', 'box', 'ellipse', 'placeholder', 'shape', 'button', 'primaryButton', 'flowRect', 'flowRounded', 'sticky', 'dynamicPanel', 'repeater']);

/** Inner DOM of a widget, rebuilt only when its inputs change. */
const WidgetContent = memo(function WidgetContent({ widget, styles, assets, diagram, textResolver }: { widget: Widget; styles: unknown; assets: unknown; diagram: Diagram | null; textResolver?: (t: string) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    const project = useDocStore.getState().project;
    if (!host || !project) return;
    const d = diagram ?? ({ id: '', name: '', widgets: { [widget.id]: widget }, rootIds: [widget.id], notes: {}, interactions: [] } as Diagram);
    const ctx: RenderContext = { project, diagram: d, mode: 'editor', text: textResolver ? (w) => textResolver(w.text ?? '') : undefined };
    try {
      const el = renderWidgetContent(widget, ctx);
      host.replaceChildren(el);
    } catch (err) {
      host.textContent = '⚠';
      console.error(err);
    }
  }, [widget, styles, assets, diagram, textResolver]);
  return <div ref={ref} className="pe-wcontent" />;
});

/** Static render of a master inside an instance. */
const MasterContent = memo(function MasterContent({ masterId, masters, viewId }: { masterId: Id | undefined; masters: unknown; viewId: Id | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    const project = useDocStore.getState().project;
    if (!host || !project) return;
    const m = masterId ? project.masters[masterId] : undefined;
    if (!m) {
      host.replaceChildren();
      host.classList.add('pe-missing-master');
      return;
    }
    host.classList.remove('pe-missing-master');
    try {
      host.replaceChildren(renderDiagramStatic(project, m, { mode: 'editor', viewId }));
    } catch (err) {
      console.error(err);
    }
  }, [masterId, masters, viewId]);
  return <div ref={ref} className="pe-master-content" />;
});

function useResolvedWidget(id: Id): Widget | undefined {
  const ctx = useContext(Ctx)!;
  const w = useDocStore((s) => selectWidget(s.project, ctx.dref, id));
  const views = useDocStore((s) => (ctx.viewId ? s.project?.adaptiveViews : null));
  return useMemo(() => {
    const p = useDocStore.getState().project;
    return w && p && ctx.viewId && views ? viewWidget(p, w, ctx.viewId) : w;
  }, [w, views, ctx.viewId]);
}

export const WidgetNode = memo(function WidgetNode({ id, dimmed }: { id: Id; dimmed?: boolean }) {
  const ctx = useContext(Ctx)!;
  const w = useResolvedWidget(id);
  const live = useTransient((s) => s.rects[id]);
  const moving = useTransient((s) => s.moveIds.has(id));
  const dx = useTransient((s) => (moving ? s.dx : 0));
  const dy = useTransient((s) => (moving ? s.dy : 0));
  const editingText = useUi((s) => s.textEdit?.widgetId === id);
  const styles = useDocStore((s) => s.project?.styles);
  const assets = useDocStore((s) => (w && (IMAGE_TYPES.has(w.type) || w.style.fill.image) ? s.project?.assets : null));
  const connectorDiagram = useDocStore((s) => (w?.type === 'connector' && s.project ? getDiagram(s.project, ctx.dref) ?? null : null));
  const masters = useDocStore((s) => (w?.type === 'masterInstance' ? s.project?.masters : null));
  const shown = useMemo(() => (w && live ? { ...w, x: live.x, y: live.y, width: live.width, height: live.height, rotation: live.rotation ?? w.rotation } : w), [w, live]);
  if (!w || !shown) return null;
  if (w.hidden && !ctx.showHidden) return null;
  const childDim = (cid: Id) => ctx.container.kind !== 'root' && !ctx.editPath.has(cid) && !isInsideEdit(ctx, w);

  if (w.type === 'group') {
    return (
      <>
        {(w.childIds ?? []).map((c) => (
          <WidgetNode key={c} id={c} dimmed={dimmed ? false : childDim(c)} />
        ))}
      </>
    );
  }

  const style: React.CSSProperties = {
    left: shown.x,
    top: shown.y,
    width: shown.width,
    height: shown.height,
    transform: shown.rotation ? `rotate(${shown.rotation}deg)` : undefined,
    translate: dx || dy ? `${dx}px ${dy}px` : undefined,
  };
  const thin = shown.width < 6 || shown.height < 6;
  let children: React.ReactNode = null;
  let editingThis = false;
  if (w.type === 'dynamicPanel') {
    const editState = ctx.container.kind === 'state' && ctx.container.panelId === w.id ? ctx.container.stateId : undefined;
    editingThis = !!editState;
    const stateId = editState ?? activeStateOf(w);
    const state = w.props.states?.find((s) => s.id === stateId);
    children = state ? (
      <div className={clsx('pe-wchildren', (editingThis || w.props.fitToContent) && 'pe-overflow-visible')}>
        {state.childIds.map((c) => (
          <WidgetNode key={c} id={c} dimmed={editingThis || dimmed ? false : childDim(c)} />
        ))}
      </div>
    ) : null;
  } else if (w.type === 'repeater') {
    editingThis = ctx.container.kind === 'repeater' && ctx.container.repeaterId === w.id;
    children = <RepeaterItems widget={w} editing={editingThis} />;
  } else if (w.type === 'masterInstance') {
    children = <MasterContent masterId={w.props.masterId} masters={masters} viewId={ctx.viewId} />;
  }
  return (
    <div
      className={clsx('pe-widget', thin && 'pe-thin', w.hidden && 'pe-hidden-widget', dimmed && 'pe-dimmed', editingThis && 'pe-editing-container', ctx.ghost && 'pe-ghost', w.locked && 'pe-locked')}
      data-wid={ctx.ghost ? undefined : w.id}
      data-type={w.type}
      data-editing={editingText ? '' : undefined}
      style={style}
    >
      {w.type !== 'masterInstance' && w.type !== 'repeater' && <WidgetContent widget={shown} styles={styles} assets={assets} diagram={connectorDiagram} textResolver={ctx.itemText} />}
      {w.type === 'repeater' && <WidgetContent widget={shown} styles={styles} assets={assets} diagram={null} />}
      {children}
    </div>
  );
});

function isInsideEdit(ctx: LayerCtx, w: Widget): boolean {
  const c = ctx.container;
  if (c.kind === 'group') return c.groupId === w.id || ctx.editPath.has(w.id) === false;
  return false;
}

/** Repeater rows: the item template repeated per dataset row with `[[Item.x]]` resolved. */
function RepeaterItems({ widget, editing }: { widget: Widget; editing: boolean }) {
  const parent = useContext(Ctx)!;
  const diagram = useDocStore((s) => (s.project ? getDiagram(s.project, parent.dref) : undefined));
  const variables = useDocStore((s) => s.project?.variables);
  const layout = repeaterLayout(widget);
  const size = diagram ? repeaterItemSize(diagram, widget) : { width: 1, height: 1 };
  const state = initRepeaterState(widget);
  const rows = pagedRows(state, state.rows).slice(0, 200);
  const ext = layoutExtent(layout, rows.length, size);
  const repObj = exprObject({ itemCount: state.rows.length, visibleItemCount: rows.length, dataCount: state.rows.length, pageCount: 1, pageIndex: 1, name: widget.name });
  const resolvers = useMemo(() => {
    const vars = new Map((variables ?? []).map((v) => [v.name, v.defaultValue]));
    return rows.map((row, i) => {
      const item = itemObject(row, i, rows.length);
      const fn = (text: string): string => {
        if (!text || !text.includes('[[')) return text;
        try {
          return evaluateTemplateText(text, {
            resolve: (name) => (name === 'Item' || name === 'TargetItem' ? item : name === 'Repeater' ? repObj : vars.has(name) ? vars.get(name) : undefined),
          });
        } catch {
          return text;
        }
      };
      return fn;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget.props.dataset, variables, rows.length]);
  const childIds = widget.props.itemChildIds ?? [];
  const list = rows.length ? rows : [{ id: 0, values: {}, marked: false }];
  return (
    <div className={clsx('pe-wchildren', (layout.fitToContent || editing) && 'pe-overflow-visible')} style={layout.fitToContent ? { width: ext.width, height: ext.height } : undefined}>
      {list.map((_row, i) => {
        const pos = itemPosition(layout, i, size);
        const first = i === 0;
        const value: LayerCtx = { ...parent, itemText: editing && first ? undefined : resolvers[i], ghost: !first || parent.ghost };
        return (
          <div key={i} className={clsx('pe-repeater-item', editing && !first && 'pe-faded')} style={{ left: pos.x, top: pos.y, width: size.width, height: size.height, background: layout.backgroundAlternate && i % 2 === 1 ? layout.backgroundAlternate : undefined }}>
            <Ctx.Provider value={value}>
              {childIds.map((c) => (
                <WidgetNode key={c} id={c} />
              ))}
            </Ctx.Provider>
          </div>
        );
      })}
    </div>
  );
}

export function DiagramLayer({ dref, viewId, container }: { dref: DiagramRef; viewId: Id | null; container: ContainerKey }) {
  const rootIds = useDocStore((s) => (s.project ? getDiagram(s.project, dref)?.rootIds : undefined));
  const showHidden = useUi((s) => s.showHidden);
  const ownerId = container.kind === 'group' ? container.groupId : container.kind === 'state' ? container.panelId : container.kind === 'repeater' ? container.repeaterId : null;
  const editPathKey = useDocStore((s) => {
    if (!ownerId || !s.project) return '';
    const d = getDiagram(s.project, dref);
    return d ? [ownerId, ...ancestors(d, ownerId)].join(',') : '';
  });
  const value = useMemo<LayerCtx>(() => ({ dref, viewId, container, editPath: new Set(editPathKey ? editPathKey.split(',') : []), showHidden }), [dref, viewId, container, editPathKey, showHidden]);
  if (!rootIds) return null;
  return (
    <Ctx.Provider value={value}>
      <div className="pe-diagram-layer">
        {rootIds.map((id) => (
          <WidgetNode key={id} id={id} dimmed={container.kind !== 'root' && !value.editPath.has(id)} />
        ))}
      </div>
    </Ctx.Provider>
  );
}
