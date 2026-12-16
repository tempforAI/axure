import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface Anchor {
  x: number;
  y: number;
  /** Width/height of the anchor element (popover opens below or to the right). */
  width?: number;
  height?: number;
}

export function portalRoot(): HTMLElement {
  if (typeof document === 'undefined') return null as unknown as HTMLElement;
  return (document.querySelector('.pe-root') as HTMLElement | null) ?? document.body;
}

/** Floating layer positioned at an anchor, clamped into the viewport; closes on outside click / Escape. */
export function Popover({ anchor, onClose, children, placement = 'below', className }: { anchor: Anchor; onClose(): void; children: ReactNode; placement?: 'below' | 'right'; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: anchor.x, top: anchor.y + (placement === 'below' ? anchor.height ?? 0 : 0) });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    let left = placement === 'right' ? anchor.x + (anchor.width ?? 0) : anchor.x;
    let top = placement === 'below' ? anchor.y + (anchor.height ?? 0) + 2 : anchor.y;
    if (left + r.width > vw - 4) left = placement === 'right' ? anchor.x - r.width : vw - r.width - 4;
    if (top + r.height > vh - 4) top = Math.max(4, placement === 'below' ? anchor.y - r.height - 2 : vh - r.height - 4);
    setPos({ left: Math.max(4, left), top: Math.max(4, top) });
  }, [anchor.x, anchor.y, anchor.width, anchor.height, placement]);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.pe-popover')) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const t = setTimeout(() => window.addEventListener('pointerdown', down, true), 0);
    window.addEventListener('keydown', key, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);
  return createPortal(
    <div ref={ref} className={`pe-popover ${className ?? ''}`} style={{ left: pos.left, top: pos.top }} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {children}
    </div>,
    portalRoot(),
  );
}
