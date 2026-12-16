/** Application menu bar (hidden on desktop, where native menus send MenuCommands). */
import clsx from 'clsx';
import { useState } from 'react';
import { MenuList, Popover, type Anchor } from '../components';
import { t, useT } from '../i18n';
import { useDocStore, useSelection, useUi } from '../store';
import { menuBarMenus } from './menuDefs';

export function MenuBar() {
  useT();
  // Re-render when state used by menu labels changes.
  useDocStore((s) => s.version);
  useSelection((s) => s.ids);
  useUi((s) => s.theme);
  const [open, setOpen] = useState<{ id: string; anchor: Anchor } | null>(null);
  const menus = menuBarMenus();
  const openAt = (id: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setOpen({ id, anchor: { x: r.left, y: r.top, width: r.width, height: r.height } });
  };
  const current = open ? menus.find((m) => m.id === open.id) : undefined;
  return (
    <nav className="pe-menubar" role="menubar" data-testid="menubar">
      <span className="pe-logo" aria-label="Prototyle">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" fill="var(--pe-accent)" />
          <path d="M8 16V8h5a3 3 0 0 1 0 6H8" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {menus.map((m) => (
        <button
          key={m.id}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={open?.id === m.id}
          className={clsx('pe-menubar-item', open?.id === m.id && 'pe-active')}
          onClick={(e) => (open?.id === m.id ? setOpen(null) : openAt(m.id, e.currentTarget))}
          onMouseEnter={(e) => open && open.id !== m.id && openAt(m.id, e.currentTarget)}
        >
          {t(m.label)}
        </button>
      ))}
      {open && current && (
        <Popover anchor={open.anchor} onClose={() => setOpen(null)} className="pe-menubar-pop">
          <MenuList items={current.items()} onClose={() => setOpen(null)} />
        </Popover>
      )}
    </nav>
  );
}
