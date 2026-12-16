import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import {
  Cloud,
  CloudUpload,
  Copy,
  Download,
  FileUp,
  HardDrive,
  LayoutDashboard,
  LayoutTemplate,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Smartphone,
  Square,
  Trash2,
} from 'lucide-react';
import { PLANS, roleAtLeast, type ProjectSummary } from '@prototyle/api';
import { newId, type Project } from '@prototyle/core';
import { exportProjectFile, importProjectFile, type ProjectListItem } from '@prototyle/editor/storage';
import { AppShell } from '../components/AppShell';
import { ConfirmDialog, Modal } from '../components/Modal';
import { Badge, Dropdown, Empty, Field, Progress, Spinner } from '../components/ui';
import { useT } from '../i18n';
import { isPlanLimit, reportError } from '../lib/errors';
import { errorMessage, relativeTime } from '../lib/format';
import { downloadBlob } from '../lib/platform';
import { planName } from '../lib/plans';
import { localStorageAdapter, safeThumbnail } from '../lib/storage';
import { createFromTemplate, templates, type TemplateId } from '../lib/templates';
import { useAuth, useWorkspace } from '../store/auth';
import { toast } from '../store/ui';

type Location = 'local' | 'cloud';

interface Item {
  id: string;
  name: string;
  updatedAt: string;
  createdAt?: string;
  thumbnail: string | null;
  location: Location;
  /** Cloud role; local projects are always fully editable. */
  role?: ProjectSummary['role'];
}

type SortKey = 'updated' | 'name' | 'created';

function fromLocal(p: ProjectListItem): Item {
  return { id: p.id, name: p.name, updatedAt: p.updatedAt, thumbnail: safeThumbnail(p.thumbnail), location: 'local' };
}

function fromCloud(p: ProjectSummary): Item {
  return { id: p.id, name: p.name, updatedAt: p.updatedAt, createdAt: p.createdAt, thumbnail: safeThumbnail(p.thumbnail), location: 'cloud', role: p.role };
}

function sortItems(items: Item[], key: SortKey): Item[] {
  const copy = [...items];
  if (key === 'name') copy.sort((a, b) => a.name.localeCompare(b.name));
  else if (key === 'created') copy.sort((a, b) => (b.createdAt ?? b.updatedAt).localeCompare(a.createdAt ?? a.updatedAt));
  else copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return copy;
}

const TEMPLATE_ICONS: Record<TemplateId, JSX.Element> = {
  blank: <Square size={22} />,
  mobile: <Smartphone size={22} />,
  website: <LayoutTemplate size={22} />,
  dashboard: <LayoutDashboard size={22} />,
};

function NewProjectDialog({ canCloud, workspaceName, imported, onCreate, onClose }: { canCloud: boolean; workspaceName: string; imported?: Project | null; onCreate(project: Project, location: Location): Promise<void>; onClose(): void }) {
  const t = useT();
  const [name, setName] = useState(imported?.name ?? t('Untitled project'));
  const [template, setTemplate] = useState<TemplateId>('blank');
  const [location, setLocation] = useState<Location>(canCloud ? 'cloud' : 'local');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const project = imported ? { ...imported, name: name.trim() || imported.name } : createFromTemplate(template, name.trim() || t('Untitled project'));
      await onCreate(project, location);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={imported ? t('Import project') : t('New project')} onClose={onClose} width={640}>
      <form onSubmit={submit} className="pw-form">
        <Field label={t('Project name')} htmlFor="np-name">
          <input id="np-name" className="pw-input" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {!imported && (
          <Field label={t('Start from')}>
            <div className="pw-templates">
              {templates().map((tpl) => (
                <button key={tpl.id} type="button" className={clsx('pw-template', template === tpl.id && 'pw-on')} aria-pressed={template === tpl.id} onClick={() => setTemplate(tpl.id)}>
                  <span className="pw-template-icon">{TEMPLATE_ICONS[tpl.id]}</span>
                  <b>{tpl.name}</b>
                  <small>{tpl.description}</small>
                </button>
              ))}
            </div>
          </Field>
        )}
        <Field label={t('Save to')}>
          <div className="pw-seg pw-seg-block">
            <button type="button" className={clsx(location === 'cloud' && 'pw-on')} disabled={!canCloud} onClick={() => setLocation('cloud')}>
              <Cloud size={15} /> {canCloud ? workspaceName : t('Cloud (sign in required)')}
            </button>
            <button type="button" className={clsx(location === 'local' && 'pw-on')} onClick={() => setLocation('local')}>
              <HardDrive size={15} /> {t('This device')}
            </button>
          </div>
        </Field>
        <div className="pw-row pw-end">
          <button type="button" className="pw-btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="submit" className="pw-btn pw-btn-primary" disabled={busy}>
            {busy && <Spinner size={15} />} {imported ? t('Import') : t('Create project')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RenameDialog({ item, onRename, onClose }: { item: Item; onRename(name: string): Promise<void>; onClose(): void }) {
  const t = useT();
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={t('Rename project')} onClose={onClose}>
      <form
        className="pw-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onRename(name.trim());
            onClose();
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={t('Project name')} htmlFor="rn-name">
          <input id="rn-name" className="pw-input" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="pw-row pw-end">
          <button type="button" className="pw-btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="submit" className="pw-btn pw-btn-primary" disabled={busy || !name.trim()}>
            {t('Rename')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Thumb({ item }: { item: Item }) {
  const [broken, setBroken] = useState(false);
  if (item.thumbnail && !broken) return <img src={item.thumbnail} alt="" loading="lazy" onError={() => setBroken(true)} />;
  const hue = [...item.id].reduce((h, c) => (h * 33 + c.charCodeAt(0)) % 360, 11);
  return (
    <div className="pw-thumb-art" style={{ ['--h' as string]: hue }} aria-hidden>
      <i />
      <i />
      <i />
    </div>
  );
}

function ProjectCard({
  item,
  canCloud,
  onOpen,
  onRename,
  onDuplicate,
  onDownload,
  onMove,
  onDelete,
}: {
  item: Item;
  canCloud: boolean;
  onOpen(): void;
  onRename(): void;
  onDuplicate(): void;
  onDownload(): void;
  onMove(): void;
  onDelete(): void;
}) {
  const t = useT();
  const canEdit = item.location === 'local' || roleAtLeast(item.role, 'editor');
  const canDelete = item.location === 'local' || roleAtLeast(item.role, 'admin');
  return (
    <div className="pw-project" data-testid="project-card">
      <button type="button" className="pw-project-thumb" onClick={onOpen} aria-label={t('Open {name}', { name: item.name })}>
        <Thumb item={item} />
      </button>
      <div className="pw-project-meta">
        <div className="pw-project-text">
          <button type="button" className="pw-project-name" onClick={onOpen} title={item.name}>
            {item.name}
          </button>
          <span className="pw-muted">
            {item.location === 'cloud' ? <Cloud size={12} /> : <HardDrive size={12} />} {t('Edited {time}', { time: relativeTime(item.updatedAt) })}
          </span>
        </div>
        <Dropdown
          trigger={(_o, toggle) => (
            <button type="button" className="pw-icon-btn" onClick={toggle} aria-label={t('Project actions')}>
              <MoreHorizontal size={18} />
            </button>
          )}
        >
          {(close) => (
            <div className="pw-menu-list">
              <button type="button" onClick={() => (close(), onOpen())}>
                <Pencil size={15} /> {canEdit ? t('Open in editor') : t('Open')}
              </button>
              {canEdit && (
                <button type="button" onClick={() => (close(), onRename())}>
                  <Pencil size={15} /> {t('Rename')}
                </button>
              )}
              <button type="button" onClick={() => (close(), onDuplicate())}>
                <Copy size={15} /> {t('Duplicate')}
              </button>
              <button type="button" onClick={() => (close(), onDownload())}>
                <Download size={15} /> {t('Download .prototyle file')}
              </button>
              {item.location === 'local' && canCloud && (
                <button type="button" onClick={() => (close(), onMove())}>
                  <CloudUpload size={15} /> {t('Move to cloud')}
                </button>
              )}
              {canDelete && (
                <>
                  <hr />
                  <button type="button" className="pw-danger-text" onClick={() => (close(), onDelete())}>
                    <Trash2 size={15} /> {t('Delete')}
                  </button>
                </>
              )}
            </div>
          )}
        </Dropdown>
      </div>
    </div>
  );
}

export function Dashboard() {
  const t = useT();
  const navigate = useNavigate();
  const api = useAuth((s) => s.api);
  const status = useAuth((s) => s.status);
  const workspace = useWorkspace();
  const canCloud = status === 'signedIn' && !!workspace && !!api;
  const [local, setLocal] = useState<Item[] | null>(null);
  const [localError, setLocalError] = useState('');
  const [cloud, setCloud] = useState<Item[] | null>(null);
  const [cloudError, setCloudError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('updated');
  const [creating, setCreating] = useState(false);
  const [imported, setImported] = useState<Project | null>(null);
  const [renaming, setRenaming] = useState<Item | null>(null);
  const [deleting, setDeleting] = useState<Item | null>(null);
  const [moving, setMoving] = useState<Item | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadLocal = useCallback(async () => {
    try {
      setLocal((await localStorageAdapter().listProjects()).map(fromLocal));
      setLocalError('');
    } catch (e) {
      setLocal([]);
      setLocalError(errorMessage(e));
    }
  }, []);

  const loadCloud = useCallback(async () => {
    if (!api || !workspace || status !== 'signedIn') return;
    setCloud(null);
    try {
      const items: Item[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.projects(workspace.id, cursor ? { cursor } : undefined);
        items.push(...page.items.map(fromCloud));
        cursor = page.nextCursor ?? undefined;
      } while (cursor && items.length < 1000);
      setCloud(items);
      setCloudError('');
    } catch (e) {
      setCloud([]);
      setCloudError(errorMessage(e));
    }
  }, [api, workspace, status]);

  useEffect(() => {
    void loadLocal();
  }, [loadLocal]);
  useEffect(() => {
    void loadCloud();
  }, [loadCloud]);

  const filter = useCallback(
    (items: Item[] | null) => {
      if (!items) return null;
      const q = query.trim().toLowerCase();
      return sortItems(q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items, sort);
    },
    [query, sort],
  );
  const shownLocal = useMemo(() => filter(local), [filter, local]);
  const shownCloud = useMemo(() => filter(cloud), [filter, cloud]);

  const open = (item: Item) => navigate(`/editor/${item.location}/${encodeURIComponent(item.id)}`);

  const createIn = async (project: Project, location: Location) => {
    try {
      if (location === 'cloud' && api && workspace) {
        const doc = await api.createProject(workspace.id, project);
        navigate(`/editor/cloud/${encodeURIComponent(doc.summary.id)}`);
      } else {
        const item = await localStorageAdapter().createProject(project);
        navigate(`/editor/local/${encodeURIComponent(item.id)}`);
      }
    } catch (e) {
      reportError(e, t('Could not create the project'));
    }
  };

  const loadProject = async (item: Item): Promise<Project> =>
    item.location === 'cloud' ? (await api!.project(item.id)).project : (await localStorageAdapter().loadProject(item.id)).project;

  const rename = async (item: Item, name: string) => {
    try {
      if (item.location === 'cloud') await api!.updateProjectMeta(item.id, { name });
      else {
        const storage = localStorageAdapter();
        if (storage.renameProject) await storage.renameProject(item.id, name);
        else {
          const { project } = await storage.loadProject(item.id);
          await storage.saveProject({ ...project, name }, {});
        }
      }
      toast(t('Project renamed.'), 'success');
      await (item.location === 'cloud' ? loadCloud() : loadLocal());
    } catch (e) {
      reportError(e);
    }
  };

  const duplicate = async (item: Item) => {
    try {
      if (item.location === 'cloud') {
        await api!.duplicateProject(item.id);
        await loadCloud();
      } else {
        const project = await loadProject(item);
        const now = new Date().toISOString();
        await localStorageAdapter().createProject({ ...project, id: newId(16), name: t('{name} (copy)', { name: project.name }), createdAt: now, updatedAt: now });
        await loadLocal();
      }
      toast(t('Project duplicated.'), 'success');
    } catch (e) {
      reportError(e);
    }
  };

  const download = async (item: Item) => {
    try {
      const project = await loadProject(item);
      downloadBlob(exportProjectFile(project), `${project.name.replace(/[\\/:*?"<>|]+/g, '_') || 'project'}.prototyle`);
    } catch (e) {
      reportError(e);
    }
  };

  const moveToCloud = async (item: Item) => {
    if (!api || !workspace) return;
    try {
      const project = await loadProject(item);
      const doc = await api.createProject(workspace.id, project);
      await localStorageAdapter().deleteProject(item.id);
      toast(t('“{name}” moved to {workspace}.', { name: project.name, workspace: workspace.kind === 'personal' ? t('Personal') : workspace.name }), 'success', {
        label: t('Open'),
        run: () => navigate(`/editor/cloud/${encodeURIComponent(doc.summary.id)}`),
      });
      await Promise.all([loadLocal(), loadCloud()]);
    } catch (e) {
      reportError(e, isPlanLimit(e) ? undefined : t('Could not move the project'));
    } finally {
      setMoving(null);
    }
  };

  const remove = async (item: Item) => {
    try {
      if (item.location === 'cloud') await api!.deleteProject(item.id);
      else await localStorageAdapter().deleteProject(item.id);
      toast(t('Project deleted.'), 'success');
      await (item.location === 'cloud' ? loadCloud() : loadLocal());
    } catch (e) {
      reportError(e);
    } finally {
      setDeleting(null);
    }
  };

  const onImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const project = await importProjectFile(file);
      setImported({ ...project, id: newId(16) });
    } catch (e) {
      toast(t('This file is not a valid Prototyle project: {error}', { error: errorMessage(e) }), 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const limit = workspace ? PLANS[workspace.plan].limits.cloudProjects : -1;
  const used = cloud?.length ?? 0;
  const nearLimit = limit >= 0 && used >= limit - 1;

  const grid = (items: Item[] | null, emptyText: string) =>
    items === null ? (
      <div className="pw-grid-loading">
        <Spinner />
      </div>
    ) : items.length === 0 ? (
      <div className="pw-grid-empty">{query ? t('No projects match “{q}”.', { q: query }) : emptyText}</div>
    ) : (
      <div className="pw-projects">
        {items.map((item) => (
          <ProjectCard
            key={`${item.location}:${item.id}`}
            item={item}
            canCloud={canCloud}
            onOpen={() => open(item)}
            onRename={() => setRenaming(item)}
            onDuplicate={() => void duplicate(item)}
            onDownload={() => void download(item)}
            onMove={() => setMoving(item)}
            onDelete={() => setDeleting(item)}
          />
        ))}
      </div>
    );

  return (
    <AppShell
      title={t('Projects')}
      actions={
        <>
          <button type="button" className="pw-btn pw-hide-sm" onClick={() => fileRef.current?.click()}>
            <FileUp size={16} /> {t('Import')}
          </button>
          <button type="button" className="pw-btn pw-btn-primary" onClick={() => setCreating(true)}>
            <Plus size={16} /> <span className="pw-hide-sm">{t('New project')}</span>
          </button>
        </>
      }
    >
      <input ref={fileRef} type="file" accept=".prototyle,application/json,application/x-prototyle+json" hidden onChange={(e) => void onImportFile(e.target.files?.[0])} />
      <div className="pw-toolbar">
        <div className="pw-search">
          <Search size={16} />
          <input type="search" placeholder={t('Search projects')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('Search projects')} />
        </div>
        <select className="pw-select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label={t('Sort by')}>
          <option value="updated">{t('Last edited')}</option>
          <option value="name">{t('Name')}</option>
          <option value="created">{t('Date created')}</option>
        </select>
      </div>

      {status === 'signedOut' && (
        <div className="pw-banner">
          <Cloud size={18} />
          <span>{t('Sign in to keep projects in the cloud, share prototypes and collaborate with your team.')}</span>
          <Link to="/login?redirect=%2Fapp" className="pw-btn pw-btn-sm pw-btn-primary">
            {t('Sign in')}
          </Link>
        </div>
      )}

      {canCloud && workspace && (
        <section className="pw-dash-section">
          <div className="pw-dash-head">
            <h2>
              <Cloud size={18} /> {workspace.kind === 'personal' ? t('Personal cloud') : workspace.name} <Badge tone="blue">{planName(workspace.plan)}</Badge>
            </h2>
            {limit >= 0 && (
              <div className="pw-usage-inline">
                <span>{t('{used} of {limit} cloud projects', { used, limit })}</span>
                <Progress value={used} max={limit} />
                {nearLimit && (
                  <Link to="/settings/billing" className="pw-small-link">
                    {t('Upgrade for unlimited projects')}
                  </Link>
                )}
              </div>
            )}
          </div>
          {cloudError && <div className="pw-alert pw-alert-error">{cloudError}</div>}
          {grid(shownCloud, t('No cloud projects yet. Create one or move a local project to the cloud.'))}
        </section>
      )}

      <section className="pw-dash-section">
        <div className="pw-dash-head">
          <h2>
            <HardDrive size={18} /> {t('On this device')}
          </h2>
          <span className="pw-muted pw-small">{t('Stored in this browser. Available offline.')}</span>
        </div>
        {localError && <div className="pw-alert pw-alert-error">{t('Local storage is unavailable: {error}', { error: localError })}</div>}
        {local?.length === 0 && !query && !canCloud ? (
          <Empty
            icon={<LayoutTemplate size={30} />}
            title={t('Create your first prototype')}
            action={
              <button type="button" className="pw-btn pw-btn-primary" onClick={() => setCreating(true)}>
                <Plus size={16} /> {t('New project')}
              </button>
            }
          >
            {t('Start from a blank canvas or a template. Everything is saved in this browser automatically.')}
          </Empty>
        ) : (
          grid(shownLocal, t('No projects on this device.'))
        )}
      </section>

      {creating && (
        <NewProjectDialog
          canCloud={canCloud}
          workspaceName={workspace ? (workspace.kind === 'personal' ? t('Personal cloud') : workspace.name) : ''}
          onCreate={async (p, loc) => {
            await createIn(p, loc);
            setCreating(false);
          }}
          onClose={() => setCreating(false)}
        />
      )}
      {imported && (
        <NewProjectDialog
          canCloud={canCloud}
          imported={imported}
          workspaceName={workspace ? (workspace.kind === 'personal' ? t('Personal cloud') : workspace.name) : ''}
          onCreate={async (p, loc) => {
            await createIn(p, loc);
            setImported(null);
          }}
          onClose={() => setImported(null)}
        />
      )}
      {renaming && <RenameDialog item={renaming} onRename={(name) => rename(renaming, name)} onClose={() => setRenaming(null)} />}
      {deleting && (
        <ConfirmDialog
          title={t('Delete project?')}
          message={deleting.location === 'cloud' ? t('“{name}” and its shares and comments will be deleted for everyone in the workspace.', { name: deleting.name }) : t('“{name}” will be removed from this browser. This cannot be undone.', { name: deleting.name })}
          confirmLabel={t('Delete')}
          danger
          onConfirm={() => void remove(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
      {moving && workspace && (
        <ConfirmDialog
          title={t('Move to cloud?')}
          message={t('“{name}” will be uploaded to {workspace} and removed from this browser once the upload succeeds.', { name: moving.name, workspace: workspace.kind === 'personal' ? t('Personal cloud') : workspace.name })}
          confirmLabel={t('Move to cloud')}
          onConfirm={() => void moveToCloud(moving)}
          onClose={() => setMoving(null)}
        />
      )}
    </AppShell>
  );
}
