/** Edit nested items (tree nodes, menu items) as indented text: two spaces per level. */
import { newId } from '@prototyle/core';

export interface Nested {
  id: string;
  text: string;
  expanded?: boolean;
  children: Nested[];
}

export function nestedToText(items: Nested[], depth = 0): string {
  return items.map((it) => `${'  '.repeat(depth)}${it.text}\n${nestedToText(it.children, depth + 1)}`).join('');
}

export function textToNested(text: string, previous: Nested[] = []): Nested[] {
  const flatPrev: Nested[] = [];
  const walk = (l: Nested[]) => l.forEach((n) => (flatPrev.push(n), walk(n.children)));
  walk(previous);
  const root: Nested[] = [];
  const stack: Array<{ depth: number; node: Nested }> = [];
  let i = 0;
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    const indent = raw.match(/^[ \t]*/)![0].replace(/\t/g, '  ').length;
    const depth = Math.floor(indent / 2);
    const prev = flatPrev[i++];
    const node: Nested = { id: prev?.id ?? newId(), text: raw.trim(), children: [], ...(prev?.expanded !== undefined ? { expanded: prev.expanded } : {}) };
    while (stack.length && stack[stack.length - 1]!.depth >= depth) stack.pop();
    if (stack.length) stack[stack.length - 1]!.node.children.push(node);
    else root.push(node);
    stack.push({ depth, node });
  }
  return root;
}

/** Parse CSV text (RFC 4180: quotes, escaped quotes, newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  const src = text.replace(/^﻿/, '');
  const delim = !src.includes(',') && src.includes('\t') ? '\t' : ',';
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (q) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
