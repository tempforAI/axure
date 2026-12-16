import clsx from 'clsx';
import { useRef } from 'react';

/** Drag handle that resizes a neighbouring panel. `side` is where the resized panel is. */
export function ResizeHandle({ value, onChange, side, min = 160, max = 640, axis = 'x', className }: { value: number; onChange(v: number): void; side: 'left' | 'right' | 'top' | 'bottom'; min?: number; max?: number; axis?: 'x' | 'y'; className?: string }) {
  const start = useRef<{ pos: number; value: number } | null>(null);
  return (
    <div
      className={clsx('pe-resize', axis === 'x' ? 'pe-resize-x' : 'pe-resize-y', className)}
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        start.current = { pos: axis === 'x' ? e.clientX : e.clientY, value };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const d = (axis === 'x' ? e.clientX : e.clientY) - start.current.pos;
        const sign = side === 'left' || side === 'top' ? 1 : -1;
        onChange(Math.max(min, Math.min(max, start.current.value + d * sign)));
      }}
      onPointerUp={() => (start.current = null)}
    />
  );
}
