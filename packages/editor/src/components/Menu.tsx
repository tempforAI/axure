import clsx from 'clsx';
import { Check, ChevronRight } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Popover, type Anchor } from './Popover';

export interface MenuItem {
  id?: string;
  label: string;
  shortcut?: string;
  icon?: LucideIcon;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
  onSelect?(): unknown;
  submenu?: MenuEntry[];
}
export type MenuEntry = MenuItem | 'separator' | { header: string };

/** Vertical list of menu items (used by dropdowns, context menus and the menu bar). */
export function MenuList({ items, onClose }: { items: MenuEntry[]; onClose(): void }) {
  const [sub, setSub] = useState<{ index: number; anchor: Anchor } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compact = items.filter((it, i) => !(it === 'separator' && (i === 0 || items[i - 1] === 'separator' || i === items.length - 1)));
  return (
    <div className="pe-menu" role="menu">
      {compact.map((it, i) => {
        if (it === 'separator') return <div key={`s${i}`} className="pe-menu-sep" role="separator" />;
        if ('header' in it) return <div key={`h${i}`} className="pe-menu-header">{it.header}</div>;
        const Icon = it.icon;
        return (
          <div
            key={it.id ?? `${it.label}${i}`}
            role="menuitem"
            aria-disabled={it.disabled}
            className={clsx('pe-menu-item', it.disabled && 'pe-disabled', it.danger && 'pe-danger', sub?.index === i && 'pe-open')}
            onPointerEnter={(e) => {
              if (timer.current) clearTimeout(timer.current);
              if (it.submenu) {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setSub({ index: i, anchor: { x: r.left, y: r.top - 4, width: r.width, height: r.height } });
              } else timer.current = setTimeout(() => setSub(null), 150);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (it.disabled) return;
              if (it.submenu) {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setSub({ index: i, anchor: { x: r.left, y: r.top - 4, width: r.width, height: r.height } });
                return;
              }
              onClose();
              it.onSelect?.();
            }}
          >
            <span className="pe-menu-check">{it.checked ? <Check size={13} /> : Icon ? <Icon size={14} /> : null}</span>
            <span className="pe-menu-label">{it.label}</span>
            {it.shortcut && <span className="pe-menu-shortcut">{it.shortcut}</span>}
            {it.submenu && <ChevronRight size={13} className="pe-menu-arrow" />}
          </div>
        );
      })}
      {sub && (() => {
        const entry = compact[sub.index];
        if (!entry || entry === 'separator' || 'header' in entry || !entry.submenu) return null;
        return (
          <Popover anchor={sub.anchor} placement="right" onClose={() => setSub(null)}>
            <MenuList items={entry.submenu} onClose={onClose} />
          </Popover>
        );
      })()}
    </div>
  );
}

/** Button that opens a dropdown menu. */
export function Dropdown({ trigger, items, className, title }: { trigger: ReactNode; items: MenuEntry[] | (() => MenuEntry[]); className?: string; title?: string }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  return (
    <>
      <button
        type="button"
        title={title}
        aria-haspopup="menu"
        className={clsx('pe-dropdown-trigger', anchor && 'pe-active', className)}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAnchor(anchor ? null : { x: r.left, y: r.top, width: r.width, height: r.height });
        }}
      >
        {trigger}
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)}>
          <MenuList items={typeof items === 'function' ? items() : items} onClose={() => setAnchor(null)} />
        </Popover>
      )}
    </>
  );
}

/** A context menu at a screen point. */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuEntry[]; onClose(): void }) {
  return (
    <Popover anchor={{ x, y }} placement="right" onClose={onClose}>
      <MenuList items={items} onClose={onClose} />
    </Popover>
  );
}
