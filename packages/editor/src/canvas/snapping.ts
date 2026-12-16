import { boundsOf, computeSnap, getContainerList, type ContainerKey, type Diagram, type Id, type Page, type Project, type SnapGuideLine } from '@prototyle/core';
import { viewRect, type Rect } from '../store/helpers';

export interface SnapEnv {
  targets: Rect[];
  guides: Array<{ axis: 'x' | 'y'; position: number }>;
  grid?: number;
  threshold: number;
}

/** Snap targets for widgets moving inside a container (siblings, container box, page edges, guides). */
export function snapEnv(project: Project, d: Diagram, key: ContainerKey, exclude: ReadonlySet<Id>, viewId: Id | null, zoom: number, opts: { widgets: boolean; guides: boolean; grid: boolean }): SnapEnv {
  const targets: Rect[] = [];
  if (opts.widgets) {
    for (const id of getContainerList(d, key)) {
      if (exclude.has(id)) continue;
      const w = d.widgets[id];
      if (!w || w.hidden) continue;
      targets.push(viewRect(project, d, id, viewId));
    }
    if (key.kind === 'state' || key.kind === 'repeater') {
      const owner = d.widgets[key.kind === 'state' ? key.panelId : key.repeaterId];
      if (owner) targets.push(viewRect(project, d, owner.id, viewId));
    }
    const page = d as Page;
    if (key.kind === 'root' && page.style?.width) targets.push({ x: 0, y: 0, width: page.style.width, height: page.style.height ?? 0 });
  }
  const guides = opts.guides ? [...(project.pageGuides[d.id] ?? []), ...(project.settings.globalGuides ?? [])].map((g) => ({ axis: g.axis, position: g.position })) : [];
  return { targets, guides, grid: opts.grid ? project.settings.gridSize : undefined, threshold: 6 / zoom };
}

export function snapMove(rect: Rect, env: SnapEnv): { dx: number; dy: number; lines: SnapGuideLine[] } {
  return computeSnap({ moving: rect, targets: env.targets, guides: env.guides, grid: env.grid, threshold: env.threshold });
}

/** Distance labels from a rect to its nearest neighbours that overlap on the other axis. */
export function spacingMeasures(rect: Rect, targets: Rect[]): Array<{ x1: number; y1: number; x2: number; y2: number; label: string }> {
  const out: Array<{ x1: number; y1: number; x2: number; y2: number; label: string }> = [];
  let left: Rect | null = null;
  let right: Rect | null = null;
  let top: Rect | null = null;
  let bottom: Rect | null = null;
  const overlapY = (t: Rect) => t.y < rect.y + rect.height && t.y + t.height > rect.y;
  const overlapX = (t: Rect) => t.x < rect.x + rect.width && t.x + t.width > rect.x;
  for (const t of targets) {
    if (overlapY(t)) {
      if (t.x + t.width <= rect.x && (!left || t.x + t.width > left.x + left.width)) left = t;
      if (t.x >= rect.x + rect.width && (!right || t.x < right.x)) right = t;
    }
    if (overlapX(t)) {
      if (t.y + t.height <= rect.y && (!top || t.y + t.height > top.y + top.height)) top = t;
      if (t.y >= rect.y + rect.height && (!bottom || t.y < bottom.y)) bottom = t;
    }
  }
  const midY = rect.y + rect.height / 2;
  const midX = rect.x + rect.width / 2;
  if (left) out.push({ x1: left.x + left.width, y1: midY, x2: rect.x, y2: midY, label: String(Math.round(rect.x - left.x - left.width)) });
  if (right) out.push({ x1: rect.x + rect.width, y1: midY, x2: right.x, y2: midY, label: String(Math.round(right.x - rect.x - rect.width)) });
  if (top) out.push({ x1: midX, y1: top.y + top.height, x2: midX, y2: rect.y, label: String(Math.round(rect.y - top.y - top.height)) });
  if (bottom) out.push({ x1: midX, y1: rect.y + rect.height, x2: midX, y2: bottom.y, label: String(Math.round(bottom.y - rect.y - rect.height)) });
  return out.filter((m) => Number(m.label) < 400);
}

export function scaleRectInto(r: Rect, from: Rect, to: Rect): Rect {
  const sx = to.width / Math.max(1, from.width);
  const sy = to.height / Math.max(1, from.height);
  return { x: Math.round(to.x + (r.x - from.x) * sx), y: Math.round(to.y + (r.y - from.y) * sy), width: Math.max(1, Math.round(r.width * sx)), height: Math.max(1, Math.round(r.height * sy)) };
}

export { boundsOf };
