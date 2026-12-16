/** Export: HTML (ZIP / single file), PNG / JPEG / SVG images, PDF and specification. */
import { useState } from 'react';
import { planHas } from '@prototyle/api';
import { pageTree, type Id, type Project } from '@prototyle/core';
import { exportHtml, exportPageImage, exportPdf, exportSingleHtml, exportSpecHtml } from '@prototyle/runtime';
import { Button, Checkbox, Dialog, Field, NumberInput, Select } from '../components';
import { getEnv } from '../context';
import { t, useT } from '../i18n';
import { toast, useDocStore, useViewport } from '../store';
import { safeFileName } from './fileActions';
import type { Closeable } from './Simple';

export type ExportFormat = 'html' | 'single' | 'png' | 'jpeg' | 'svg' | 'pdf' | 'spec';

const FORMATS: Array<{ value: ExportFormat; label: string }> = [
  { value: 'html', label: 'HTML prototype (ZIP)' },
  { value: 'single', label: 'Single HTML file' },
  { value: 'png', label: 'PNG image' },
  { value: 'jpeg', label: 'JPEG image' },
  { value: 'svg', label: 'SVG image' },
  { value: 'pdf', label: 'PDF document' },
  { value: 'spec', label: 'Specification document' },
];

let playerCache: string | null = null;

/** Text of the standalone player bundle used by HTML exports. */
export async function loadPlayerBundle(): Promise<string> {
  if (playerCache) return playerCache;
  const url = getEnv().platform.playerBundleUrl;
  if (!url) throw new Error(t('The prototype player is not available in this build.'));
  const res = await fetch(url);
  if (!res.ok) throw new Error(t('Could not load the prototype player ({status}).', { status: res.status }));
  playerCache = await res.text();
  return playerCache;
}

export async function runExport(project: Project, format: ExportFormat, opts: { pageIds: Id[]; startPageId?: Id; scale: number; includeNotes: boolean; sitemap: boolean; viewId: Id | null; pdfSize: 'fit' | 'a4' | 'letter'; orientation: 'portrait' | 'landscape' }): Promise<void> {
  const env = getEnv();
  const base = safeFileName(project.name);
  const watermark = !!env.cloud && !planHas(env.cloud.workspace.plan, 'noWatermark');
  switch (format) {
    case 'html': {
      const runtimeScript = await loadPlayerBundle();
      const blob = await exportHtml(project, { runtimeScript, startPageId: opts.startPageId, includeNotes: opts.includeNotes, showSitemap: opts.sitemap, watermark });
      await env.platform.exportFile(blob, `${base}.zip`);
      break;
    }
    case 'single': {
      const runtimeScript = await loadPlayerBundle();
      const html = exportSingleHtml(project, { runtimeScript, startPageId: opts.startPageId, includeNotes: opts.includeNotes, showSitemap: opts.sitemap, watermark });
      await env.platform.exportFile(new Blob([html], { type: 'text/html;charset=utf-8' }), `${base}.html`);
      break;
    }
    case 'png':
    case 'jpeg':
    case 'svg': {
      for (const id of opts.pageIds) {
        const blob = await exportPageImage(project, id, { format, scale: format === 'svg' ? 1 : opts.scale, viewId: opts.viewId });
        const ext = format === 'jpeg' ? 'jpg' : format;
        const name = opts.pageIds.length > 1 ? `${base}-${safeFileName(project.pages[id]?.name ?? id)}.${ext}` : `${safeFileName(project.pages[id]?.name ?? base)}.${ext}`;
        await env.platform.exportFile(blob, name);
      }
      break;
    }
    case 'pdf': {
      const blob = await exportPdf(project, opts.pageIds, { scale: opts.scale, includeNotes: opts.includeNotes, viewId: opts.viewId, pageSize: opts.pdfSize, orientation: opts.orientation });
      await env.platform.exportFile(blob, `${base}.pdf`);
      break;
    }
    case 'spec': {
      const blob = exportSpecHtml(project, { title: t('{name} — Specification', { name: project.name }) });
      await env.platform.exportFile(blob, `${base}-spec.html`);
      break;
    }
  }
}

export function ExportDialog({ format: initial, onClose }: Closeable & { format?: ExportFormat }) {
  useT();
  const project = useDocStore((s) => s.project);
  const dref = useViewport((s) => s.diagram);
  const viewId = useViewport((s) => s.viewId);
  const [format, setFormat] = useState<ExportFormat>(initial ?? 'html');
  const [scope, setScope] = useState<'current' | 'all' | 'pick'>('current');
  const [picked, setPicked] = useState<Set<Id>>(() => new Set());
  const [scale, setScale] = useState(2);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [sitemap, setSitemap] = useState(true);
  const [pdfSize, setPdfSize] = useState<'fit' | 'a4' | 'letter'>('fit');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('landscape');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!project) return null;
  const pages = pageTree(project.pages).filter((e) => e.item.kind === 'page');
  const currentPage = dref?.kind === 'page' ? dref.id : pages[0]?.item.id;
  const startPage = currentPage;
  const pageIds = scope === 'all' ? pages.map((p) => p.item.id) : scope === 'pick' ? pages.map((p) => p.item.id).filter((id) => picked.has(id)) : currentPage ? [currentPage] : [];
  const perPage = format === 'png' || format === 'jpeg' || format === 'svg' || format === 'pdf';
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await runExport(project, format, { pageIds, startPageId: startPage, scale, includeNotes, sitemap, viewId, pdfSize, orientation });
      toast(t('Export complete'), 'success');
      onClose();
    } catch (err) {
      console.error(err);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={t('Export')}
      onClose={onClose}
      width={520}
      footer={
        <>
          <span className="pe-spacer" />
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="primary" disabled={busy || (perPage && !pageIds.length)} onClick={() => void go()}>
            {busy ? t('Exporting…') : t('Export')}
          </Button>
        </>
      }
    >
      <Field label={t('Format')}>
        <Select value={format} options={FORMATS.map((f) => ({ value: f.value, label: t(f.label) }))} onChange={(v) => setFormat(v as ExportFormat)} aria-label={t('Format')} />
      </Field>
      {perPage && (
        <Field label={t('Pages')}>
          <div className="pe-col">
            <Select value={scope} options={[{ value: 'current', label: t('Current page') }, { value: 'all', label: t('All pages') }, { value: 'pick', label: t('Choose pages…') }]} onChange={(v) => setScope(v as typeof scope)} aria-label={t('Pages')} />
            {scope === 'pick' && (
              <div className="pe-page-pick">
                {pages.map(({ item, depth }) => (
                  <div key={item.id} style={{ paddingLeft: depth * 14 }}>
                    <Checkbox
                      checked={picked.has(item.id)}
                      label={item.name}
                      onChange={(v) =>
                        setPicked((s) => {
                          const n = new Set(s);
                          if (v) n.add(item.id);
                          else n.delete(item.id);
                          return n;
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </Field>
      )}
      {(format === 'png' || format === 'jpeg' || format === 'pdf') && (
        <Field label={t('Scale')}>
          <NumberInput value={scale} min={0.5} max={4} step={0.5} precision={1} suffix="×" onChange={setScale} />
        </Field>
      )}
      {format === 'pdf' && (
        <Field label={t('Paper')}>
          <div className="pe-row pe-gap">
            <Select value={pdfSize} options={[{ value: 'fit', label: t('Fit to page') }, { value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }]} onChange={(v) => setPdfSize(v as typeof pdfSize)} aria-label={t('Paper size')} />
            <Select value={orientation} options={[{ value: 'landscape', label: t('Landscape') }, { value: 'portrait', label: t('Portrait') }]} onChange={(v) => setOrientation(v as typeof orientation)} aria-label={t('Orientation')} />
          </div>
        </Field>
      )}
      {(format === 'html' || format === 'single' || format === 'pdf') && (
        <Field label={t('Options')}>
          <div className="pe-col">
            <Checkbox checked={includeNotes} label={t('Include notes')} onChange={setIncludeNotes} />
            {format !== 'pdf' && <Checkbox checked={sitemap} label={t('Show page list (sitemap)')} onChange={setSitemap} />}
          </div>
        </Field>
      )}
      {(format === 'html' || format === 'single') && <p className="pe-hint">{t('The exported prototype opens in any browser without Prototyle. It starts on the current page.')}</p>}
      {viewId && perPage && <p className="pe-hint">{t('Images use the adaptive view selected on the canvas.')}</p>}
      {error && <p className="pe-hint pe-error">{error}</p>}
    </Dialog>
  );
}
