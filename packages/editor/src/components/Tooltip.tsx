import { cloneElement, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { portalRoot } from './Popover';

/** Hover tooltip with a short delay. Wraps a single element. */
export function Tooltip({ text, children }: { text: string; children: ReactElement }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const props = children.props as Record<string, unknown>;
  return (
    <>
      {cloneElement(children, {
        onPointerEnter: (e: React.PointerEvent) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          timer.current = setTimeout(() => setPos({ x: r.left + r.width / 2, y: r.bottom + 6 }), 450);
          (props.onPointerEnter as ((e: React.PointerEvent) => void) | undefined)?.(e);
        },
        onPointerLeave: (e: React.PointerEvent) => {
          if (timer.current) clearTimeout(timer.current);
          setPos(null);
          (props.onPointerLeave as ((e: React.PointerEvent) => void) | undefined)?.(e);
        },
        onPointerDown: (e: React.PointerEvent) => {
          if (timer.current) clearTimeout(timer.current);
          setPos(null);
          (props.onPointerDown as ((e: React.PointerEvent) => void) | undefined)?.(e);
        },
      })}
      {pos && createPortal(<div className="pe-tooltip" style={{ left: pos.x, top: pos.y }}>{text}</div>, portalRoot())}
    </>
  );
}
