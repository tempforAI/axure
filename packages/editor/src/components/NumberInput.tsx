import clsx from 'clsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface NumberInputProps {
  value: number | null | undefined;
  onChange(value: number, final: boolean): void;
  label?: ReactNode;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  suffix?: string;
  title?: string;
  disabled?: boolean;
  /** Shown when value is null (mixed selection). */
  placeholder?: string;
  className?: string;
  width?: number;
}

function clampValue(v: number, min?: number, max?: number) {
  if (min !== undefined) v = Math.max(min, v);
  if (max !== undefined) v = Math.min(max, v);
  return v;
}

function round(v: number, precision: number) {
  const f = 10 ** precision;
  return Math.round(v * f) / f;
}

/** Numeric field; drag the label horizontally to scrub, arrow keys step (shift ×10). */
export function NumberInput({ value, onChange, label, min, max, step = 1, precision = 0, suffix, title, disabled, placeholder = '—', className, width }: NumberInputProps) {
  const fmt = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) ? '' : String(round(v, precision)));
  const [text, setText] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const commit = (raw: string) => {
    const n = parseFloat(raw);
    if (Number.isFinite(n)) {
      const v = round(clampValue(n, min, max), precision);
      onChange(v, true);
      setText(fmt(v));
    } else setText(fmt(value));
  };

  const onScrubStart = (e: React.PointerEvent) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const start = value ?? 0;
    let last = start;
    const move = (ev: PointerEvent) => {
      const delta = Math.round((ev.clientX - startX) / 2) * step * (ev.shiftKey ? 10 : 1);
      const v = round(clampValue(start + delta, min, max), precision);
      if (v !== last) {
        last = v;
        setText(fmt(v));
        onChange(v, false);
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (last !== start) onChange(last, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <label className={clsx('pe-num', disabled && 'pe-disabled', className)} title={title} style={width ? { width } : undefined}>
      {label !== undefined && (
        <span className="pe-num-label" onPointerDown={onScrubStart}>
          {label}
        </span>
      )}
      <input
        className="pe-num-input"
        value={text}
        placeholder={value === null ? placeholder : ''}
        disabled={disabled}
        inputMode="decimal"
        aria-label={title ?? (typeof label === 'string' ? label : undefined)}
        onFocus={(e) => {
          focused.current = true;
          e.target.select();
        }}
        onBlur={(e) => {
          focused.current = false;
          commit(e.target.value);
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            commit((e.target as HTMLInputElement).value);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setText(fmt(value));
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            const v = round(clampValue((value ?? 0) + d, min, max), precision);
            setText(fmt(v));
            onChange(v, true);
          }
        }}
      />
      {suffix && <span className="pe-num-suffix">{suffix}</span>}
    </label>
  );
}
