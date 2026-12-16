import { firstPage, type Project } from '@prototyle/core';

/** Small PNG of the first page as a data URL (null when rendering is not possible). */
export async function renderProjectThumbnail(project: Project): Promise<string | null> {
  if (typeof document === 'undefined' || typeof HTMLCanvasElement === 'undefined') return null;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return null;
  const page = firstPage(project);
  if (!page) return null;
  try {
    const { renderPageToDataUrl } = await import('@prototyle/runtime');
    const r = await renderPageToDataUrl(project, page.id, { format: 'png', scale: 0.25, background: '#ffffff' });
    return await downscale(r.dataUrl, 320, 200);
  } catch {
    return null;
  }
}

function downscale(dataUrl: string, maxW: number, maxH: number): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext('2d');
      if (!ctx) return resolve(dataUrl);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
