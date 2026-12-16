import { exprObject, isNumeric, toNumber, type Diagram, type ExprObject, type RepeaterLayout, type Widget } from '@prototyle/core';

export interface RepeaterRow {
  id: number;
  values: Record<string, string>;
  marked: boolean;
}

export interface RepeaterFilter {
  name: string;
  rule: string;
}

export interface RepeaterSort {
  name: string;
  column: string;
  sortAs: 'text' | 'number' | 'date' | 'textCaseSensitive';
  order: 'ascending' | 'descending';
}

export interface RepeaterState {
  rows: RepeaterRow[];
  filters: RepeaterFilter[];
  sorts: RepeaterSort[];
  itemsPerPage: number;
  /** 1-based page index. */
  currentPage: number;
  nextId: number;
}

export const DEFAULT_LAYOUT: RepeaterLayout = { direction: 'vertical', wrap: 0, spacingX: 0, spacingY: 0, itemsPerPage: 0, fitToContent: true };

export function repeaterLayout(w: Widget): RepeaterLayout {
  return { ...DEFAULT_LAYOUT, ...(w.props.layout ?? {}) };
}

export function initRepeaterState(w: Widget): RepeaterState {
  const rows = (w.props.dataset?.rows ?? []).map((r, i) => ({ id: i + 1, values: { ...r }, marked: false }));
  return { rows, filters: [], sorts: [], itemsPerPage: repeaterLayout(w).itemsPerPage || 0, currentPage: 1, nextId: rows.length + 1 };
}

/** Size of one repeater item: the extent of the item template. */
export function repeaterItemSize(diagram: Diagram, w: Widget): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const id of w.props.itemChildIds ?? []) {
    const c = diagram.widgets[id];
    if (!c || c.hidden) continue;
    width = Math.max(width, c.x + c.width);
    height = Math.max(height, c.y + c.height);
  }
  return { width: Math.max(1, width), height: Math.max(1, height) };
}

/** Grid cell of the item at `index` (0-based). */
export function itemCell(layout: RepeaterLayout, index: number): { col: number; row: number } {
  const wrap = layout.wrap > 0 ? layout.wrap : 0;
  if (layout.direction === 'horizontal') return wrap ? { col: Math.floor(index / wrap), row: index % wrap } : { col: index, row: 0 };
  return wrap ? { col: index % wrap, row: Math.floor(index / wrap) } : { col: 0, row: index };
}

export function itemPosition(layout: RepeaterLayout, index: number, size: { width: number; height: number }): { x: number; y: number } {
  const { col, row } = itemCell(layout, index);
  return { x: col * (size.width + layout.spacingX), y: row * (size.height + layout.spacingY) };
}

/** Total size taken by `count` items. */
export function layoutExtent(layout: RepeaterLayout, count: number, size: { width: number; height: number }): { width: number; height: number } {
  if (count <= 0) return { width: 0, height: 0 };
  let cols = 1;
  let rows = 1;
  for (let i = 0; i < count; i++) {
    const c = itemCell(layout, i);
    cols = Math.max(cols, c.col + 1);
    rows = Math.max(rows, c.row + 1);
  }
  return { width: cols * size.width + (cols - 1) * layout.spacingX, height: rows * size.height + (rows - 1) * layout.spacingY };
}

/** Expression object for a repeater item (`Item` / `TargetItem`). */
export function itemObject(row: RepeaterRow, index: number, total: number, visible = true): ExprObject {
  const values: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row.values)) values[k] = v;
  const n = index + 1;
  return exprObject({ ...values, index: n, isFirst: n === 1, isLast: n === total, isEven: n % 2 === 0, isOdd: n % 2 === 1, isMarked: row.marked, isVisible: visible });
}

function sortKey(v: string, as: RepeaterSort['sortAs']): string | number {
  if (as === 'number') return isNumeric(v) ? toNumber(v) : Number.NEGATIVE_INFINITY;
  if (as === 'date') {
    const t = Date.parse(v);
    return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
  }
  return as === 'textCaseSensitive' ? v : v.toLowerCase();
}

/** Rows after filters and sorts (all pages). The last sort added is the primary order. */
export function filteredRows(state: RepeaterState, passes: (rule: string, row: RepeaterRow, index: number, total: number) => boolean): RepeaterRow[] {
  let rows = state.rows;
  for (const f of state.filters) {
    if (!f.rule.trim()) continue;
    const total = rows.length;
    rows = rows.filter((r, i) => passes(f.rule, r, i, total));
  }
  if (state.sorts.length) {
    const order = [...state.sorts].reverse();
    rows = rows
      .map((r, i) => ({ r, i }))
      .sort((a, b) => {
        for (const s of order) {
          const ka = sortKey(a.r.values[s.column] ?? '', s.sortAs);
          const kb = sortKey(b.r.values[s.column] ?? '', s.sortAs);
          let c = 0;
          if (typeof ka === 'number' && typeof kb === 'number') c = ka - kb;
          else c = String(ka).localeCompare(String(kb), undefined, { sensitivity: s.sortAs === 'textCaseSensitive' ? 'variant' : 'base' });
          if (c !== 0) return s.order === 'descending' ? -c : c;
        }
        return a.i - b.i;
      })
      .map((x) => x.r);
  }
  return rows;
}

export function pageCount(state: RepeaterState, total: number): number {
  return state.itemsPerPage > 0 ? Math.max(1, Math.ceil(total / state.itemsPerPage)) : 1;
}

/** Rows on the current page. */
export function pagedRows(state: RepeaterState, rows: RepeaterRow[]): RepeaterRow[] {
  if (state.itemsPerPage <= 0) return rows;
  const pages = pageCount(state, rows.length);
  const page = Math.max(1, Math.min(pages, state.currentPage));
  return rows.slice((page - 1) * state.itemsPerPage, page * state.itemsPerPage);
}
