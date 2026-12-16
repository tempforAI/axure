import type { Project } from '@prototyle/core';
import { renderDiagramStatic, isPage } from '../render/diagram';

export interface RasterOptions {
  format: 'png' | 'jpeg' | 'svg';
  scale?: number;
  background?: string;
  viewId?: string | null;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const meta = dataUrl.slice(5, comma);
  const mime = meta.split(';')[0] || 'application/octet-stream';
  const data = dataUrl.slice(comma + 1);
  if (/;base64/i.test(meta)) {
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(data)], { type: mime });
}

async function waitForImages(node: HTMLElement): Promise<void> {
  const imgs = Array.from(node.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
          setTimeout(resolve, 4000);
        }),
    ),
  );
}

/** Render a page offscreen and rasterize it; returns a data URL plus the page size. */
export async function renderPageToDataUrl(project: Project, pageId: string, opts: RasterOptions): Promise<{ dataUrl: string; width: number; height: number }> {
  const page = project.pages[pageId];
  if (!page) throw new Error(`Page ${pageId} not found`);
  const node = renderDiagramStatic(project, page, { viewId: opts.viewId ?? null, mode: 'export' });
  const width = Math.max(1, Math.ceil(parseFloat(node.style.width) || 1));
  const height = Math.max(1, Math.ceil(parseFloat(node.style.height) || 1));
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none;opacity:1;z-index:-1;';
  host.appendChild(node);
  document.body.appendChild(host);
  try {
    await waitForImages(node);
    const lib = await import('html-to-image');
    const bg = opts.background ?? (isPage(page) && page.style.background.type === 'solid' ? page.style.background.color : undefined) ?? (opts.format === 'jpeg' ? '#ffffff' : undefined);
    const options = { pixelRatio: opts.scale ?? 1, backgroundColor: bg, width, height, cacheBust: false, skipFonts: false };
    const dataUrl = opts.format === 'svg' ? await lib.toSvg(node, options) : opts.format === 'jpeg' ? await lib.toJpeg(node, { ...options, quality: 0.92 }) : await lib.toPng(node, options);
    return { dataUrl, width, height };
  } finally {
    host.remove();
  }
}

/** Export one page as a PNG, JPEG or SVG image. */
export async function exportPageImage(project: Project, pageId: string, opts: RasterOptions): Promise<Blob> {
  const { dataUrl } = await renderPageToDataUrl(project, pageId, opts);
  return dataUrlToBlob(dataUrl);
}
