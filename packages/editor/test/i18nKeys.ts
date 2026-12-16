/** Collects every English source string the editor passes through `t()`. Used by the i18n coverage test. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ACTIONS, OPERATOR_LABELS, PAGE_EVENTS, WIDGET_DEFINITIONS, WIDGET_EVENTS } from '@prototyle/core';
import { ACTION_GROUPS } from '../src/interactions/helpers';

const SRC = join(__dirname, '..', 'src');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/^i18n/.test(name)) out.push(p);
  }
  return out;
}

function unescape(s: string, q: string): string {
  return s.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c === q || c === '\\' ? c : `\\${c}`));
}

const LITERAL = /\bt\(\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\$])*)`)/g;
const PROP = /\b(?:label|description|header|title)\s*:\s*'((?:\\.|[^'\\])*)'/g;
const MAP_DECL = /const\s+([A-Z_]*LABELS|labels)\b[^=]*=\s*\{([\s\S]*?)\}/g;
const MAP_VALUE = /:\s*'((?:\\.|[^'\\])*)'/g;

export function collectKeys(): Set<string> {
  const keys = new Set<string>();
  for (const file of walk(SRC)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(LITERAL)) {
      const v = m[1] !== undefined ? unescape(m[1], "'") : m[2] !== undefined ? unescape(m[2], '"') : unescape(m[3] ?? '', '`');
      if (v) keys.add(v);
    }
    for (const m of text.matchAll(PROP)) if (m[1] && /[A-Za-z]/.test(m[1])) keys.add(unescape(m[1], "'"));
    for (const m of text.matchAll(MAP_DECL)) for (const v of (m[2] ?? '').matchAll(MAP_VALUE)) if (v[1]) keys.add(unescape(v[1], "'"));
  }
  for (const d of WIDGET_DEFINITIONS) keys.add(d.label);
  for (const e of [...WIDGET_EVENTS, ...PAGE_EVENTS]) keys.add(e.label);
  for (const a of ACTIONS) keys.add(a.label);
  for (const g of ACTION_GROUPS) keys.add(g.label);
  for (const v of Object.values(OPERATOR_LABELS)) keys.add(v);
  return keys;
}
