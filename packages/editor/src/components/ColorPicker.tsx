import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { Popover, type Anchor } from './Popover';
import { formatColor, hsvToRgb, parseColor, rgbToHsv, SWATCHES, toHex } from './color';
import { t } from '../i18n';

function useDrag(onMove: (fx: number, fy: number, final: boolean) => void) {
  return (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const emit = (ev: { clientX: number; clientY: number }, final: boolean) => onMove(Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width))), Math.max(0, Math.min(1, (ev.clientY - r.top) / Math.max(1, r.height))), final);
    emit(e, false);
    const move = (ev: PointerEvent) => emit(ev, false);
    const up = (ev: PointerEvent) => {
      emit(ev, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
}

export function ColorPanel({ value, onChange, recent = [] }: { value: string; onChange(v: string, final: boolean): void; recent?: string[] }) {
  const parsed = parseColor(value);
  const [hsv, setHsv] = useState(() => rgbToHsv(parsed));
  const [alpha, setAlpha] = useState(parsed.a);
  const [hex, setHex] = useState(toHex(parsed));
  const lastEmitted = useRef(value);
  useEffect(() => {
    if (value === lastEmitted.current) return;
    const p = parseColor(value);
    setHsv(rgbToHsv(p));
    setAlpha(p.a);
    setHex(toHex(p));
  }, [value]);
  const emit = (h: { h: number; s: number; v: number }, a: number, final: boolean) => {
    const rgb = hsvToRgb(h.h, h.s, h.v);
    const out = formatColor({ ...rgb, a });
    lastEmitted.current = out;
    setHex(toHex({ ...rgb, a }));
    onChange(out, final);
  };
  const svDrag = useDrag((fx, fy, final) => {
    const h = { h: hsv.h, s: fx, v: 1 - fy };
    setHsv(h);
    emit(h, alpha, final);
  });
  const hueDrag = useDrag((fx, _fy, final) => {
    const h = { ...hsv, h: Math.min(359.9, fx * 360) };
    setHsv(h);
    emit(h, alpha, final);
  });
  const alphaDrag = useDrag((fx, _fy, final) => {
    const a = Math.round(fx * 100) / 100;
    setAlpha(a);
    emit(hsv, a, final);
  });
  const hueColor = toHex({ ...hsvToRgb(hsv.h, 1, 1), a: 1 });
  const solid = toHex({ ...hsvToRgb(hsv.h, hsv.s, hsv.v), a: 1 });
  return (
    <div className="pe-color-panel">
      <div className="pe-color-sv" style={{ background: hueColor }} onPointerDown={svDrag}>
        <div className="pe-color-sv-white" />
        <div className="pe-color-sv-black" />
        <div className="pe-color-thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
      <div className="pe-color-hue" onPointerDown={hueDrag}>
        <div className="pe-color-thumb pe-color-thumb-bar" style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </div>
      <div className="pe-color-alpha pe-checker" onPointerDown={alphaDrag}>
        <div className="pe-color-alpha-fill" style={{ background: `linear-gradient(to right, transparent, ${solid})` }} />
        <div className="pe-color-thumb pe-color-thumb-bar" style={{ left: `${alpha * 100}%` }} />
      </div>
      <div className="pe-color-row">
        <input
          className="pe-input pe-color-hex"
          aria-label={t('Hex color')}
          value={hex}
          onChange={(e) => setHex(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          onBlur={() => {
            const p = parseColor(hex.startsWith('#') ? hex : `#${hex}`);
            const h = rgbToHsv(p);
            setHsv(h);
            emit(h, alpha, true);
          }}
        />
        <input
          className="pe-input pe-color-alpha-input"
          aria-label={t('Opacity')}
          value={`${Math.round(alpha * 100)}`}
          onChange={(e) => {
            const n = Math.max(0, Math.min(100, parseInt(e.target.value || '0', 10)));
            if (Number.isFinite(n)) {
              setAlpha(n / 100);
              emit(hsv, n / 100, true);
            }
          }}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <span className="pe-muted-text">%</span>
      </div>
      <div className="pe-swatches">
        {[...new Set([...recent.slice(0, 7), ...SWATCHES])].slice(0, 28).map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            className="pe-swatch pe-checker"
            onClick={() => {
              const p = parseColor(c);
              const h = rgbToHsv(p);
              setHsv(h);
              setAlpha(p.a);
              emit(h, p.a, true);
            }}
          >
            <span style={{ background: c }} />
          </button>
        ))}
      </div>
    </div>
  );
}

export interface ColorPickerProps {
  value: string;
  onChange(value: string, final: boolean): void;
  title?: string;
  recent?: string[];
  showHex?: boolean;
  disabled?: boolean;
}

export function ColorPicker({ value, onChange, title, recent, showHex, disabled }: ColorPickerProps) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  return (
    <span className={clsx('pe-colorpicker', disabled && 'pe-disabled')}>
      <button
        type="button"
        className="pe-swatch pe-swatch-btn pe-checker"
        title={title ?? value}
        aria-label={title ?? t('Color')}
        disabled={disabled}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAnchor(anchor ? null : { x: r.left, y: r.top, width: r.width, height: r.height });
        }}
      >
        <span style={{ background: value }} />
      </button>
      {showHex && <span className="pe-color-text">{value}</span>}
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)}>
          <ColorPanel value={value} onChange={onChange} recent={recent} />
        </Popover>
      )}
    </span>
  );
}
