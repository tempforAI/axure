/** Version history: list, name a version, preview pages of a version and restore it (undoable). */
import { History, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { firstPage, pageTree, type Project } from '@prototyle/core';
import { renderDiagramStatic } from '@prototyle/runtime';
import { Button, Dialog, Input, Select } from '../components';
import { getEnv } from '../context';
import { getLocale, t, useT } from '../i18n';
import { apply, confirmDialog, getProject, toast, useDocStore } from '../store';
import type { VersionItem } from '../platform';
import type { Closeable } from './Simple';

function PagePreview({ project, pageId }: { project: Project; pageId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    const page = project.pages[pageId];
    if (!host || !page) return;
    try {
      const el = renderDiagramStatic(project, page, { mode: 'export' });
      const w = parseFloat(el.style.width) || 800;
      const h = parseFloat(el.style.height) || 600;
      const box = host.clientWidth || 420;
      const scale = Math.min(1, box / w);
      const wrap = document.createElement('div');
      wrap.style.cssText = `transform:scale(${scale});transform-origin:0 0;width:${w}px;height:${h}px;position:relative;pointer-events:none`;
      wrap.appendChild(el);
      host.replaceChildren(wrap);
      host.style.height = `${Math.ceil(h * scale)}px`;
    } catch {
      host.replaceChildren();
    }
  }, [project, pageId]);
  return <div ref={ref} className="pe-version-preview" />;
}

/** Replace the open project's content with a version's (keeps id; undoable). */
export function restoreProject(version: Project): void {
  const current = getProject();
  apply(t('Restore Version'), (p) => {
    const rec = p as unknown as Record<string, unknown>;
    for (const k of Object.keys(rec)) if (!(k in version)) delete rec[k];
    for (const [k, v] of Object.entries(version)) if (k !== 'id') rec[k] = JSON.parse(JSON.stringify(v));
    rec.id = current.id;
  });
}

export function VersionsDialog({ onClose }: Closeable) {
  useT();
  const env = getEnv();
  const project = useDocStore((s) => s.project);
  const readOnly = useDocStore((s) => s.readOnly);
  const [list, setList] = useState<VersionItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [preview, setPreview] = useState<Project | null>(null);
  const [page, setPage] = useState<string>('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const storage = env.storage;
  const refresh = () => {
    if (!project || !storage.listVersions) return;
    storage
      .listVersions(project.id)
      .then(setList)
      .catch((e: Error) => setError(e.message));
  };
  useEffect(refresh, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sel || !project || !storage.loadVersion) return;
    setPreview(null);
    storage
      .loadVersion(project.id, sel)
      .then((p) => {
        setPreview(p);
        setPage(firstPage(p)?.id ?? '');
      })
      .catch((e: Error) => setError(e.message));
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!project) return null;
  if (!storage.listVersions)
    return (
      <Dialog title={t('Version History')} onClose={onClose} width={440}>
        <p className="pe-muted">{t('Version history is not available for this storage.')}</p>
      </Dialog>
    );
  const save = async () => {
    if (!storage.createVersion) return;
    setBusy(true);
    try {
      await storage.createVersion(project.id, label.trim() || t('Version {date}', { date: new Date().toLocaleString(getLocale()) }), getProject());
      setLabel('');
      refresh();
      toast(t('Version saved'), 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const restore = async () => {
    if (!preview) return;
    const ok = await confirmDialog(t('Restore this version? You can undo the restore with Undo.'), { ok: t('Restore') });
    if (!ok) return;
    restoreProject(preview);
    toast(t('Version restored'), 'success');
    onClose();
  };
  const v = list?.find((x) => x.id === sel);
  return (
    <Dialog title={t('Version History')} onClose={onClose} width={820} tall>
      <div className="pe-manager">
        <div className="pe-manager-list">
          {storage.createVersion && !readOnly && (
            <div className="pe-version-new">
              <Input placeholder={t('Version name (optional)')} value={label} onChange={(e) => setLabel(e.target.value)} aria-label={t('Version name')} />
              <Button icon={History} disabled={busy} onClick={() => void save()}>
                {t('Save version')}
              </Button>
            </div>
          )}
          {error && <p className="pe-hint pe-error">{error}</p>}
          {list === null && !error && <p className="pe-muted">{t('Loading…')}</p>}
          {list?.length === 0 && <p className="pe-muted">{t('No versions yet.')}</p>}
          <ul className="pe-list pe-selectable">
            {list?.map((x) => (
              <li key={x.id} className={x.id === sel ? 'pe-active' : undefined} onClick={() => setSel(x.id)}>
                <strong>{x.auto ? t('Auto-save') : x.label}</strong>
                <div className="pe-muted">
                  {new Date(x.createdAt).toLocaleString(getLocale())}
                  {x.authorName ? ` · ${x.authorName}` : ''}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="pe-manager-detail">
          {!sel && <p className="pe-muted">{t('Select a version to preview it.')}</p>}
          {sel && !preview && !error && <p className="pe-muted">{t('Loading…')}</p>}
          {preview && (
            <>
              <div className="pe-row pe-gap">
                <strong className="pe-grow">{v?.auto ? t('Auto-save') : v?.label}</strong>
                <Select value={page} options={pageTree(preview.pages).filter((e) => e.item.kind === 'page').map((e) => ({ value: e.item.id, label: `${'  '.repeat(e.depth)}${e.item.name}` }))} onChange={setPage} aria-label={t('Page')} />
                {!readOnly && (
                  <Button variant="primary" icon={RotateCcw} onClick={() => void restore()}>
                    {t('Restore')}
                  </Button>
                )}
              </div>
              <p className="pe-muted">
                {t('{pages} pages, {masters} masters', { pages: Object.values(preview.pages).filter((p) => p.kind === 'page').length, masters: Object.values(preview.masters).filter((m) => m.kind === 'master').length })}
              </p>
              {page && <PagePreview project={preview} pageId={page} />}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
