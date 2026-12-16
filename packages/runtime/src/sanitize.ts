/**
 * URL and SVG sanitizing. Everything that reaches `href`, `src` or `innerHTML` in the
 * runtime goes through one of these helpers.
 */

const LINK_SCHEMES = /^(https?:|mailto:|tel:)/i;
const SAFE_DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|bmp|avif|x-icon|vnd\.microsoft\.icon|svg\+xml)[;,]/i;

function hasScheme(url: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(url);
}

/** Strip control characters and whitespace that browsers ignore inside schemes ("java\tscript:"). */
function normalize(url: string): string {
  // eslint-disable-next-line no-control-regex
  return url.replace(/^[\u0000-\u0020\u007f]+/, '').trim();
}

/** A link destination: http(s), mailto and tel only. Returns null when unsafe. */
export function safeLinkUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  const u = normalize(String(url));
  if (!u) return null;
  const compact = u.replace(/[\s\u0000-\u001f]/g, '');
  if (LINK_SCHEMES.test(compact)) return u;
  // Bare domains such as "www.example.com" are treated as https links.
  if (!hasScheme(compact) && /^www\./i.test(compact)) return `https://${u}`;
  return null;
}

/**
 * An image source: http(s), data:image, blob: and relative paths (used by exported
 * prototypes). Returns null when unsafe.
 */
export function safeImageUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  const u = normalize(String(url));
  if (!u) return null;
  const compact = u.replace(/[\s\u0000-\u001f]/g, '');
  if (/^https?:/i.test(compact)) return u;
  if (SAFE_DATA_IMAGE.test(compact)) return u;
  if (/^blob:/i.test(compact)) return u;
  if (!hasScheme(compact) && !compact.startsWith('//')) return u;
  return null;
}

/** Media source for video: http(s), data:video, blob: and relative paths. */
export function safeMediaUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  const u = normalize(String(url));
  const compact = u.replace(/[\s\u0000-\u001f]/g, '');
  if (/^https?:/i.test(compact)) return u;
  if (/^data:video\//i.test(compact)) return u;
  if (/^blob:/i.test(compact)) return u;
  if (compact && !hasScheme(compact) && !compact.startsWith('//')) return u;
  return null;
}

/** An inline frame source: http(s) only. */
export function safeFrameUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  const u = normalize(String(url));
  return /^https?:\/\//i.test(u.replace(/\s/g, '')) ? u : null;
}

const FORBIDDEN_SVG_ELEMENTS = new Set(['script', 'foreignobject', 'iframe', 'embed', 'object', 'audio', 'video', 'handler', 'listener', 'set', 'animate', 'animatetransform', 'animatemotion', 'meta', 'link', 'base']);

function cleanStyleText(text: string): string {
  return text
    .replace(/expression\s*\(/gi, '')
    .replace(/url\s*\(\s*(['"]?)\s*(?!#)[^)]*\)/gi, 'none')
    .replace(/javascript:/gi, '')
    .replace(/@import[^;]*;?/gi, '');
}

function cleanElement(el: Element): void {
  for (const child of Array.from(el.children)) {
    if (FORBIDDEN_SVG_ELEMENTS.has(child.localName.toLowerCase())) {
      child.remove();
      continue;
    }
    cleanElement(child);
  }
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    const value = attr.value;
    if (name.startsWith('on')) {
      el.removeAttribute(attr.name);
      continue;
    }
    if (name === 'href' || name === 'xlink:href' || name === 'src' || name.endsWith(':href')) {
      const v = value.trim();
      if (v.startsWith('#') || SAFE_DATA_IMAGE.test(v.replace(/\s/g, ''))) continue;
      el.removeAttribute(attr.name);
      continue;
    }
    if (name === 'style') {
      el.setAttribute('style', cleanStyleText(value));
      continue;
    }
    if (/^\s*(javascript|vbscript|data):/i.test(value.replace(/[\u0000-\u001f]/g, '')) && name !== 'd') {
      el.removeAttribute(attr.name);
    }
  }
  if (el.localName.toLowerCase() === 'style' && el.textContent) el.textContent = cleanStyleText(el.textContent);
}

/**
 * Sanitize SVG markup: removes scripts, foreign content, event handler attributes and
 * external or `javascript:` references. Returns an empty string for anything that is
 * not a well-formed SVG document.
 */
export function sanitizeSvg(markup: string | undefined | null): string {
  if (!markup || typeof markup !== 'string') return '';
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') return '';
  const trimmed = markup.trim().replace(/^<\?xml[^>]*\?>/i, '').replace(/<!DOCTYPE[^>]*>/i, '');
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(trimmed, 'image/svg+xml');
  } catch {
    return '';
  }
  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) return '';
  cleanElement(root);
  return new XMLSerializer().serializeToString(root);
}

/** Escape text for inclusion in HTML. */
export function escapeHtml(text: string): string {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Quote a URL for use inside CSS `url()`. */
export function cssUrl(url: string): string {
  return `url("${url.replace(/["\\\n\r]/g, (c) => `\\${c === '\n' ? 'a ' : c === '\r' ? 'd ' : c}`)}")`;
}
