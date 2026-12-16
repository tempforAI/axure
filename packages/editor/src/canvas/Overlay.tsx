/** Screen-space overlay: selection boxes, handles, hover, snap lines, guides, badges. */
import { Fragment, useState } from 'react';
import { Zap } from 'lucide-react';
import { containerOf, containerOffset, getDiagram, newId, type Diagram, type Guide, type Id, type Page, type Project } from '@prototyle/core';
import { apply, useDocStore, useSelection, useTransient, useUi, useViewport, viewRect, type Rect } from '../store';
import { t } from '../i18n';

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;

function screen(r: Rect, zoom: number, panX: number, panY: number): Rect {
  return { x: r.x * zoom + panX, y: r.y * zoom + panY, width: r.width * zoom, height: r.height * zoom };
}

function handlePos(h: (typeof HANDLES)[number], r: Rect) {
  const x = h.includes('w') ? r.x : h.includes('e') ? r.x + r.width : r.x + r.width / 2;
  const y = h.includes('n') ? r.y : h.includes('s') ? r.y + r.height : r.y + r.height / 2;
  return { x, y };
}

export function Overlay() {
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const dref = useViewport((s) => s.diagram);
  const zoom = useViewport((s) => s.zoom);
  const panX = useViewport((s) => s.panX);
  const panY = useViewport((s) => s.panY);
  const viewId = useViewport((s) => s.viewId);
  const container = useViewport((s) => s.container);
  const ids = useSelection((s) => s.ids);
  const hoverId = useSelection((s) => s.hoverId);
  const tr = useTransient();
  const tool = useUi((s) => s.tool);
  const textEdit = useUi((s) => s.textEdit);
  const showBadges = useUi((s) => s.showInteractionBadges);
  const showNotes = useUi((s) => s.showNoteBadges);
  const d = project && dref ? getDiagram(project, dref) : undefined;
  if (!project || !d) return null;

  const rectOf = (id: Id): Rect | null => {
    const w = d.widgets[id];
    if (!w) return null;
    const live = tr.rects[id];
    let r: Rect;
    if (live) {
      const off = containerOffset(d, containerOf(d, id));
      r = { x: live.x + off.x, y: live.y + off.y, width: live.width, height: live.height };
    } else r = viewRect(project, d, id, viewId);
    if (tr.moveIds.has(id)) r = { ...r, x: r.x + tr.dx, y: r.y + tr.dy };
    return r;
  };
  const S = (r: Rect) => screen(r, zoom, panX, panY);
  const rotationOf = (id: Id) => tr.rects[id]?.rotation ?? d.widgets[id]?.rotation ?? 0;

  const selRects = ids.map((id) => ({ id, r: rectOf(id) })).filter((e): e is { id: Id; r: Rect } => !!e.r);
  const single = selRects.length === 1 ? selRects[0]! : null;
  const singleW = single ? d.widgets[single.id] : undefined;
  const bounds = selRects.length ? union(selRects.map((e) => e.r)) : null;
  const dragging = tr.moveIds.size > 0;
  const editable = !readOnly && !textEdit;
  const allLocked = ids.length > 0 && ids.every((id) => d.widgets[id]?.locked);

  const ownerId = container.kind === 'state' ? container.panelId : container.kind === 'repeater' ? container.repeaterId : container.kind === 'group' ? container.groupId : null;
  const ownerRect = ownerId ? rectOf(ownerId) : null;
  const flowchart = (d as Page).diagramType === 'flowchart';
  const connHover = (tool === 'connect' || (flowchart && tool === 'select')) && hoverId && !dragging && editable ? hoverId : null;

  // Badges: lightning for interactions, numbered footnotes for notes.
  const badges: Array<{ id: Id; r: Rect; kind: 'interaction' | 'note'; n?: number }> = [];
  if (showBadges || showNotes) {
    let n = 0;
    for (const w of Object.values(d.widgets)) {
      const hasNotes = showNotes && Object.values(w.notes ?? {}).some((v) => v && String(v).trim());
      const hasInter = showBadges && w.interactions.length > 0;
      if (!hasNotes && !hasInter) continue;
      if (!isVisibleInContext(d, w.id)) continue;
      const r = rectOf(w.id);
      if (!r) continue;
      if (hasInter) badges.push({ id: w.id, r, kind: 'interaction' });
      if (hasNotes) badges.push({ id: w.id, r, kind: 'note', n: ++n });
    }
  }

  return (
    <div className="pe-overlay">
      {ownerRect && (
        <div className="pe-container-outline" style={box(S(ownerRect))}>
          <span className="pe-container-label">{container.kind === 'state' ? d.widgets[container.panelId]?.props.states?.find((s) => s.id === container.stateId)?.name : container.kind === 'repeater' ? t('Item template') : t('Group')}</span>
        </div>
      )}
      {hoverId && !ids.includes(hoverId) && !dragging && (() => {
        const r = rectOf(hoverId);
        return r ? <div className="pe-hover-box" style={{ ...box(S(r)), transform: rot(rotationOf(hoverId)) }} /> : null;
      })()}
      {selRects.map(({ id, r }) => (
        <div key={id} className={`pe-sel-box${d.widgets[id]?.locked ? ' pe-sel-locked' : ''}`} style={{ ...box(S(r)), transform: rot(rotationOf(id)) }} />
      ))}
      {bounds && editable && !allLocked && !dragging && (
        <div className="pe-sel-frame" style={{ ...box(S(single ? single.r : bounds)), transform: single ? rot(rotationOf(single.id)) : undefined }}>
          {HANDLES.map((h) => {
            const sr = S(single ? single.r : bounds);
            const p = handlePos(h, { x: 0, y: 0, width: sr.width, height: sr.height });
            if ((sr.width < 14 && (h === 'n' || h === 's')) || (sr.height < 14 && (h === 'e' || h === 'w'))) return null;
            return <div key={h} data-handle={h} className={`pe-handle pe-handle-${h}`} style={{ left: p.x, top: p.y }} />;
          })}
          {single && singleW && singleW.type !== 'group' && singleW.type !== 'connector' && <div data-rotate="" className="pe-rotate-handle" title={t('Rotate')} />}
        </div>
      )}
      {bounds && (dragging || Object.keys(tr.rects).length > 0) && (
        <div className="pe-size-label" style={{ left: S(bounds).x + S(bounds).width / 2, top: S(bounds).y + S(bounds).height + 8 }}>
          {single && tr.rects[single.id]?.rotation !== undefined && tr.rects[single.id]?.rotation !== d.widgets[single.id]?.rotation ? `${tr.rects[single.id]!.rotation}°` : dragging ? `${Math.round(bounds.x)}, ${Math.round(bounds.y)}` : `${Math.round(bounds.width)} × ${Math.round(bounds.height)}`}
        </div>
      )}
      {tr.snapLines.map((l, i) =>
        l.axis === 'x' ? (
          <div key={i} className={`pe-snap-line pe-snap-v pe-snap-${l.kind}`} style={{ left: l.position * zoom + panX, top: Math.max(-10, l.from * zoom + panY), height: Math.min(4000, (l.to - l.from) * zoom) }} />
        ) : (
          <div key={i} className={`pe-snap-line pe-snap-h pe-snap-${l.kind}`} style={{ top: l.position * zoom + panY, left: Math.max(-10, l.from * zoom + panX), width: Math.min(6000, (l.to - l.from) * zoom) }} />
        ),
      )}
      {tr.measures.map((m, i) => {
        const x1 = m.x1 * zoom + panX;
        const y1 = m.y1 * zoom + panY;
        const x2 = m.x2 * zoom + panX;
        const y2 = m.y2 * zoom + panY;
        return (
          <Fragment key={`m${i}`}>
            <div className="pe-measure" style={{ left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.max(1, Math.abs(x2 - x1)), height: Math.max(1, Math.abs(y2 - y1)) }} />
            <div className="pe-measure-label" style={{ left: (x1 + x2) / 2, top: (y1 + y2) / 2 }}>
              {m.label}
            </div>
          </Fragment>
        );
      })}
      {tr.marquee && <div className="pe-marquee" style={box(S(tr.marquee))} />}
      {tr.drawRect && <div className="pe-draw-rect" style={box(S(tr.drawRect))} />}
      {tr.connector && (
        <svg className="pe-connector-preview">
          <line x1={tr.connector.from.x * zoom + panX} y1={tr.connector.from.y * zoom + panY} x2={tr.connector.to.x * zoom + panX} y2={tr.connector.to.y * zoom + panY} />
        </svg>
      )}
      {tr.connector?.targetId && (() => {
        const r = rectOf(tr.connector.targetId);
        return r ? <div className="pe-conn-target" style={box(S(r))} /> : null;
      })()}
      {connHover && (() => {
        const r = rectOf(connHover);
        if (!r) return null;
        const sr = S(r);
        return [
          [0.5, 0],
          [1, 0.5],
          [0.5, 1],
          [0, 0.5],
        ].map(([ax, ay]) => <div key={`${ax}${ay}`} data-conn={`${connHover}|${ax}|${ay}`} className="pe-conn-point" style={{ left: sr.x + sr.width * ax!, top: sr.y + sr.height * ay! }} />);
      })()}
      <Guides project={project} d={d} zoom={zoom} panX={panX} panY={panY} />
      {badges.map((b, i) => {
        const sr = S(b.r);
        return b.kind === 'interaction' ? (
          <div key={`b${i}`} className="pe-badge pe-badge-interaction" title={t('Has interactions')} style={{ left: sr.x + sr.width - 8, top: sr.y - 8 }}>
            <Zap size={10} />
          </div>
        ) : (
          <div key={`b${i}`} className="pe-badge pe-badge-note" title={t('Has notes')} style={{ left: sr.x - 9, top: sr.y - 9 }}>
            {b.n}
          </div>
        );
      })}
    </div>
  );
}

function isVisibleInContext(d: Diagram, id: Id): boolean {
  // Widgets inside inactive panel states are not visible.
  let w = d.widgets[id];
  const guard = new Set<Id>();
  while (w && w.parentId && !guard.has(w.id)) {
    guard.add(w.id);
    const p = w.parentId;
    const colon = p.indexOf(':');
    if (colon > 0) {
      const panel = d.widgets[p.slice(0, colon)];
      const active = panel?.props.activeStateId ?? panel?.props.states?.[0]?.id;
      if (panel && active !== p.slice(colon + 1)) {
        const v = useViewport.getState().container;
        if (!(v.kind === 'state' && v.panelId === panel.id && v.stateId === p.slice(colon + 1))) return false;
      }
      w = panel;
    } else w = d.widgets[p];
  }
  return true;
}

function union(rects: Rect[]): Rect {
  const x1 = Math.min(...rects.map((r) => r.x));
  const y1 = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.width));
  const y2 = Math.max(...rects.map((r) => r.y + r.height));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

function box(r: Rect): React.CSSProperties {
  return { left: r.x, top: r.y, width: Math.max(1, r.width), height: Math.max(1, r.height) };
}

function rot(deg: number): string | undefined {
  return deg ? `rotate(${deg}deg)` : undefined;
}

/** Page guides and global guides; drag to move, drag onto a ruler to remove. */
function Guides({ project, d, zoom, panX, panY }: { project: Project; d: Diagram; zoom: number; panX: number; panY: number }) {
  const [drag, setDrag] = useState<{ id: Id; global: boolean; position: number } | null>(null);
  const tg = useTransient((s) => s.guide);
  const page = project.pageGuides[d.id] ?? [];
  const global = project.settings.globalGuides ?? [];
  const all: Array<Guide & { global: boolean }> = [...page.map((g) => ({ ...g, global: false })), ...global.map((g) => ({ ...g, global: true }))];
  const start = (e: React.PointerEvent, g: Guide & { global: boolean }) => {
    e.stopPropagation();
    e.preventDefault();
    const host = (e.currentTarget as HTMLElement).closest('.pe-canvas') as HTMLElement;
    const rect = host.getBoundingClientRect();
    let pos = g.position;
    const move = (ev: PointerEvent) => {
      const v = useViewport.getState();
      pos = Math.round(g.axis === 'x' ? (ev.clientX - rect.left - v.panX) / v.zoom : (ev.clientY - rect.top - v.panY) / v.zoom);
      setDrag({ id: g.id, global: g.global, position: pos });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      const remove = g.axis === 'x' ? ev.clientX < rect.left : ev.clientY < rect.top;
      apply(remove ? t('Delete Guide') : t('Move Guide'), (p) => {
        const list = g.global ? p.settings.globalGuides : (p.pageGuides[d.id] ??= []);
        const i = list.findIndex((x) => x.id === g.id);
        if (i < 0) return;
        if (remove) list.splice(i, 1);
        else list[i]!.position = pos;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <>
      {all.map((g) => {
        const pos = drag?.id === g.id ? drag.position : g.position;
        const sp = g.axis === 'x' ? pos * zoom + panX : pos * zoom + panY;
        return <div key={g.id} data-guide="" className={`pe-guide pe-guide-${g.axis}${g.global ? ' pe-guide-global' : ''}`} style={g.axis === 'x' ? { left: sp } : { top: sp }} onPointerDown={(e) => start(e, g)} title={`${pos}`} />;
      })}
      {tg && <div className={`pe-guide pe-guide-${tg.axis}${tg.global ? ' pe-guide-global' : ''} pe-guide-new`} style={tg.axis === 'x' ? { left: tg.position * zoom + panX } : { top: tg.position * zoom + panY }} />}
    </>
  );
}

export function addGuide(axis: 'x' | 'y', position: number, global: boolean): void {
  const ref = useViewport.getState().diagram;
  if (!ref) return;
  apply(t('Add Guide'), (p) => {
    const g = { id: newId(), axis, position: Math.round(position) };
    if (global) p.settings.globalGuides = [...(p.settings.globalGuides ?? []), g];
    else (p.pageGuides[ref.id] ??= []).push(g);
  });
}
