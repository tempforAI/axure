/** New / Open / Recent / Import project dialog. */
import { FilePlus, FileUp, FolderOpen, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createProject, newId, parseProject } from '@prototyle/core';
import { Button, Dialog, IconButton, Input, Tabs } from '../components';
import { getEnv } from '../context';
import { getLocale, t, useT } from '../i18n';
import { confirmDialog, toast, useDocStore } from '../store';
import type { ProjectListItem } from '../platform';
import { importProjectFile } from '../storage/file';
import { openProjectById, openProjectObject } from '../session';
import { flushSave } from '../persistence';
import { pickFile } from '../canvas/Canvas';
import type { Closeable } from './Simple';

type Tab = 'new' | 'open' | 'recent' | 'import';

const TEMPLATES: Array<{ id: string; label: string; description: string }> = [
  { id: 'blank', label: 'Blank project', description: 'Three empty pages.' },
  { id: 'web', label: 'Website', description: 'Home, About and Contact pages at 1440 × 900.' },
  { id: 'mobile', label: 'Mobile app', description: 'Pages sized for a 375 × 812 phone.' },
  { id: 'flow', label: 'User flow', description: 'A flowchart page with a start shape.' },
];

function fromTemplate(id: string, name: string) {
  const p = createProject(name);
  const pages = Object.values(p.pages).sort((a, b) => a.order - b.order);
  if (id === 'web') {
    ['Home', 'About', 'Contact'].forEach((n, i) => {
      if (pages[i]) {
        pages[i]!.name = t(n);
        pages[i]!.style.width = 1440;
        pages[i]!.style.align = 'center';
      }
    });
  } else if (id === 'mobile') {
    p.settings.defaultPageWidth = 375;
    p.settings.defaultPageHeight = 812;
    ['Home', 'List', 'Detail'].forEach((n, i) => {
      if (pages[i]) {
        pages[i]!.name = t(n);
        pages[i]!.style.width = 375;
        pages[i]!.style.height = 812;
      }
    });
  } else if (id === 'flow') {
    const pg = pages[0]!;
    pg.name = t('User Flow');
    pg.diagramType = 'flowchart';
  } else {
    pages.forEach((pg) => (pg.name = t(pg.name)));
  }
  p.settings.language = getLocale();
  return p;
}

export function OpenDialog({ tab: initial, onClose }: Closeable & { tab?: Tab }) {
  useT();
  const env = getEnv();
  const [tab, setTab] = useState<Tab>(initial ?? 'open');
  const [items, setItems] = useState<ProjectListItem[] | null>(null);
  const [recent, setRecent] = useState<Array<{ path: string; name: string; openedAt: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(t('Untitled'));
  const [template, setTemplate] = useState('blank');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const currentId = useDocStore((s) => s.project?.id);
  useEffect(() => {
    if (tab === 'open' && items === null && env.storage.kind !== 'file')
      env.storage
        .listProjects()
        .then(setItems)
        .catch((e: Error) => setError(e.message));
    if (tab === 'recent' && recent === null) {
      if (env.platform.recentFiles) env.platform.recentFiles().then(setRecent).catch(() => setRecent([]));
      else if (env.storage.kind !== 'file')
        env.storage
          .listProjects()
          .then((l) => setRecent(l.slice(0, 10).map((x) => ({ path: x.id, name: x.name, openedAt: x.updatedAt }))))
          .catch(() => setRecent([]));
      else setRecent([]);
    }
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const openId = async (id: string) => {
    setBusy(true);
    const ok = await openProjectById(id);
    setBusy(false);
    if (ok) onClose();
  };
  const create = async () => {
    setBusy(true);
    try {
      if (useDocStore.getState().dirty) await flushSave();
      const p = fromTemplate(template, name.trim() || t('Untitled'));
      if (env.storage.kind === 'file') openProjectObject({ project: p });
      else {
        const item = await env.storage.createProject(p);
        await openProjectById(item.id);
      }
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const importFile = async () => {
    const f = await pickFile('.prototyle,.json,application/json');
    if (!f) return;
    setBusy(true);
    try {
      const p = await importProjectFile(f);
      if (useDocStore.getState().dirty) await flushSave();
      if (env.storage.kind === 'file') openProjectObject({ project: p });
      else {
        // Imported files get a fresh id so they never overwrite an existing project.
        const copy = { ...p, id: newId(16) };
        const item = await env.storage.createProject(copy);
        await openProjectById(item.id);
      }
      toast(t('Imported "{name}"', { name: p.name }), 'success');
      onClose();
    } catch (err) {
      setError(t('Could not import: {error}', { error: (err as Error).message }));
    } finally {
      setBusy(false);
    }
  };
  const openFromDisk = async (path?: string) => {
    if (!env.platform.openFile) return;
    setBusy(true);
    try {
      const f = path ? null : await env.platform.openFile();
      if (!f && !path) return;
      if (f) {
        if (useDocStore.getState().dirty) await flushSave();
        openProjectObject({ project: parseProject(f.content), path: f.path });
        onClose();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'new', label: t('New') },
    { id: 'open', label: t('Open') },
    { id: 'recent', label: t('Recent') },
    { id: 'import', label: t('Import') },
  ];
  const filtered = (items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog title={t('Projects')} onClose={onClose} width={680} tall>
      <Tabs tabs={tabs} value={tab} onChange={(v) => setTab(v)} />
      {error && <p className="pe-hint pe-error">{error}</p>}
      {tab === 'new' && (
        <div className="pe-open-new">
          <div className="pe-label">{t('Project name')}</div>
          <Input value={name} onChange={(e) => setName(e.target.value)} aria-label={t('Project name')} />
          <div className="pe-templates">
            {TEMPLATES.map((tp) => (
              <button key={tp.id} type="button" className={tp.id === template ? 'pe-template pe-active' : 'pe-template'} onClick={() => setTemplate(tp.id)}>
                <strong>{t(tp.label)}</strong>
                <span className="pe-muted">{t(tp.description)}</span>
              </button>
            ))}
          </div>
          <Button variant="primary" icon={FilePlus} disabled={busy} onClick={() => void create()}>
            {t('Create')}
          </Button>
        </div>
      )}
      {tab === 'open' &&
        (env.storage.kind === 'file' ? (
          <div className="pe-panel-empty">
            <Button variant="primary" icon={FolderOpen} disabled={busy} onClick={() => void openFromDisk()}>
              {t('Open a .prototyle file…')}
            </Button>
          </div>
        ) : (
          <div className="pe-open-list">
            <Input placeholder={t('Search projects')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search projects')} />
            {items === null && !error && <p className="pe-muted">{t('Loading…')}</p>}
            {items && !filtered.length && <p className="pe-muted">{t('No projects found.')}</p>}
            <ul className="pe-project-list">
              {filtered.map((it) => (
                <li key={it.id} className={it.id === currentId ? 'pe-active' : undefined}>
                  <button type="button" className="pe-project-item" disabled={busy} onClick={() => void openId(it.id)}>
                    <span className="pe-project-thumb">{it.thumbnail ? <img src={it.thumbnail} alt="" /> : null}</span>
                    <span className="pe-project-meta">
                      <strong>{it.name}</strong>
                      <span className="pe-muted">{new Date(it.updatedAt).toLocaleString(getLocale())}</span>
                    </span>
                  </button>
                  {it.id !== currentId && (
                    <IconButton
                      icon={Trash2}
                      size={14}
                      title={t('Delete')}
                      onClick={async () => {
                        if (!(await confirmDialog(t('Delete "{name}"? This cannot be undone.', { name: it.name }), { danger: true, ok: t('Delete') }))) return;
                        try {
                          await env.storage.deleteProject(it.id);
                          setItems((l) => (l ?? []).filter((x) => x.id !== it.id));
                        } catch (err) {
                          toast((err as Error).message, 'error');
                        }
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      {tab === 'recent' && (
        <ul className="pe-project-list">
          {recent === null && <li className="pe-muted">{t('Loading…')}</li>}
          {recent?.length === 0 && <li className="pe-muted">{t('No recent projects.')}</li>}
          {recent?.map((r) => (
            <li key={r.path}>
              <button
                type="button"
                className="pe-project-item"
                disabled={busy}
                onClick={async () => {
                  if (env.storage.kind === 'file') {
                    try {
                      setBusy(true);
                      await openProjectById(r.path).then((ok) => ok && onClose());
                    } finally {
                      setBusy(false);
                    }
                  } else void openId(r.path);
                }}
              >
                <span className="pe-project-meta">
                  <strong>{r.name}</strong>
                  <span className="pe-muted">{env.storage.kind === 'file' ? r.path : new Date(r.openedAt).toLocaleString(getLocale())}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {tab === 'import' && (
        <div className="pe-panel-empty">
          <p>{t('Import a .prototyle project file. It is added as a new project.')}</p>
          <Button variant="primary" icon={FileUp} disabled={busy} onClick={() => void importFile()}>
            {t('Choose file…')}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
