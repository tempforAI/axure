/** Shared helpers for the Style panel. */
import clsx from 'clsx';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { mergeDeep, resolveStyle, type Id, type Project, type Style, type StyleOverride, type Widget } from '@prototyle/core';
import { t } from '../../i18n';
import { viewWidget, type WidgetPatch } from '../../store';
import { patchSelection } from '../../commands';

/** Collapsible panel section. */
export function Section({ title, children, right, defaultOpen = true, id }: { title: ReactNode; children: ReactNode; right?: ReactNode; defaultOpen?: boolean; id?: string }) {
  const key = id ? `pe-sec-${id}` : null;
  const [open, setOpen] = useState(() => {
    if (!key || typeof localStorage === 'undefined') return defaultOpen;
    const v = localStorage.getItem(key);
    return v === null ? defaultOpen : v === '1';
  });
  return (
    <section className={clsx('pe-section', !open && 'pe-collapsed')}>
      <header
        className="pe-section-head"
        onClick={() => {
          setOpen(!open);
          if (key) try {
            localStorage.setItem(key, open ? '0' : '1');
          } catch {
            /* ignore */
          }
        }}
      >
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="pe-section-title">{title}</span>
        <span className="pe-spacer" />
        {right && <span onClick={(e) => e.stopPropagation()}>{right}</span>}
      </header>
      {open && <div className="pe-section-body">{children}</div>}
    </section>
  );
}

export function Row({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('pe-prop-row', className)}>{children}</div>;
}

/** Style as rendered: view overrides + style library reference. */
export function effectiveStyle(project: Project, w: Widget, viewId: Id | null): Style {
  return resolveStyle(viewWidget(project, w, viewId), project.styles);
}

/** Value if all items agree, otherwise null (mixed). */
export function common<T>(items: T[], get: (x: T) => unknown): unknown {
  if (!items.length) return null;
  const first = JSON.stringify(get(items[0]!));
  for (const it of items) if (JSON.stringify(get(it)) !== first) return null;
  return get(items[0]!);
}

function overlaps(a: unknown, b: unknown): boolean {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a !== undefined && b !== undefined;
  for (const k of Object.keys(b as object)) {
    const av = (a as Record<string, unknown>)[k];
    if (av === undefined) continue;
    const bv = (b as Record<string, unknown>)[k];
    if (av && bv && typeof av === 'object' && typeof bv === 'object' && !Array.isArray(av)) {
      if (overlaps(av, bv)) return true;
    } else return true;
  }
  return false;
}

/**
 * Apply a style change to the selection. A widget whose library style defines the same
 * property is detached from it (the library style would otherwise win when rendering).
 */
export function setStyle(project: Project, label: string, patch: StyleOverride, mergeKey?: string, ids?: Id[]): void {
  patchSelection(
    label,
    (w: Widget) => {
      const def = w.styleRef ? project.styles.find((s) => s.id === w.styleRef) : undefined;
      if (def && overlaps(def.style, patch)) {
        return { style: mergeDeep(mergeDeep(w.style, def.style), patch) as StyleOverride, styleRef: undefined } as WidgetPatch;
      }
      return { style: patch };
    },
    mergeKey,
    ids,
  );
}

export const FONT_FAMILIES = [
  { value: 'Inter, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", Arial, sans-serif', label: 'Inter / System' },
  { value: 'Arial, Helvetica, sans-serif', label: 'Arial' },
  { value: '"Helvetica Neue", Helvetica, Arial, sans-serif', label: 'Helvetica' },
  { value: '"PingFang SC", "Microsoft YaHei", sans-serif', label: 'PingFang SC / 微软雅黑' },
  { value: '"Noto Sans SC", "Source Han Sans SC", sans-serif', label: 'Noto Sans SC / 思源黑体' },
  { value: '"SimSun", "Songti SC", serif', label: 'SimSun / 宋体' },
  { value: 'Georgia, "Times New Roman", serif', label: 'Georgia' },
  { value: '"Times New Roman", Times, serif', label: 'Times New Roman' },
  { value: 'Verdana, Geneva, sans-serif', label: 'Verdana' },
  { value: '"Courier New", Courier, monospace', label: 'Courier New' },
  { value: 'ui-monospace, Menlo, Consolas, monospace', label: 'Monospace' },
  { value: '"Comic Sans MS", "Comic Sans", cursive', label: 'Comic Sans' },
];

export const FONT_WEIGHTS = [
  { value: '100', label: 'Thin' },
  { value: '300', label: 'Light' },
  { value: '400', label: 'Regular' },
  { value: '500', label: 'Medium' },
  { value: '600', label: 'Semibold' },
  { value: '700', label: 'Bold' },
  { value: '900', label: 'Black' },
];

export function tr(label: string): string {
  return t(label);
}
