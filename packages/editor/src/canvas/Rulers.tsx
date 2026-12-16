import { useDocStore, useSelection, useTransient, useViewport, RULER, currentDiagram, viewRect } from '../store';
import { addGuide } from './Overlay';

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

function ticks(length: number, pan: number, zoom: number) {
  const step = STEPS.find((s) => s * zoom >= 60) ?? 5000;
  const minor = step / (step % 5 === 0 ? 5 : 2);
  const start = Math.floor(-pan / zoom / step) * step;
  const end = (length - pan) / zoom;
  const out: Array<{ pos: number; label?: string; major: boolean }> = [];
  for (let v = start; v <= end; v += minor) {
    const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    out.push({ pos: v * zoom + pan, label: major ? String(Math.round(v)) : undefined, major });
  }
  return out;
}

/** Horizontal and vertical rulers; drag from a ruler to create a guide (Ctrl/Cmd: global guide). */
export function Rulers() {
  const zoom = useViewport((s) => s.zoom);
  const panX = useViewport((s) => s.panX);
  const panY = useViewport((s) => s.panY);
  const w = useViewport((s) => s.canvasWidth);
  const h = useViewport((s) => s.canvasHeight);
  const ids = useSelection((s) => s.ids);
  useDocStore((s) => s.version);
  const project = useDocStore.getState().project;
  const d = currentDiagram();
  const viewId = useViewport((s) => s.viewId);
  const sel = project && d && ids.length ? ids.map((id) => viewRect(project, d, id, viewId)) : [];
  const sx1 = sel.length ? Math.min(...sel.map((r) => r.x)) : 0;
  const sx2 = sel.length ? Math.max(...sel.map((r) => r.x + r.width)) : 0;
  const sy1 = sel.length ? Math.min(...sel.map((r) => r.y)) : 0;
  const sy2 = sel.length ? Math.max(...sel.map((r) => r.y + r.height)) : 0;

  const startGuide = (axis: 'x' | 'y') => (e: React.PointerEvent) => {
    e.preventDefault();
    const canvas = (e.currentTarget.parentElement?.querySelector('.pe-canvas') as HTMLElement | null) ?? null;
    if (!canvas) return;
    const global = e.ctrlKey || e.metaKey;
    const move = (ev: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const v = useViewport.getState();
      const position = axis === 'x' ? (ev.clientX - r.left - v.panX) / v.zoom : (ev.clientY - r.top - v.panY) / v.zoom;
      useTransient.setState({ guide: { axis, position: Math.round(position), global } });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const g = useTransient.getState().guide;
      useTransient.setState({ guide: null });
      const r = canvas.getBoundingClientRect();
      const inside = axis === 'x' ? ev.clientX > r.left : ev.clientY > r.top;
      if (g && inside) addGuide(g.axis, g.position, g.global);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <>
      <div className="pe-ruler-corner" />
      <div className="pe-ruler pe-ruler-top" style={{ left: RULER, height: RULER }} onPointerDown={startGuide('x')}>
        {sel.length > 0 && <div className="pe-ruler-sel" style={{ left: sx1 * zoom + panX, width: Math.max(1, (sx2 - sx1) * zoom) }} />}
        {ticks(w, panX, zoom).map((tk, i) => (
          <div key={i} className={tk.major ? 'pe-tick pe-tick-major' : 'pe-tick'} style={{ left: tk.pos }}>
            {tk.label && <span>{tk.label}</span>}
          </div>
        ))}
      </div>
      <div className="pe-ruler pe-ruler-left" style={{ top: RULER, width: RULER }} onPointerDown={startGuide('y')}>
        {sel.length > 0 && <div className="pe-ruler-sel" style={{ top: sy1 * zoom + panY, height: Math.max(1, (sy2 - sy1) * zoom) }} />}
        {ticks(h, panY, zoom).map((tk, i) => (
          <div key={i} className={tk.major ? 'pe-tick pe-tick-major' : 'pe-tick'} style={{ top: tk.pos }}>
            {tk.label && <span>{tk.label}</span>}
          </div>
        ))}
      </div>
    </>
  );
}
