import { absoluteRect, elbowPath, mergeDeep, resolveStyle, type ConnectorEnd, type MenuItem, type ShapeKind, type Style, type TreeNode, type Widget } from '@prototyle/core';
import { iconSvg } from '../icons';
import { escapeHtml, safeFrameUrl, safeLinkUrl, safeMediaUrl } from '../sanitize';
import { sanitizeSvg } from '../sanitize';
import { applyCss, fillToCss, borderSideCss, resolveImageSrc, styleToCss, textCss } from '../style';
import { makeAssetResolver } from './assets';
import { shapeSvg, svgStroke } from './shapes';
import { CHANGE_EVENT, type ContentChange, type RenderContext } from './types';

export const ACCENT = '#3370ff';

type Css = Partial<CSSStyleDeclaration>;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, css?: Css, attrs?: Record<string, string>): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (css) applyCss(el, css);
  if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function svgEl(markup: string): Element {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  return holder.firstElementChild ?? holder;
}

function emit(el: HTMLElement, detail: ContentChange): void {
  el.dispatchEvent(new CustomEvent(CHANGE_EVENT, { bubbles: true, detail }));
}

/** Style of a widget for rendering. */
export function widgetStyle(w: Widget, ctx: RenderContext): Style {
  return ctx.style ? ctx.style(w) : resolveStyle(w, ctx.project.styles ?? []);
}

function textOf(w: Widget, ctx: RenderContext): string {
  return ctx.text ? ctx.text(w) : (w.text ?? '');
}

function assets(ctx: RenderContext) {
  return makeAssetResolver(ctx.project, ctx.assetUrl);
}

/** A block of text honouring the text style; bulleted text becomes a list. */
export function textLayer(text: string, style: Style): HTMLElement {
  if (style.text.bulleted) {
    const ul = h('ul', { margin: '0', paddingLeft: '1.3em', position: 'relative', width: '100%', boxSizing: 'border-box', textAlign: style.text.align });
    for (const line of text.split('\n')) {
      const li = h('li');
      li.textContent = line;
      ul.appendChild(li);
    }
    return ul;
  }
  const span = h('div', { position: 'relative', width: '100%', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', wordBreak: 'break-word', textAlign: style.text.align, pointerEvents: 'none' }, { 'data-pty-text': '' });
  span.textContent = text;
  return span;
}

function baseRoot(w: Widget, css: Css = {}): HTMLDivElement {
  const root = h('div', { position: 'relative', width: `${w.width}px`, height: `${w.height}px`, boxSizing: 'border-box', ...css });
  root.setAttribute('data-pty-type', w.type);
  return root;
}

function boxWidget(w: Widget, ctx: RenderContext, style: Style, withText = true): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  const text = withText ? textOf(w, ctx) : '';
  if (text) root.appendChild(textLayer(text, style));
  return root;
}

function shapeKindOf(w: Widget): ShapeKind | null {
  switch (w.type) {
    case 'shape':
      return w.props.shape ?? 'rectangle';
    case 'flowDiamond':
      return 'diamond';
    case 'flowDocument':
      return 'document';
    case 'flowParallelogram':
      return 'parallelogram';
    case 'flowDatabase':
      return 'database';
    case 'flowActor':
      return 'actor';
    default:
      return null;
  }
}

function svgShapeWidget(kind: ShapeKind, w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  const svg = svgEl(shapeSvg(kind, w.width, kind === 'actor' ? Math.max(4, w.height * 0.74) : w.height, style, assets(ctx))) as HTMLElement;
  if (style.shadow) svg.style.filter = `drop-shadow(${style.shadow.x}px ${style.shadow.y}px ${style.shadow.blur / 2}px ${style.shadow.color})`;
  root.appendChild(svg);
  const text = textOf(w, ctx);
  if (kind === 'actor') {
    root.style.justifyContent = 'flex-end';
    if (text) {
      const t = textLayer(text, style);
      t.style.textAlign = 'center';
      root.appendChild(t);
    }
    return root;
  }
  if (text) {
    const t = textLayer(text, style);
    if (kind === 'parallelogram' || kind === 'trapezoid' || kind === 'diamond' || kind === 'hexagon') t.style.padding = `0 ${Math.round(w.width * (kind === 'diamond' ? 0.18 : 0.1))}px`;
    if (kind === 'speechBubble') t.style.marginBottom = `${Math.round(w.height * 0.22)}px`;
    if (kind === 'database') t.style.marginTop = `${Math.round(Math.min(w.height * 0.15, w.width * 0.25))}px`;
    root.appendChild(t);
  }
  return root;
}

function imageGlyph(w: Widget, color = '#a8aeb7'): HTMLElement {
  const size = Math.max(12, Math.min(56, Math.min(w.width, w.height) * 0.4));
  const g = h('div', { position: 'absolute', left: '50%', top: '50%', width: `${size}px`, height: `${size}px`, transform: 'translate(-50%,-50%)', pointerEvents: 'none' });
  g.innerHTML = iconSvg('image', { color, strokeWidth: 1.6 });
  return g;
}

function imageWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  const css = styleToCss(style, w, { assetUrl: assets(ctx) });
  applyCss(root, css);
  root.style.overflow = 'hidden';
  root.style.padding = '0';
  const src = resolveImageSrc(w.props.imageSrc, assets(ctx));
  if (src) {
    root.style.backgroundColor = 'transparent';
    root.style.backgroundImage = 'none';
    const fit = String((w.props.imageFit as string | undefined) ?? 'fill');
    const img = h('img', { display: 'block', width: '100%', height: '100%', objectFit: fit === 'fit' ? 'contain' : fit === 'cover' ? 'cover' : fit === 'none' ? 'none' : 'fill', pointerEvents: 'none', userSelect: 'none' }, { alt: w.props.imageAlt ?? '', draggable: 'false' });
    img.src = src;
    root.appendChild(img);
  } else {
    root.appendChild(imageGlyph(w));
  }
  const text = textOf(w, ctx);
  if (text) {
    const t = textLayer(text, style);
    t.style.position = 'absolute';
    t.style.left = '0';
    t.style.top = '50%';
    t.style.transform = 'translateY(-50%)';
    root.appendChild(t);
  }
  return root;
}

function placeholderWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = boxWidget(w, ctx, style, false);
  const stroke = style.border.style !== 'none' && style.border.width > 0 ? style.border.color : '#1f2329';
  root.insertBefore(svgEl(`<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100" style="position:absolute;inset:0;pointer-events:none"><path d="M0,0 L100,100 M100,0 L0,100" stroke="${escapeHtml(stroke)}" stroke-width="1" vector-effect="non-scaling-stroke" fill="none"/></svg>`), root.firstChild);
  const text = textOf(w, ctx);
  if (text) {
    const t = textLayer(text, style);
    const inner = t.ownerDocument.createElement('span');
    inner.textContent = text;
    inner.style.background = root.style.backgroundColor || '#ffffff';
    inner.style.padding = '0 4px';
    t.textContent = '';
    t.appendChild(inner);
    root.appendChild(t);
  }
  return root;
}

function lineWidget(w: Widget, style: Style, vertical: boolean): HTMLDivElement {
  const root = baseRoot(w, { opacity: String(style.opacity ?? 1) });
  const line = h('div', vertical
    ? { position: 'absolute', top: '0', bottom: '0', left: '50%', width: '0', borderLeft: borderSideCss(style.border), transform: 'translateX(-50%)' }
    : { position: 'absolute', left: '0', right: '0', top: '50%', height: '0', borderTop: borderSideCss(style.border), transform: 'translateY(-50%)' });
  root.appendChild(line);
  return root;
}

function arrowHead(x: number, y: number, angle: number, size: number, kind: ConnectorEnd['arrow'], color: string, sw: number): string {
  if (kind === 'none') return '';
  const c = escapeHtml(color);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const p = (dx: number, dy: number) => `${(x + dx * cos - dy * sin).toFixed(2)},${(y + dx * sin + dy * cos).toFixed(2)}`;
  switch (kind) {
    case 'arrow':
      return `<path d="M${p(-size, -size * 0.55)} L${p(0, 0)} L${p(-size, size * 0.55)}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'triangle':
      return `<path d="M${p(0, 0)} L${p(-size, -size * 0.5)} L${p(-size, size * 0.5)} Z" fill="${c}" stroke="${c}" stroke-width="${sw}" stroke-linejoin="round"/>`;
    case 'circle':
      return `<circle cx="${p(-size / 2, 0).split(',')[0]}" cy="${p(-size / 2, 0).split(',')[1]}" r="${(size / 2).toFixed(2)}" fill="${c}"/>`;
    case 'diamond':
      return `<path d="M${p(0, 0)} L${p(-size / 2, -size / 2.4)} L${p(-size, 0)} L${p(-size / 2, size / 2.4)} Z" fill="${c}"/>`;
  }
  return '';
}

function arrowWidget(w: Widget, style: Style): HTMLDivElement {
  const root = baseRoot(w, { opacity: String(style.opacity ?? 1), overflow: 'visible' });
  const { stroke, width: sw, dash } = svgStroke(style);
  const col = stroke === 'none' ? '#1f2329' : stroke;
  const lw = sw || 1;
  const vertical = w.height > w.width;
  const size = Math.max(6, lw * 4);
  const [x1, y1, x2, y2] = vertical ? [w.width / 2, 0, w.width / 2, w.height - lw] : [0, w.height / 2, w.width - lw, w.height / 2];
  const angle = Math.atan2(y2 - y1, x2 - x1);
  root.appendChild(svgEl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w.width}" height="${w.height}" style="position:absolute;left:0;top:0;overflow:visible"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${lw}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>${arrowHead(x2, y2, angle, size, (w.props.arrowHead as ConnectorEnd['arrow']) ?? 'triangle', col, lw)}</svg>`));
  return root;
}

function connectorPoint(end: ConnectorEnd | undefined, fallback: { x: number; y: number }, origin: { x: number; y: number }, ctx: RenderContext): { x: number; y: number } {
  if (end?.widgetId) {
    const r = ctx.rectOf ? ctx.rectOf(end.widgetId) : ctx.diagram.widgets[end.widgetId] ? absoluteRect(ctx.diagram, end.widgetId) : null;
    if (r) {
      const a = end.anchor ?? { x: 0.5, y: 0.5 };
      return { x: r.x + a.x * r.width - origin.x, y: r.y + a.y * r.height - origin.y };
    }
  }
  return end?.point ?? fallback;
}

function connectorWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w, { opacity: String(style.opacity ?? 1), overflow: 'visible' });
  const origin = ctx.rectOf ? (ctx.rectOf(w.id) ?? { x: w.x, y: w.y }) : ctx.diagram.widgets[w.id] ? absoluteRect(ctx.diagram, w.id) : { x: w.x, y: w.y };
  const a = connectorPoint(w.props.from, { x: 0, y: w.height / 2 }, origin, ctx);
  const b = connectorPoint(w.props.to, { x: w.width, y: w.height / 2 }, origin, ctx);
  const { stroke, width: sw, dash } = svgStroke(style);
  const col = stroke === 'none' ? '#1f2329' : stroke;
  const lw = sw || 1;
  const kind = w.props.lineStyle ?? 'straight';
  let d: string;
  let startAngle: number;
  let endAngle: number;
  let mid: { x: number; y: number };
  if (kind === 'elbow') {
    const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    const pts = elbowPath(a, b, horizontal);
    d = `M${pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' L')}`;
    const n = pts.length;
    endAngle = Math.atan2(pts[n - 1]!.y - pts[n - 2]!.y, pts[n - 1]!.x - pts[n - 2]!.x);
    startAngle = Math.atan2(pts[0]!.y - pts[1]!.y, pts[0]!.x - pts[1]!.x);
    if (pts[n - 1]!.x === pts[n - 2]!.x && pts[n - 1]!.y === pts[n - 2]!.y) endAngle = Math.atan2(b.y - a.y, b.x - a.x);
    if (pts[0]!.x === pts[1]!.x && pts[0]!.y === pts[1]!.y) startAngle = Math.atan2(a.y - b.y, a.x - b.x);
    mid = { x: (pts[1]!.x + pts[2]!.x) / 2, y: (pts[1]!.y + pts[2]!.y) / 2 };
  } else if (kind === 'curved') {
    const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    const c1 = horizontal ? { x: (a.x + b.x) / 2, y: a.y } : { x: a.x, y: (a.y + b.y) / 2 };
    const c2 = horizontal ? { x: (a.x + b.x) / 2, y: b.y } : { x: b.x, y: (a.y + b.y) / 2 };
    d = `M${a.x},${a.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${b.x},${b.y}`;
    endAngle = Math.atan2(b.y - c2.y, b.x - c2.x);
    startAngle = Math.atan2(a.y - c1.y, a.x - c1.x);
    if (c2.x === b.x && c2.y === b.y) endAngle = Math.atan2(b.y - a.y, b.x - a.x);
    if (c1.x === a.x && c1.y === a.y) startAngle = Math.atan2(a.y - b.y, a.x - b.x);
    mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  } else {
    d = `M${a.x},${a.y} L${b.x},${b.y}`;
    endAngle = Math.atan2(b.y - a.y, b.x - a.x);
    startAngle = Math.atan2(a.y - b.y, a.x - b.x);
    mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  const size = Math.max(7, lw * 4);
  const heads = arrowHead(b.x, b.y, endAngle, size, w.props.to?.arrow ?? 'none', col, lw) + arrowHead(a.x, a.y, startAngle, size, w.props.from?.arrow ?? 'none', col, lw);
  root.appendChild(svgEl(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, w.width)}" height="${Math.max(1, w.height)}" style="position:absolute;left:0;top:0;overflow:visible;pointer-events:none"><path d="${d}" fill="none" stroke="${col}" stroke-width="${lw}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round"/>${heads}</svg>`));
  const text = textOf(w, ctx);
  if (text) {
    const label = h('div', { position: 'absolute', left: `${mid.x}px`, top: `${mid.y}px`, transform: 'translate(-50%,-50%)', background: '#ffffff', padding: '0 4px', whiteSpace: 'pre', ...textCss(style) });
    label.textContent = text;
    root.appendChild(label);
  }
  return root;
}

function redlineWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w, { opacity: String(style.opacity ?? 1), overflow: 'visible' });
  const color = style.border.color || '#f54a45';
  const c = escapeHtml(color);
  const vertical = w.height > w.width;
  const tick = 5;
  const markup = vertical
    ? `<line x1="${w.width / 2}" y1="0" x2="${w.width / 2}" y2="${w.height}"/><line x1="${w.width / 2 - tick}" y1="0.5" x2="${w.width / 2 + tick}" y2="0.5"/><line x1="${w.width / 2 - tick}" y1="${w.height - 0.5}" x2="${w.width / 2 + tick}" y2="${w.height - 0.5}"/>`
    : `<line x1="0" y1="${w.height / 2}" x2="${w.width}" y2="${w.height / 2}"/><line x1="0.5" y1="${w.height / 2 - tick}" x2="0.5" y2="${w.height / 2 + tick}"/><line x1="${w.width - 0.5}" y1="${w.height / 2 - tick}" x2="${w.width - 0.5}" y2="${w.height / 2 + tick}"/>`;
  root.appendChild(svgEl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w.width}" height="${w.height}" style="position:absolute;left:0;top:0;overflow:visible" stroke="${c}" stroke-width="${style.border.width || 1}">${markup}</svg>`));
  const text = textOf(w, ctx);
  if (text) {
    const label = h('div', { position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', background: '#ffffff', padding: '0 3px', whiteSpace: 'pre', ...textCss(style), color: style.text.color || color });
    label.textContent = text;
    root.appendChild(label);
  }
  return root;
}

function iconWidget(w: Widget, style: Style): HTMLDivElement {
  const root = baseRoot(w, { opacity: String(style.opacity ?? 1), display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: style.cursor ?? '' });
  const holder = h('div', { width: `${Math.min(w.width, w.height)}px`, height: `${Math.min(w.width, w.height)}px`, pointerEvents: 'none', lineHeight: '0' });
  holder.innerHTML = iconSvg(w.props.icon, { color: style.text.color || '#1f2329', strokeWidth: Number(w.props.strokeWidth ?? 2) || 2 });
  root.appendChild(holder);
  if (style.fill.type !== 'none') applyCss(root, { ...fillToCss(style.fill), borderRadius: `${style.cornerRadius}px` });
  return root;
}

function svgWidget(w: Widget, style: Style): HTMLDivElement {
  const root = baseRoot(w, { opacity: String(style.opacity ?? 1), overflow: 'hidden', lineHeight: '0' });
  const clean = sanitizeSvg(w.props.svg);
  if (clean) {
    root.innerHTML = clean;
    const svg = root.firstElementChild as SVGElement | null;
    if (svg) {
      if (!svg.getAttribute('viewBox')) {
        const vw = parseFloat(svg.getAttribute('width') ?? '');
        const vh = parseFloat(svg.getAttribute('height') ?? '');
        if (vw > 0 && vh > 0) svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
      }
      svg.setAttribute('width', '100%');
      svg.setAttribute('height', '100%');
      svg.setAttribute('preserveAspectRatio', String(w.props.preserveAspectRatio ?? 'xMidYMid meet'));
      svg.style.pointerEvents = 'none';
    }
  } else {
    root.appendChild(imageGlyph(w));
  }
  return root;
}

function controlCss(): Css {
  return { font: 'inherit', color: 'inherit', background: 'transparent', border: 'none', outline: 'none', margin: '0', padding: '0', width: '100%', height: '100%', boxSizing: 'border-box', textAlign: 'inherit', letterSpacing: 'inherit' };
}

function editorize(el: HTMLElement & { readOnly?: boolean; tabIndex: number }, ctx: RenderContext): void {
  if (ctx.mode === 'player') return;
  el.style.pointerEvents = 'none';
  el.tabIndex = -1;
  if ('readOnly' in el) el.readOnly = true;
}

function textFieldWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  root.style.flexDirection = 'row';
  root.style.alignItems = style.text.verticalAlign === 'top' ? 'flex-start' : style.text.verticalAlign === 'bottom' ? 'flex-end' : 'center';
  const input = h('input', { ...controlCss(), height: 'auto', minHeight: '1.2em' });
  input.type = w.props.inputType ?? 'text';
  input.value = textOf(w, ctx);
  input.placeholder = w.props.placeholderText ?? '';
  if (w.props.maxLength) input.maxLength = w.props.maxLength;
  input.readOnly = !!w.props.readOnly;
  input.disabled = w.disabled;
  input.setAttribute('data-pty-input', '');
  input.setAttribute('aria-label', w.name || 'text field');
  editorize(input, ctx);
  root.appendChild(input);
  return root;
}

function textAreaWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  const ta = h('textarea', { ...controlCss(), resize: 'none', flex: '1 1 auto', overflow: 'auto' });
  ta.value = textOf(w, ctx);
  ta.placeholder = w.props.placeholderText ?? '';
  if (w.props.maxLength) ta.maxLength = w.props.maxLength;
  ta.readOnly = !!w.props.readOnly;
  ta.disabled = w.disabled;
  ta.setAttribute('data-pty-input', '');
  ta.setAttribute('aria-label', w.name || 'text area');
  editorize(ta, ctx);
  root.appendChild(ta);
  return root;
}

function chevron(color: string): HTMLElement {
  const c = h('div', { position: 'absolute', right: '8px', top: '50%', width: '12px', height: '12px', transform: 'translateY(-50%)', pointerEvents: 'none', lineHeight: '0' });
  c.innerHTML = iconSvg('chevrondown', { color, strokeWidth: 2.4 });
  return c;
}

function droplistWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  root.style.flexDirection = 'row';
  root.style.alignItems = 'center';
  const options = w.props.options ?? [];
  const selected = w.props.selectedOption ?? options[0] ?? '';
  if (ctx.mode === 'player') {
    const sel = h('select', { ...controlCss(), appearance: 'none', paddingLeft: '8px', paddingRight: '26px', cursor: w.disabled ? 'default' : 'pointer' } as Css);
    (sel.style as unknown as Record<string, string>).webkitAppearance = 'none';
    for (const o of options) {
      const opt = document.createElement('option');
      opt.value = o;
      opt.textContent = o;
      if (o === selected) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.disabled = w.disabled;
    sel.setAttribute('data-pty-input', '');
    sel.setAttribute('aria-label', w.name || 'droplist');
    root.style.padding = '0';
    root.appendChild(sel);
  } else {
    const label = h('div', { flex: '1 1 auto', paddingLeft: '6px', paddingRight: '22px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
    label.textContent = selected;
    root.appendChild(label);
  }
  root.appendChild(chevron(style.text.color || '#1f2329'));
  return root;
}

function listBoxWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  root.style.justifyContent = 'flex-start';
  root.style.overflow = 'auto';
  root.style.padding = '2px 0';
  const selected = new Set((w.props.selectedOption ?? '').split(w.props.multiple ? ',' : '\u0000').map((s) => s.trim()).filter(Boolean));
  const rowH = Math.round(style.text.fontSize * 1.7);
  for (const o of w.props.options ?? []) {
    const isSel = selected.has(o);
    const row = h('div', { padding: '0 8px', height: `${rowH}px`, lineHeight: `${rowH}px`, flex: '0 0 auto', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'left', background: isSel ? '#e1eaff' : 'transparent', color: isSel ? ACCENT : 'inherit', cursor: ctx.mode === 'player' && !w.disabled ? 'pointer' : 'default' }, { 'data-pty-option': o });
    row.textContent = o;
    if (ctx.mode === 'player') {
      row.addEventListener('click', () => {
        if (w.disabled) return;
        emit(root, { kind: 'option', value: o, selected: !isSel });
      });
    }
    root.appendChild(row);
  }
  return root;
}

export function isChecked(w: Widget): boolean {
  return !!(w.selected || w.props.checked);
}

function checkWidget(w: Widget, ctx: RenderContext, style: Style, radio: boolean): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  root.style.flexDirection = 'row';
  root.style.alignItems = 'center';
  root.style.justifyContent = style.text.align === 'right' ? 'flex-end' : style.text.align === 'center' ? 'center' : 'flex-start';
  root.style.gap = '6px';
  if (ctx.mode === 'player' && !w.disabled) root.style.cursor = style.cursor || 'pointer';
  const checked = isChecked(w);
  const size = Math.max(10, Math.min(16, w.height));
  const box = h('div', { flex: `0 0 ${size}px`, width: `${size}px`, height: `${size}px`, boxSizing: 'border-box', borderRadius: radio ? '50%' : '3px', border: `1px solid ${checked ? ACCENT : '#8f959e'}`, background: checked && !radio ? ACCENT : '#ffffff', position: 'relative', opacity: w.disabled ? '0.5' : '1' }, { role: radio ? 'radio' : 'checkbox', 'aria-checked': String(checked) });
  if (checked) {
    if (radio) box.appendChild(h('div', { position: 'absolute', left: '50%', top: '50%', width: `${Math.round(size * 0.5)}px`, height: `${Math.round(size * 0.5)}px`, borderRadius: '50%', background: ACCENT, transform: 'translate(-50%,-50%)' }));
    else box.innerHTML = iconSvg('check', { color: '#ffffff', strokeWidth: 3.2 });
  }
  root.appendChild(box);
  const text = textOf(w, ctx);
  if (text) {
    const t = textLayer(text, style);
    t.style.width = 'auto';
    t.style.flex = '0 1 auto';
    root.appendChild(t);
  }
  return root;
}

function toggleWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w, { opacity: String(style.opacity ?? 1), cursor: ctx.mode === 'player' && !w.disabled ? 'pointer' : style.cursor ?? '' });
  const on = isChecked(w);
  const onColor = (w.props.accentColor as string | undefined) ?? ACCENT;
  const track = h('div', { position: 'absolute', inset: '0', borderRadius: `${w.height / 2}px`, background: on ? onColor : '#c9cdd4', transition: ctx.mode === 'player' ? 'background .15s' : '', opacity: w.disabled ? '0.5' : '1' }, { role: 'switch', 'aria-checked': String(on) });
  const pad = Math.max(2, Math.round(w.height * 0.1));
  const knob = Math.max(4, w.height - pad * 2);
  track.appendChild(h('div', { position: 'absolute', top: `${pad}px`, left: on ? `${w.width - knob - pad}px` : `${pad}px`, width: `${knob}px`, height: `${knob}px`, borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,.25)', transition: ctx.mode === 'player' ? 'left .15s' : '' }));
  root.appendChild(track);
  return root;
}

function sliderWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w, { opacity: String(style.opacity ?? 1) });
  const min = w.props.min ?? 0;
  const max = w.props.max ?? 100;
  const value = Math.max(min, Math.min(max, w.props.value ?? min));
  const frac = max > min ? (value - min) / (max - min) : 0;
  const knob = Math.max(10, Math.min(18, w.height));
  const trackH = 4;
  const usable = Math.max(0, w.width - knob);
  const track = h('div', { position: 'absolute', left: `${knob / 2}px`, right: `${knob / 2}px`, top: '50%', height: `${trackH}px`, marginTop: `${-trackH / 2}px`, borderRadius: '2px', background: '#e5e6eb' });
  const filled = h('div', { position: 'absolute', left: '0', top: '0', bottom: '0', width: `${frac * 100}%`, borderRadius: '2px', background: ACCENT });
  track.appendChild(filled);
  const thumb = h('div', { position: 'absolute', top: '50%', left: `${frac * usable}px`, width: `${knob}px`, height: `${knob}px`, marginTop: `${-knob / 2}px`, borderRadius: '50%', background: '#ffffff', border: `2px solid ${ACCENT}`, boxSizing: 'border-box', boxShadow: '0 1px 3px rgba(0,0,0,.2)', pointerEvents: 'none' });
  root.appendChild(track);
  root.appendChild(thumb);
  if (ctx.mode === 'player') {
    const input = h('input', { position: 'absolute', inset: '0', width: '100%', height: '100%', margin: '0', opacity: '0', cursor: w.disabled ? 'default' : 'pointer' });
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(w.props.step ?? 1);
    input.value = String(value);
    input.disabled = w.disabled;
    input.setAttribute('aria-label', w.name || 'slider');
    input.addEventListener('input', () => {
      const v = Number(input.value);
      const fr = max > min ? (v - min) / (max - min) : 0;
      filled.style.width = `${fr * 100}%`;
      thumb.style.left = `${fr * usable}px`;
      emit(root, { kind: 'slider', value: v });
    });
    root.appendChild(input);
  }
  return root;
}

function frameWidget(w: Widget, ctx: RenderContext, style: Style, kind: 'inlineFrame' | 'map'): HTMLDivElement {
  const src = safeFrameUrl(w.props.src);
  if (ctx.mode === 'player' && src) {
    const root = baseRoot(w);
    applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
    root.style.padding = '0';
    root.style.overflow = 'hidden';
    const frame = h('iframe', { border: 'none', width: '100%', height: '100%', display: 'block' }, { sandbox: 'allow-scripts allow-forms allow-popups', referrerpolicy: 'no-referrer', loading: 'lazy', title: w.name || 'frame' });
    frame.src = src;
    if (w.props.scrollbars === 'never') frame.setAttribute('scrolling', 'no');
    root.appendChild(frame);
    return root;
  }
  const root = boxWidget(w, ctx, { ...style, fill: kind === 'map' ? { type: 'solid', color: '#e8efe6' } : style.fill.type === 'none' ? { type: 'solid', color: '#f7f8fa' } : style.fill }, false);
  root.style.alignItems = 'center';
  root.style.overflow = 'hidden';
  if (kind === 'map') {
    root.appendChild(svgEl(`<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="position:absolute;inset:0" preserveAspectRatio="none" viewBox="0 0 100 100"><path d="M0,30 L100,22 M0,70 L100,78 M30,0 L38,100 M72,0 L64,100" stroke="#ffffff" stroke-width="3" vector-effect="non-scaling-stroke" fill="none"/><path d="M0,52 C30,40 60,66 100,48" stroke="#b9d3f0" stroke-width="6" vector-effect="non-scaling-stroke" fill="none"/></svg>`));
  }
  const size = Math.max(14, Math.min(40, Math.min(w.width, w.height) * 0.3));
  const icon = h('div', { width: `${size}px`, height: `${size}px`, position: 'relative', lineHeight: '0' });
  icon.innerHTML = iconSvg(kind === 'map' ? 'pin' : 'globe', { color: kind === 'map' ? '#f54a45' : '#8f959e', strokeWidth: 1.8 });
  root.appendChild(icon);
  const caption = h('div', { position: 'relative', marginTop: '6px', fontSize: '11px', color: '#8f959e', maxWidth: '90%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'center' });
  caption.textContent = w.props.src || (kind === 'map' ? 'Map' : 'Inline Frame');
  if (w.height > size + 30) root.appendChild(caption);
  return root;
}

function videoWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const src = w.props.src ? safeMediaUrl(assets(ctx)(w.props.src)) : null;
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  root.style.padding = '0';
  root.style.overflow = 'hidden';
  if (ctx.mode === 'player' && src) {
    const v = h('video', { width: '100%', height: '100%', display: 'block', background: '#000000', objectFit: 'contain' });
    v.src = src;
    v.controls = true;
    v.playsInline = true;
    if (w.props.autoplay) {
      v.autoplay = true;
      v.muted = true;
    }
    if (w.props.loop) v.loop = true;
    root.appendChild(v);
    return root;
  }
  root.style.backgroundColor = '#1f2329';
  root.style.backgroundImage = 'none';
  root.style.alignItems = 'center';
  const size = Math.max(16, Math.min(56, Math.min(w.width, w.height) * 0.35));
  const circle = h('div', { width: `${size}px`, height: `${size}px`, borderRadius: '50%', background: 'rgba(255,255,255,.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' });
  const tri = h('div', { width: `${size * 0.45}px`, height: `${size * 0.45}px`, marginLeft: `${size * 0.06}px`, lineHeight: '0' });
  tri.innerHTML = iconSvg('play', { color: '#ffffff' });
  circle.appendChild(tri);
  root.appendChild(circle);
  return root;
}

function tableWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  root.style.padding = '0';
  root.style.display = 'block';
  root.style.overflow = 'hidden';
  const cells = w.props.cells ?? [];
  const rows = Math.max(cells.length, w.props.rows ?? 0);
  const cols = Math.max(cells.reduce((m, r) => Math.max(m, r.length), 0), w.props.cols ?? 0);
  if (!rows || !cols) return root;
  const scaleList = (list: number[] | undefined, n: number, total: number): number[] => {
    const base = Array.from({ length: n }, (_, i) => (list && list[i] && list[i]! > 0 ? list[i]! : total / n));
    const sum = base.reduce((a, b) => a + b, 0) || 1;
    return base.map((v) => (v * total) / sum);
  };
  const bw = style.border.style !== 'none' ? style.border.width : 0;
  const innerW = Math.max(0, w.width - bw * 2);
  const innerH = Math.max(0, w.height - bw * 2);
  const colW = scaleList(w.props.columnWidths, cols, innerW);
  const rowH = scaleList(w.props.rowHeights, rows, innerH);
  const grid = h('div', { display: 'grid', gridTemplateColumns: colW.map((v) => `${v.toFixed(2)}px`).join(' '), gridTemplateRows: rowH.map((v) => `${v.toFixed(2)}px`).join(' '), width: '100%', height: '100%' });
  const line = borderSideCss(style.border.style === 'none' ? { ...style.border, style: 'solid', width: 1, color: '#e5e6eb' } : style.border);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cells[r]?.[c];
      const cs: Style = cell?.style ? mergeDeep(style, cell.style) : style;
      const el = h('div', { ...textCss(cs), ...fillToCss(cell?.style?.fill ? cs.fill : undefined, { assetUrl: assets(ctx) }), display: 'flex', flexDirection: 'column', justifyContent: cs.text.verticalAlign === 'top' ? 'flex-start' : cs.text.verticalAlign === 'bottom' ? 'flex-end' : 'center', padding: `${cs.padding.top}px ${Math.max(4, cs.padding.right)}px ${cs.padding.bottom}px ${Math.max(4, cs.padding.left)}px`, boxSizing: 'border-box', overflow: 'hidden', borderRight: c < cols - 1 ? line : 'none', borderBottom: r < rows - 1 ? line : 'none' });
      if (cell?.text) el.appendChild(textLayer(cell.text, cs));
      grid.appendChild(el);
    }
  }
  root.appendChild(grid);
  return root;
}

function treeWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  root.style.justifyContent = 'flex-start';
  root.style.overflow = 'hidden';
  const rowH = Math.round(style.text.fontSize * 1.85);
  const indent = 16;
  const selectedId = w.props.selectedNodeId as string | undefined;
  const walk = (nodes: TreeNode[], depth: number) => {
    for (const n of nodes) {
      const hasKids = n.children?.length > 0;
      const isSel = selectedId === n.id;
      const row = h('div', { display: 'flex', alignItems: 'center', height: `${rowH}px`, flex: '0 0 auto', paddingLeft: `${depth * indent}px`, whiteSpace: 'nowrap', textAlign: 'left', background: isSel ? '#e1eaff' : 'transparent', cursor: ctx.mode === 'player' ? 'pointer' : 'default' }, { 'data-pty-node': n.id });
      const caret = h('div', { flex: '0 0 14px', width: '14px', height: '14px', lineHeight: '0', marginRight: '4px', opacity: hasKids ? '1' : '0' });
      caret.innerHTML = iconSvg(n.expanded ? 'chevrondown' : 'chevronright', { color: style.text.color, strokeWidth: 2.2 });
      const label = h('div', { overflow: 'hidden', textOverflow: 'ellipsis', color: isSel ? ACCENT : 'inherit' });
      label.textContent = n.text;
      row.append(caret, label);
      if (ctx.mode === 'player') {
        caret.addEventListener('click', (e) => {
          if (!hasKids) return;
          e.stopPropagation();
          emit(root, { kind: 'tree', nodeId: n.id });
        });
        row.addEventListener('click', () => emit(root, { kind: 'treeSelect', nodeId: n.id }));
        row.addEventListener('dblclick', () => hasKids && emit(root, { kind: 'tree', nodeId: n.id }));
      }
      root.appendChild(row);
      if (hasKids && n.expanded) walk(n.children, depth + 1);
    }
  };
  walk(w.props.treeNodes ?? [], 0);
  return root;
}

function menuWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  const vertical = w.props.menuOrientation === 'vertical';
  root.style.flexDirection = vertical ? 'column' : 'row';
  root.style.alignItems = 'stretch';
  root.style.justifyContent = 'flex-start';
  root.style.padding = '0';
  root.style.overflow = 'visible';
  const items = w.props.menuItems ?? [];
  const sep = style.border.style !== 'none' && style.border.width > 0 ? `1px solid ${style.border.color}` : '1px solid #e5e6eb';
  const subMenu = (list: MenuItem[], side: 'below' | 'right'): HTMLElement => {
    const box = h('div', { position: 'absolute', display: 'none', zIndex: '1000', minWidth: '100%', background: '#ffffff', border: '1px solid #dee0e3', borderRadius: '6px', boxShadow: '0 6px 18px rgba(31,35,41,.14)', padding: '4px 0', ...(side === 'below' ? { left: '0', top: '100%' } : { left: '100%', top: '-5px' }) });
    for (const it of list) {
      const row = h('div', { position: 'relative', padding: '0 14px', height: '30px', lineHeight: '30px', whiteSpace: 'nowrap', textAlign: 'left', color: style.text.color, fontFamily: style.text.fontFamily, fontSize: `${style.text.fontSize}px`, cursor: 'pointer' }, { 'data-pty-menu': it.id });
      row.textContent = it.text;
      if (it.children?.length) {
        const arrow = h('span', { position: 'absolute', right: '6px', top: '9px', width: '12px', height: '12px', lineHeight: '0' });
        arrow.innerHTML = iconSvg('chevronright', { color: '#8f959e' });
        row.appendChild(arrow);
        row.style.paddingRight = '24px';
        const sub = subMenu(it.children, 'right');
        row.appendChild(sub);
        hover(row, sub);
      }
      row.addEventListener('mouseenter', () => (row.style.background = '#f2f3f5'));
      row.addEventListener('mouseleave', () => (row.style.background = 'transparent'));
      row.addEventListener('click', (e) => {
        const marked = e as MouseEvent & { __ptyMenu?: boolean };
        if (marked.__ptyMenu) return;
        marked.__ptyMenu = true;
        emit(root, { kind: 'menu', itemId: it.id, text: it.text });
      });
      box.appendChild(row);
    }
    return box;
  };
  const hover = (anchor: HTMLElement, sub: HTMLElement) => {
    if (ctx.mode !== 'player') return;
    anchor.addEventListener('mouseenter', () => (sub.style.display = 'block'));
    anchor.addEventListener('mouseleave', () => (sub.style.display = 'none'));
  };
  items.forEach((it, i) => {
    const cell = h('div', { position: 'relative', flex: '1 1 0', minWidth: '0', minHeight: '0', display: 'flex', alignItems: 'center', justifyContent: style.text.align === 'left' ? 'flex-start' : style.text.align === 'right' ? 'flex-end' : 'center', padding: '0 10px', whiteSpace: 'nowrap', cursor: ctx.mode === 'player' ? 'pointer' : 'default', ...(i > 0 ? (vertical ? { borderTop: sep } : { borderLeft: sep }) : {}) }, { 'data-pty-menu': it.id });
    const label = h('span', { overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none' });
    label.textContent = it.text;
    cell.appendChild(label);
    if (it.children?.length && ctx.mode === 'player') {
      const sub = subMenu(it.children, vertical ? 'right' : 'below');
      cell.appendChild(sub);
      hover(cell, sub);
    }
    if (ctx.mode === 'player') {
      cell.addEventListener('click', (e) => {
        const marked = e as MouseEvent & { __ptyMenu?: boolean };
        if (marked.__ptyMenu) return;
        marked.__ptyMenu = true;
        emit(root, { kind: 'menu', itemId: it.id, text: it.text });
      });
      cell.addEventListener('mouseenter', () => (cell.style.background = 'rgba(31,35,41,.06)'));
      cell.addEventListener('mouseleave', () => (cell.style.background = 'transparent'));
    }
    root.appendChild(cell);
  });
  return root;
}

function tabsWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  root.style.flexDirection = 'row';
  root.style.alignItems = 'stretch';
  root.style.justifyContent = 'flex-start';
  root.style.padding = '0';
  root.style.boxShadow = 'inset 0 -1px 0 #e5e6eb';
  const active = w.props.activeTab ?? 0;
  (w.props.tabs ?? []).forEach((label, i) => {
    const isActive = i === active;
    const tab = h('div', { display: 'flex', alignItems: 'center', padding: '0 16px', whiteSpace: 'nowrap', cursor: ctx.mode === 'player' ? 'pointer' : 'default', color: isActive ? ACCENT : style.text.color, fontWeight: isActive ? String(Math.max(500, style.text.fontWeight)) : String(style.text.fontWeight), boxShadow: isActive ? `inset 0 -2px 0 ${ACCENT}` : 'none' }, { role: 'tab', 'aria-selected': String(isActive), 'data-pty-tab': String(i) });
    tab.textContent = label;
    if (ctx.mode === 'player') tab.addEventListener('click', () => emit(root, { kind: 'tab', index: i }));
    root.appendChild(tab);
  });
  return root;
}

function linkWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = boxWidget(w, ctx, style, false);
  const text = textOf(w, ctx);
  const href = safeLinkUrl(w.props.href);
  if (ctx.mode === 'player' && href) {
    const a = h('a', { color: 'inherit', textDecoration: 'inherit', position: 'relative', whiteSpace: 'pre-wrap', textAlign: style.text.align }, { href, target: '_blank', rel: 'noopener noreferrer' });
    a.textContent = text;
    root.appendChild(a);
  } else if (text) root.appendChild(textLayer(text, style));
  return root;
}

function containerWidget(w: Widget, ctx: RenderContext, style: Style): HTMLDivElement {
  const root = baseRoot(w);
  // Groups and master instances have no box of their own; their children draw everything.
  if (w.type === 'group' || w.type === 'masterInstance') return root;
  applyCss(root, styleToCss(style, w, { assetUrl: assets(ctx) }));
  root.style.padding = '0';
  return root;
}

/**
 * Inner DOM of one widget at (0,0) of size width×height. The caller positions it (left/top,
 * rotation, visibility). Containers render only their own box; their children are rendered
 * by the diagram renderer or the player.
 */
export function renderWidgetContent(widget: Widget, ctx: RenderContext): HTMLElement {
  const w = widget;
  const style = widgetStyle(w, ctx);
  const kind = shapeKindOf(w);
  if (kind && kind !== 'rectangle' && kind !== 'ellipse') return svgShapeWidget(kind, w, ctx, style);
  switch (w.type) {
    case 'image':
      return imageWidget(w, ctx, style);
    case 'placeholder':
      return placeholderWidget(w, ctx, style);
    case 'horizontalLine':
      return lineWidget(w, style, false);
    case 'verticalLine':
      return lineWidget(w, style, true);
    case 'arrow':
      return arrowWidget(w, style);
    case 'hotspot': {
      const root = baseRoot(w, { cursor: style.cursor ?? '' });
      if (ctx.mode === 'editor') applyCss(root, { background: 'rgba(0,168,150,0.18)', outline: '1px dashed rgba(0,140,125,0.6)', outlineOffset: '-1px' });
      return root;
    }
    case 'icon':
      return iconWidget(w, style);
    case 'svg':
      return svgWidget(w, style);
    case 'textField':
      return textFieldWidget(w, ctx, style);
    case 'textArea':
      return textAreaWidget(w, ctx, style);
    case 'droplist':
      return droplistWidget(w, ctx, style);
    case 'listBox':
      return listBoxWidget(w, ctx, style);
    case 'checkbox':
      return checkWidget(w, ctx, style, false);
    case 'radioButton':
      return checkWidget(w, ctx, style, true);
    case 'toggle':
      return toggleWidget(w, ctx, style);
    case 'slider':
      return sliderWidget(w, ctx, style);
    case 'inlineFrame':
      return frameWidget(w, ctx, style, 'inlineFrame');
    case 'map':
      return frameWidget(w, ctx, style, 'map');
    case 'video':
      return videoWidget(w, ctx, style);
    case 'table':
      return tableWidget(w, ctx, style);
    case 'treeMenu':
      return treeWidget(w, ctx, style);
    case 'classicMenu':
      return menuWidget(w, ctx, style);
    case 'tabs':
      return tabsWidget(w, ctx, style);
    case 'connector':
      return connectorWidget(w, ctx, style);
    case 'redline':
      return redlineWidget(w, ctx, style);
    case 'link':
      return linkWidget(w, ctx, style);
    case 'group':
    case 'dynamicPanel':
    case 'repeater':
    case 'masterInstance':
      return containerWidget(w, ctx, style);
    case 'flowNote': {
      const root = boxWidget(w, ctx, style);
      const fold = Math.min(14, w.width / 4, w.height / 4);
      root.appendChild(h('div', { position: 'absolute', right: '-1px', top: '-1px', width: '0', height: '0', borderStyle: 'solid', borderWidth: `0 ${fold}px ${fold}px 0`, borderColor: `transparent #ffffff ${style.border.color} transparent` }));
      return root;
    }
    default:
      // box, ellipse, shape (rectangle/ellipse), buttons, headings, labels, paragraph,
      // flow boxes, sticky, callout, submit button.
      return boxWidget(w, ctx, style);
  }
}
