import type { Fill, ShapeKind, Style } from '@prototyle/core';
import { escapeHtml } from '../sanitize';
import { resolveImageSrc } from '../style';

const f = (n: number) => String(Math.round(n * 100) / 100);

/** SVG path data for a shape kind inside a w×h box (origin top-left). */
export function shapePath(kind: ShapeKind, w: number, h: number): string {
  const W = Math.max(0, w);
  const H = Math.max(0, h);
  const pts = (list: Array<[number, number]>) => `M${list.map(([x, y]) => `${f(x)},${f(y)}`).join(' L')} Z`;
  switch (kind) {
    case 'triangle':
      return pts([[W / 2, 0], [W, H], [0, H]]);
    case 'diamond':
      return pts([[W / 2, 0], [W, H / 2], [W / 2, H], [0, H / 2]]);
    case 'hexagon':
      return pts([[W * 0.25, 0], [W * 0.75, 0], [W, H / 2], [W * 0.75, H], [W * 0.25, H], [0, H / 2]]);
    case 'star': {
      const out: Array<[number, number]> = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 0.5 : 0.21;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        out.push([W / 2 + Math.cos(a) * r * W, H * 0.53 + Math.sin(a) * r * H * 1.04]);
      }
      return pts(out);
    }
    case 'heart': {
      const P = (x: number, y: number) => `${f(x * W)},${f(y * H)}`;
      return `M${P(0.5, 0.96)} C${P(0.5, 0.96)} ${P(0, 0.64)} ${P(0, 0.32)} C${P(0, 0.12)} ${P(0.15, 0)} ${P(0.3, 0)} C${P(0.4, 0)} ${P(0.47, 0.06)} ${P(0.5, 0.15)} C${P(0.53, 0.06)} ${P(0.6, 0)} ${P(0.7, 0)} C${P(0.85, 0)} ${P(1, 0.12)} ${P(1, 0.32)} C${P(1, 0.64)} ${P(0.5, 0.96)} ${P(0.5, 0.96)} Z`;
    }
    case 'parallelogram': {
      const s = Math.min(W * 0.2, H * 0.6);
      return pts([[s, 0], [W, 0], [W - s, H], [0, H]]);
    }
    case 'trapezoid': {
      const s = Math.min(W * 0.2, H * 0.6);
      return pts([[s, 0], [W - s, 0], [W, H], [0, H]]);
    }
    case 'arrowRight': {
      const hl = Math.min(W * 0.45, H);
      return pts([[0, H * 0.28], [W - hl, H * 0.28], [W - hl, 0], [W, H / 2], [W - hl, H], [W - hl, H * 0.72], [0, H * 0.72]]);
    }
    case 'arrowLeft': {
      const hl = Math.min(W * 0.45, H);
      return pts([[W, H * 0.28], [hl, H * 0.28], [hl, 0], [0, H / 2], [hl, H], [hl, H * 0.72], [W, H * 0.72]]);
    }
    case 'cross': {
      const tx = W / 3;
      const ty = H / 3;
      return pts([[tx, 0], [W - tx, 0], [W - tx, ty], [W, ty], [W, H - ty], [W - tx, H - ty], [W - tx, H], [tx, H], [tx, H - ty], [0, H - ty], [0, ty], [tx, ty]]);
    }
    case 'speechBubble': {
      const bh = H * 0.78;
      const r = Math.min(10, W / 4, bh / 4);
      return `M${f(r)},0 H${f(W - r)} Q${f(W)},0 ${f(W)},${f(r)} V${f(bh - r)} Q${f(W)},${f(bh)} ${f(W - r)},${f(bh)} H${f(W * 0.38)} L${f(W * 0.18)},${f(H)} L${f(W * 0.22)},${f(bh)} H${f(r)} Q0,${f(bh)} 0,${f(bh - r)} V${f(r)} Q0,0 ${f(r)},0 Z`;
    }
    case 'document':
      return `M0,0 H${f(W)} V${f(H * 0.84)} C${f(W * 0.72)},${f(H * 0.66)} ${f(W * 0.32)},${f(H * 1.04)} 0,${f(H * 0.86)} Z`;
    case 'database': {
      const ry = Math.min(H * 0.15, W * 0.25);
      return `M0,${f(ry)} A${f(W / 2)},${f(ry)} 0 0 1 ${f(W)},${f(ry)} V${f(H - ry)} A${f(W / 2)},${f(ry)} 0 0 1 0,${f(H - ry)} Z`;
    }
    case 'ellipse':
      return `M0,${f(H / 2)} A${f(W / 2)},${f(H / 2)} 0 1 0 ${f(W)},${f(H / 2)} A${f(W / 2)},${f(H / 2)} 0 1 0 0,${f(H / 2)} Z`;
    case 'actor':
    case 'rectangle':
    default:
      return pts([[0, 0], [W, 0], [W, H], [0, H]]);
  }
}

/** Extra outline drawn on top of a shape (the lid of a database cylinder). */
export function shapeOverlayPath(kind: ShapeKind, w: number, h: number): string | null {
  if (kind !== 'database') return null;
  const ry = Math.min(h * 0.15, w * 0.25);
  return `M0,${f(ry)} A${f(w / 2)},${f(ry)} 0 0 0 ${f(w)},${f(ry)}`;
}

/** Stick figure path for the actor shape, inside w×h. */
export function actorPath(w: number, h: number): { head: { cx: number; cy: number; r: number }; d: string } {
  const r = Math.max(2, Math.min(w * 0.22, h * 0.13));
  const cx = w / 2;
  const cy = r;
  const neck = 2 * r;
  const hip = h * 0.62;
  const arms = neck + (hip - neck) * 0.3;
  return { head: { cx, cy, r }, d: `M${f(cx)},${f(neck)} V${f(hip)} M0,${f(arms)} H${f(w)} M${f(cx)},${f(hip)} L${f(w * 0.08)},${f(h)} M${f(cx)},${f(hip)} L${f(w * 0.92)},${f(h)}` };
}

let gradientSeq = 0;

/** SVG `fill` attribute value plus any `<defs>` needed for gradients or image fills. */
export function svgFill(fill: Fill | undefined, assetUrl?: (src: string) => string): { fill: string; defs: string } {
  if (!fill) return { fill: 'none', defs: '' };
  const img = fill.image ? resolveImageSrc(fill.image, assetUrl) : null;
  const id = `pty-g${++gradientSeq}-${Math.random().toString(36).slice(2, 7)}`;
  const stops = (fill.stops?.length ? fill.stops : [{ offset: 0, color: fill.color ?? '#ffffff' }, { offset: 1, color: '#000000' }])
    .map((s) => `<stop offset="${Math.max(0, Math.min(1, s.offset))}" stop-color="${escapeHtml(s.color)}"/>`)
    .join('');
  if (img) {
    const par = fill.imageFit === 'fit' ? 'xMidYMid meet' : fill.imageFit === 'stretch' ? 'none' : 'xMidYMid slice';
    return {
      fill: `url(#${id})`,
      defs: `<pattern id="${id}" patternContentUnits="objectBoundingBox" width="1" height="1"><image href="${escapeHtml(img)}" width="1" height="1" preserveAspectRatio="${par}"/></pattern>`,
    };
  }
  if (fill.type === 'solid') return { fill: escapeHtml(fill.color ?? 'none'), defs: '' };
  if (fill.type === 'linear') {
    // CSS angle semantics: 0deg points up, 90deg points right.
    const a = (((fill.angle ?? 180) % 360) * Math.PI) / 180;
    const dx = Math.sin(a) / 2;
    const dy = -Math.cos(a) / 2;
    return {
      fill: `url(#${id})`,
      defs: `<linearGradient id="${id}" x1="${f(0.5 - dx)}" y1="${f(0.5 - dy)}" x2="${f(0.5 + dx)}" y2="${f(0.5 + dy)}">${stops}</linearGradient>`,
    };
  }
  if (fill.type === 'radial') return { fill: `url(#${id})`, defs: `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5">${stops}</radialGradient>` };
  return { fill: 'none', defs: '' };
}

export function svgStroke(style: Style): { stroke: string; width: number; dash: string } {
  const b = style.border;
  if (!b || b.style === 'none' || !(b.width > 0)) return { stroke: 'none', width: 0, dash: '' };
  const dash = b.style === 'dashed' ? `${b.width * 4} ${b.width * 2}` : b.style === 'dotted' ? `${b.width} ${b.width * 1.5}` : '';
  return { stroke: escapeHtml(b.color), width: b.width, dash };
}

/** Full SVG markup for a filled/stroked shape in a w×h box (stroke kept inside the box). */
export function shapeSvg(kind: ShapeKind, w: number, h: number, style: Style, assetUrl?: (src: string) => string): string {
  const { stroke, width: sw, dash } = svgStroke(style);
  const { fill, defs } = svgFill(style.fill, assetUrl);
  const iw = Math.max(0, w - sw);
  const ih = Math.max(0, h - sw);
  const strokeAttrs = `stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round"`;
  let body: string;
  if (kind === 'actor') {
    const a = actorPath(iw, ih);
    const col = stroke === 'none' ? escapeHtml(style.text.color) : stroke;
    const lw = Math.max(1, sw || 1.5);
    body = `<circle cx="${f(a.head.cx)}" cy="${f(a.head.cy)}" r="${f(a.head.r)}" fill="${fill}" stroke="${col}" stroke-width="${lw}"/><path d="${a.d}" fill="none" stroke="${col}" stroke-width="${lw}" stroke-linecap="round"/>`;
  } else {
    body = `<path d="${shapePath(kind, iw, ih)}" fill="${fill}" ${strokeAttrs}/>`;
    const overlay = shapeOverlayPath(kind, iw, ih);
    if (overlay) body += `<path d="${overlay}" fill="none" ${strokeAttrs}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}" height="${f(h)}" viewBox="0 0 ${f(w)} ${f(h)}" style="position:absolute;left:0;top:0;overflow:visible" aria-hidden="true">${defs ? `<defs>${defs}</defs>` : ''}<g transform="translate(${f(sw / 2)},${f(sw / 2)})">${body}</g></svg>`;
}
