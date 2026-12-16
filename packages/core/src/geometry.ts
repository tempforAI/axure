export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export function boundsOf(rects: Rect[]): Rect {
  if (!rects.length) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function rectContains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

export function pointInRect(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

export function normalizeRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/** Axis-aligned bounds of a rectangle rotated around its center. */
export function rotatedBounds(r: Rect, degrees: number): Rect {
  if (!degrees) return r;
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const w = r.width * cos + r.height * sin;
  const h = r.width * sin + r.height * cos;
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
}

export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** Apply a resize handle drag to a rectangle. Shift keeps aspect ratio; alt resizes from center. */
export function resizeRect(start: Rect, handle: ResizeHandle, dx: number, dy: number, opts: { keepRatio?: boolean; fromCenter?: boolean; min?: number } = {}): Rect {
  const min = opts.min ?? 1;
  let { x, y, width, height } = start;
  const k = opts.fromCenter ? 2 : 1;
  if (handle.includes('e')) width = start.width + dx * k;
  if (handle.includes('w')) {
    width = start.width - dx * k;
    x = start.x + dx;
  }
  if (handle.includes('s')) height = start.height + dy * k;
  if (handle.includes('n')) {
    height = start.height - dy * k;
    y = start.y + dy;
  }
  if (opts.keepRatio && start.width > 0 && start.height > 0) {
    const ratio = start.width / start.height;
    if (handle === 'n' || handle === 's') width = height * ratio;
    else if (handle === 'e' || handle === 'w') height = width / ratio;
    else if (Math.abs(width / start.width) > Math.abs(height / start.height)) height = width / ratio;
    else width = height * ratio;
    if (handle.includes('w')) x = start.x + start.width - width;
    if (handle.includes('n')) y = start.y + start.height - height;
  }
  if (opts.fromCenter) {
    x = start.x + (start.width - width) / 2;
    y = start.y + (start.height - height) / 2;
  }
  if (width < min) {
    if (handle.includes('w')) x -= min - width;
    width = min;
  }
  if (height < min) {
    if (handle.includes('n')) y -= min - height;
    height = min;
  }
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

export interface SnapGuideLine {
  axis: 'x' | 'y';
  /** Position on the axis (x for vertical lines). */
  position: number;
  /** Extent of the line on the other axis. */
  from: number;
  to: number;
  kind: 'widget' | 'guide' | 'grid' | 'spacing' | 'page';
}

export interface SnapInput {
  moving: Rect;
  /** Rectangles of other widgets to snap to. */
  targets: Rect[];
  guides?: Array<{ axis: 'x' | 'y'; position: number }>;
  grid?: number;
  /** Snap distance in diagram units (already divided by zoom). */
  threshold: number;
  /** Which edges participate (resizing only moves some edges). */
  edges?: { x: Array<'start' | 'center' | 'end'>; y: Array<'start' | 'center' | 'end'> };
}

export interface SnapResult {
  dx: number;
  dy: number;
  lines: SnapGuideLine[];
}

/** Compute the snap offset for a moving rectangle against other widgets, guides and the grid. */
export function computeSnap(input: SnapInput): SnapResult {
  const { moving, threshold } = input;
  const edges = input.edges ?? { x: ['start', 'center', 'end'], y: ['start', 'center', 'end'] };
  const pos = (r: Rect, axis: 'x' | 'y', e: 'start' | 'center' | 'end') =>
    axis === 'x' ? (e === 'start' ? r.x : e === 'center' ? r.x + r.width / 2 : r.x + r.width) : e === 'start' ? r.y : e === 'center' ? r.y + r.height / 2 : r.y + r.height;

  const result: SnapResult = { dx: 0, dy: 0, lines: [] };
  for (const axis of ['x', 'y'] as const) {
    let best: { delta: number; position: number; kind: SnapGuideLine['kind'] } | null = null;
    const consider = (delta: number, position: number, kind: SnapGuideLine['kind']) => {
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, position, kind };
    };
    for (const e of edges[axis]) {
      const p = pos(moving, axis, e);
      for (const t of input.targets) for (const te of ['start', 'center', 'end'] as const) {
        const tp = pos(t, axis, te);
        consider(tp - p, tp, 'widget');
      }
      for (const g of input.guides ?? []) if (g.axis === axis) consider(g.position - p, g.position, 'guide');
      if (input.grid && input.grid > 1 && e !== 'center') {
        const gp = Math.round(p / input.grid) * input.grid;
        consider(gp - p, gp, 'grid');
      }
    }
    const b = best as { delta: number; position: number; kind: SnapGuideLine['kind'] } | null;
    if (b) {
      if (axis === 'x') result.dx = b.delta;
      else result.dy = b.delta;
    }
  }
  // Build guide lines for the final snapped rect.
  const snapped: Rect = { ...moving, x: moving.x + result.dx, y: moving.y + result.dy };
  for (const axis of ['x', 'y'] as const) {
    const delta = axis === 'x' ? result.dx : result.dy;
    if (delta === 0 && !input.targets.length) continue;
    for (const e of edges[axis]) {
      const p = pos(snapped, axis, e);
      const matches = input.targets.filter((t) => (['start', 'center', 'end'] as const).some((te) => Math.abs(pos(t, axis, te) - p) < 0.5));
      if (matches.length) {
        const other = axis === 'x' ? 'y' : 'x';
        const all = [snapped, ...matches];
        const from = Math.min(...all.map((r) => (other === 'y' ? r.y : r.x)));
        const to = Math.max(...all.map((r) => (other === 'y' ? r.y + r.height : r.x + r.width)));
        result.lines.push({ axis, position: p, from, to, kind: 'widget' });
      }
      for (const g of input.guides ?? []) if (g.axis === axis && Math.abs(g.position - p) < 0.5) result.lines.push({ axis, position: p, from: -1e5, to: 1e5, kind: 'guide' });
    }
  }
  return result;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Points of an elbow connector between two points leaving horizontally or vertically. */
export function elbowPath(a: Point, b: Point, horizontalFirst = true): Point[] {
  if (horizontalFirst) {
    const mx = (a.x + b.x) / 2;
    return [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b];
  }
  const my = (a.y + b.y) / 2;
  return [a, { x: a.x, y: my }, { x: b.x, y: my }, b];
}
