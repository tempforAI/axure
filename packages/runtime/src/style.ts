import type { Border, Fill, Shadow, Style, Widget } from '@prototyle/core';
import { cssUrl, safeImageUrl } from './sanitize';

export interface StyleCssOptions {
  /** Resolves `asset:<id>` and other indirect image sources. */
  assetUrl?: (src: string) => string;
}

type Css = Partial<CSSStyleDeclaration>;

/** CSS color list for gradient stops. */
function stopsCss(fill: Fill): string {
  const stops = fill.stops?.length ? fill.stops : [{ offset: 0, color: fill.color ?? '#ffffff' }, { offset: 1, color: '#000000' }];
  return [...stops]
    .sort((a, b) => a.offset - b.offset)
    .map((s) => `${s.color} ${Math.round(Math.max(0, Math.min(1, s.offset)) * 1000) / 10}%`)
    .join(', ');
}

/** Resolve an image source to a safe URL (asset references go through `assetUrl`). */
export function resolveImageSrc(src: string | undefined, assetUrl?: (src: string) => string): string | null {
  if (!src) return null;
  const resolved = assetUrl ? assetUrl(src) : src;
  return safeImageUrl(resolved);
}

/** Background CSS for a fill. Always returns every background key so it can replace an earlier style. */
export function fillToCss(fill: Fill | undefined, opts: StyleCssOptions = {}): Css {
  const out: Css = { backgroundColor: 'transparent', backgroundImage: 'none', backgroundSize: '', backgroundRepeat: '', backgroundPosition: '' };
  if (!fill) return out;
  const layers: string[] = [];
  const sizes: string[] = [];
  const repeats: string[] = [];
  const positions: string[] = [];
  const img = fill.image ? resolveImageSrc(fill.image, opts.assetUrl) : null;
  if (img) {
    layers.push(cssUrl(img));
    switch (fill.imageFit ?? 'fill') {
      case 'fit':
        sizes.push('contain');
        repeats.push('no-repeat');
        break;
      case 'stretch':
        sizes.push('100% 100%');
        repeats.push('no-repeat');
        break;
      case 'tile':
        sizes.push('auto');
        repeats.push('repeat');
        break;
      case 'none':
        sizes.push('auto');
        repeats.push('no-repeat');
        break;
      default:
        sizes.push('cover');
        repeats.push('no-repeat');
    }
    positions.push('center');
  }
  if (fill.type === 'solid') out.backgroundColor = fill.color ?? 'transparent';
  else if (fill.type === 'linear') {
    layers.push(`linear-gradient(${fill.angle ?? 180}deg, ${stopsCss(fill)})`);
    sizes.push('100% 100%');
    repeats.push('no-repeat');
    positions.push('center');
  } else if (fill.type === 'radial') {
    layers.push(`radial-gradient(circle at center, ${stopsCss(fill)})`);
    sizes.push('100% 100%');
    repeats.push('no-repeat');
    positions.push('center');
  }
  if (layers.length) {
    out.backgroundImage = layers.join(', ');
    out.backgroundSize = sizes.join(', ');
    out.backgroundRepeat = repeats.join(', ');
    out.backgroundPosition = positions.join(', ');
  }
  return out;
}

export function borderSideCss(border: Border | undefined): string {
  if (!border || border.style === 'none' || !(border.width > 0)) return 'none';
  return `${border.width}px ${border.style} ${border.color}`;
}

export function shadowCss(shadow: Shadow | undefined, inset = false): string {
  if (!shadow) return '';
  return `${inset || shadow.inset ? 'inset ' : ''}${shadow.x}px ${shadow.y}px ${Math.max(0, shadow.blur)}px ${shadow.spread ?? 0}px ${shadow.color}`;
}

/** Widget types whose fill/border are drawn inside an SVG rather than with CSS. */
export function usesCssBox(widget: Widget): boolean {
  switch (widget.type) {
    case 'shape':
      return !widget.props.shape || widget.props.shape === 'rectangle' || widget.props.shape === 'ellipse';
    case 'flowDiamond':
    case 'flowDocument':
    case 'flowParallelogram':
    case 'flowDatabase':
    case 'flowActor':
    case 'horizontalLine':
    case 'verticalLine':
    case 'arrow':
    case 'connector':
    case 'redline':
    case 'icon':
      return false;
    default:
      return true;
  }
}

function isEllipse(widget: Widget): boolean {
  return widget.type === 'ellipse' || widget.type === 'flowEllipse' || (widget.type === 'shape' && widget.props.shape === 'ellipse');
}

export function cornerRadiusCss(style: Style, widget: Widget): string {
  if (isEllipse(widget)) return '50%';
  if (style.corners) return style.corners.map((r) => `${Math.max(0, r)}px`).join(' ');
  return `${Math.max(0, style.cornerRadius || 0)}px`;
}

/** Text-related CSS for a style (used by the text layer and by form controls). */
export function textCss(style: Style): Css {
  const t = style.text;
  const deco = [t.underline ? 'underline' : '', t.strikethrough ? 'line-through' : ''].filter(Boolean).join(' ');
  return {
    fontFamily: t.fontFamily,
    fontSize: `${t.fontSize}px`,
    fontWeight: String(t.fontWeight),
    fontStyle: t.italic ? 'italic' : 'normal',
    textDecoration: deco || 'none',
    color: t.color,
    lineHeight: t.lineHeight ? `${t.lineHeight}px` : 'normal',
    letterSpacing: t.letterSpacing ? `${t.letterSpacing}px` : 'normal',
    textAlign: t.align,
    textShadow: t.textShadow ? `${t.textShadow.x}px ${t.textShadow.y}px ${t.textShadow.blur}px ${t.textShadow.color}` : 'none',
  };
}

const JUSTIFY: Record<string, string> = { top: 'flex-start', middle: 'center', bottom: 'flex-end' };

/**
 * CSS for a widget's box: fill, border (per side), corner radius (per corner), outer and
 * inner shadows, opacity, padding, text style, vertical alignment (flex column) and cursor.
 * Every key is always present so the result can be re-applied over an earlier style.
 */
export function styleToCss(style: Style, widget: Widget, opts: StyleCssOptions = {}): Css {
  const css: Css = { boxSizing: 'border-box' };
  const box = usesCssBox(widget);
  if (box) {
    Object.assign(css, fillToCss(style.fill, opts));
    const b = style.border;
    const sides = b?.sides ?? { top: true, right: true, bottom: true, left: true };
    const side = borderSideCss(b);
    css.borderTop = sides.top ? side : 'none';
    css.borderRight = sides.right ? side : 'none';
    css.borderBottom = sides.bottom ? side : 'none';
    css.borderLeft = sides.left ? side : 'none';
    css.borderRadius = cornerRadiusCss(style, widget);
    css.boxShadow = [shadowCss(style.shadow), shadowCss(style.innerShadow, true)].filter(Boolean).join(', ') || 'none';
  } else {
    Object.assign(css, fillToCss(undefined));
    css.borderTop = css.borderRight = css.borderBottom = css.borderLeft = 'none';
    css.borderRadius = '0px';
    css.boxShadow = 'none';
  }
  css.opacity = String(style.opacity ?? 1);
  const p = style.padding ?? { top: 0, right: 0, bottom: 0, left: 0 };
  css.padding = `${p.top}px ${p.right}px ${p.bottom}px ${p.left}px`;
  Object.assign(css, textCss(style));
  css.display = 'flex';
  css.flexDirection = 'column';
  css.justifyContent = JUSTIFY[style.text.verticalAlign] ?? 'center';
  css.cursor = style.cursor ?? '';
  return css;
}

/** Apply a CSS object to an element. */
export function applyCss(el: HTMLElement, css: Css): void {
  const s = el.style as unknown as Record<string, string>;
  for (const [k, v] of Object.entries(css)) {
    if (v === undefined || v === null) continue;
    s[k] = String(v);
  }
}
