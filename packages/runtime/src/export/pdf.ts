import type { Diagram, Project } from '@prototyle/core';
import { renderPageToDataUrl } from './raster';

export interface PdfExportOptions {
  orientation?: 'portrait' | 'landscape';
  pageSize?: 'fit' | 'a4' | 'letter';
  includeNotes?: boolean;
  /** Raster scale of page images (default 2). */
  scale?: number;
  viewId?: string | null;
}

const SIZES: Record<'a4' | 'letter', [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };

function notesText(project: Project, d: Diagram): string[] {
  const lines: string[] = [];
  const fields = project.noteFields ?? [];
  const block = (notes: Record<string, string>) => {
    for (const f of fields) if (notes[f.id]?.trim()) lines.push(`${f.name}: ${notes[f.id]}`);
    for (const [k, v] of Object.entries(notes)) if (!fields.some((f) => f.id === k) && v?.trim()) lines.push(`${k}: ${v}`);
  };
  if (Object.values(d.notes ?? {}).some((v) => v?.trim())) {
    lines.push('Page notes');
    block(d.notes);
    lines.push('');
  }
  const widgets = Object.values(d.widgets).filter((w) => Object.values(w.notes ?? {}).some((v) => v?.trim()));
  if (widgets.length) {
    lines.push('Widget notes');
    widgets.forEach((w, i) => {
      lines.push(`${i + 1}. ${w.name || w.type}`);
      block(w.notes);
    });
  }
  return lines;
}

/** Export pages to a PDF: one PDF page per prototype page with its title, plus optional notes. */
export async function exportPdf(project: Project, pageIds: string[], opts: PdfExportOptions = {}): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const margin = 28;
  const header = 30;
  let doc: InstanceType<typeof jsPDF> | null = null;
  const ids = pageIds.filter((id) => project.pages[id]?.kind === 'page');
  const addPage = (w: number, h: number, orientation: 'portrait' | 'landscape') => {
    if (!doc) doc = new jsPDF({ unit: 'pt', format: [w, h], orientation, compress: true });
    else doc.addPage([w, h], orientation);
    return doc;
  };
  for (const id of ids) {
    const page = project.pages[id]!;
    const img = await renderPageToDataUrl(project, id, { format: 'png', scale: opts.scale ?? 2, viewId: opts.viewId ?? null });
    let pw: number;
    let ph: number;
    let orientation: 'portrait' | 'landscape';
    if ((opts.pageSize ?? 'fit') === 'fit') {
      pw = img.width + margin * 2;
      ph = img.height + margin * 2 + header;
      orientation = pw > ph ? 'landscape' : 'portrait';
    } else {
      const [a, b] = SIZES[opts.pageSize as 'a4' | 'letter'];
      orientation = opts.orientation ?? (img.width > img.height ? 'landscape' : 'portrait');
      [pw, ph] = orientation === 'landscape' ? [b, a] : [a, b];
    }
    const d = addPage(pw, ph, orientation);
    d.setFontSize(14);
    d.setTextColor(31, 35, 41);
    d.text(page.name, margin, margin + 12);
    const availW = pw - margin * 2;
    const availH = ph - margin * 2 - header;
    const s = Math.min(1, availW / img.width, availH / img.height);
    d.addImage(img.dataUrl, 'PNG', margin, margin + header, img.width * s, img.height * s, undefined, 'FAST');
    if (opts.includeNotes) {
      const lines = notesText(project, page);
      if (lines.length) {
        const [nw, nh] = SIZES.a4;
        const nd = addPage(nw, nh, 'portrait');
        nd.setFontSize(14);
        nd.text(`${page.name} - Notes`, margin, margin + 12);
        nd.setFontSize(10);
        let y = margin + header + 6;
        for (const line of lines) {
          const wrapped = nd.splitTextToSize(line || ' ', nw - margin * 2) as string[];
          for (const l of wrapped) {
            if (y > nh - margin) {
              nd.addPage([nw, nh], 'portrait');
              y = margin + 12;
            }
            nd.text(l, margin, y);
            y += 14;
          }
        }
      }
    }
  }
  if (!doc) addPage(SIZES.a4[0], SIZES.a4[1], 'portrait');
  return (doc as unknown as InstanceType<typeof jsPDF>).output('blob');
}
