import { firstPage, pageTree, type Project } from '@prototyle/core';
import { escapeHtml } from '../sanitize';

export interface HtmlExportOptions {
  startPageId?: string;
  includeNotes?: boolean;
  title?: string;
  /** Text of the standalone player bundle (`dist/prototyle-player.js`). */
  runtimeScript: string;
  showSitemap?: boolean;
  watermark?: boolean;
}

/** JSON safe to embed inside a `<script>` element. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Script text safe to inline inside a `<script>` element. */
export function inlineScript(code: string): string {
  return code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
}

function mountConfig(project: Project, opts: Omit<HtmlExportOptions, 'runtimeScript'>, startPageId?: string): string {
  const start = startPageId ?? (opts.startPageId && project.pages[opts.startPageId] ? opts.startPageId : firstPage(project)?.id);
  return scriptJson({ startPageId: start, showNotes: !!opts.includeNotes, showSitemap: opts.showSitemap !== false, watermark: !!opts.watermark });
}

const BASE_STYLE = 'html,body{margin:0;height:100%;background:#f4f5f7}#prototyle-root{height:100%}noscript{display:block;padding:24px;font:14px sans-serif}';

function documentHtml(title: string, head: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Prototyle">
<title>${escapeHtml(title)}</title>
<style>${BASE_STYLE}</style>
${head}
</head>
<body>
<div id="prototyle-root"></div>
<noscript>This prototype needs JavaScript.</noscript>
${body}
</body>
</html>
`;
}

const MOUNT = (config: string) => `<script>(function(){var c=${config};if(!window.Prototyle||!window.PROTOTYLE_PROJECT){document.getElementById('prototyle-root').textContent='The prototype could not be loaded.';return;}window.Prototyle.mount(document.getElementById('prototyle-root'),window.PROTOTYLE_PROJECT,c);})();</script>`;

/** A single self-contained HTML document: project data and runtime inlined. */
export function exportSingleHtml(project: Project, opts: HtmlExportOptions): string {
  const title = opts.title ?? project.name ?? 'Prototype';
  return documentHtml(title, '', `<script>window.PROTOTYLE_PROJECT=${scriptJson(project)};</script>
<script>${inlineScript(opts.runtimeScript)}</script>
${MOUNT(mountConfig(project, opts))}`);
}

function slugify(name: string, used: Set<string>): string {
  let base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9一-鿿]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  if (!base || base === 'index') base = base ? 'index-page' : 'page';
  let slug = base;
  let i = 2;
  while (used.has(slug)) slug = `${base}-${i++}`;
  used.add(slug);
  return slug;
}

/** File names used for each page in an HTML export (page id → file name). */
export function pageFileNames(project: Project): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const { item } of pageTree(project.pages)) if (item.kind === 'page') out[item.id] = `${slugify(item.name, used)}.html`;
  return out;
}

/**
 * A ZIP of a published prototype: `index.html` (viewer with page list), one HTML file per page
 * opening the viewer on that page, `data/project.js` and the standalone runtime.
 */
export async function exportHtml(project: Project, opts: HtmlExportOptions): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const title = opts.title ?? project.name ?? 'Prototype';
  const head = '';
  const scripts = '<script src="data/project.js"></script>\n<script src="resources/prototyle-player.js"></script>';
  zip.file('index.html', documentHtml(title, head, `${scripts}\n${MOUNT(mountConfig(project, opts))}`));
  const files = pageFileNames(project);
  for (const [pageId, file] of Object.entries(files)) {
    const page = project.pages[pageId]!;
    zip.file(file, documentHtml(`${page.name} - ${title}`, head, `${scripts}\n${MOUNT(mountConfig(project, opts, pageId))}`));
  }
  zip.file('data/project.js', `window.PROTOTYLE_PROJECT=${scriptJson(project)};\n`);
  zip.file('resources/prototyle-player.js', opts.runtimeScript);
  const list = Object.entries(files)
    .map(([id, f]) => `<li><a href="${escapeHtml(f)}">${escapeHtml(project.pages[id]!.name)}</a></li>`)
    .join('');
  zip.file('pages.html', documentHtml(`Pages - ${title}`, '<style>#prototyle-root{display:none}body{font:14px sans-serif;padding:24px;background:#fff}</style>', `<h1>${escapeHtml(title)}</h1><ul>${list}</ul>`));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/zip' });
}
