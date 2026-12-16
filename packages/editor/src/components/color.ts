export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', transparent: 'rgba(0,0,0,0)' };

export function parseColor(input: string | undefined | null): RGBA {
  let s = (input ?? '').trim().toLowerCase();
  if (NAMED[s]) s = NAMED[s]!;
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let hex = m[1]!;
    if (hex.length === 3 || hex.length === 4) hex = hex.split('').map((c) => c + c).join('');
    const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? Math.round((n(6) / 255) * 100) / 100 : 1 };
  }
  m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) {
    const p = m[1]!.split(/[,\s/]+/).filter(Boolean).map((x) => parseFloat(x));
    return { r: clamp255(p[0]), g: clamp255(p[1]), b: clamp255(p[2]), a: p[3] === undefined || Number.isNaN(p[3]) ? 1 : Math.max(0, Math.min(1, p[3]!)) };
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

function clamp255(v: number | undefined) {
  return Math.max(0, Math.min(255, Math.round(v ?? 0)));
}

export function toHex({ r, g, b }: RGBA): string {
  return `#${[r, g, b].map((v) => clamp255(v).toString(16).padStart(2, '0')).join('')}`;
}

/** Hex when opaque, rgba() otherwise. */
export function formatColor(c: RGBA): string {
  if (c.a >= 1) return toHex(c);
  return `rgba(${clamp255(c.r)},${clamp255(c.g)},${clamp255(c.b)},${Math.round(c.a * 100) / 100})`;
}

export function rgbToHsv({ r, g, b }: RGBA): { h: number; s: number; v: number } {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === rr) h = ((gg - bb) / d) % 6;
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rgb: [number, number, number];
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return { r: Math.round((rgb[0] + m) * 255), g: Math.round((rgb[1] + m) * 255), b: Math.round((rgb[2] + m) * 255) };
}

export const SWATCHES = ['#ffffff', '#f2f3f5', '#c9cdd4', '#8f959e', '#4e5969', '#1f2329', '#000000', '#3370ff', '#14c9c9', '#00b42a', '#ffc60a', '#ff7d00', '#f54a45', '#d136d1', '#7f3bf5', '#e8efff', '#e8fffb', '#e8ffea', '#fff7e8', '#ffece8', 'rgba(0,0,0,0)'];
