import { useEffect, useState } from 'react';
import type { ApiClient, ProjectSummary, User, Workspace } from '@prototyle/api';
import { useT } from '@prototyle/editor';
import type { ProjectListItem, StorageAdapter } from '../shared/editor-contract';
import type { DesktopApi } from '../shared/desktop-api';
import type { RecentFile } from '../shared/ipc';
import { AppMark } from './AppMark';

export interface StartScreenProps {
  desktop: DesktopApi;
  api: ApiClient | null;
  user: User | null;
  localStorage: StorageAdapter | null;
  onNew(): void;
  onOpen(): void;
  onOpenRecent(path: string): void;
  onOpenLocal(projectId: string): void;
  onOpenCloud(workspace: Workspace, projectId: string): void;
  onSignIn(): void;
  onSignOut(): void;
  onSettings(): void;
}

function formatDate(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

export function StartScreen(props: StartScreenProps) {
  const t = useT();
  const locale = document.documentElement.lang || 'en';
  const [recent, setRecent] = useState<RecentFile[]>([]);
  const [local, setLocal] = useState<ProjectListItem[] | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    void props.desktop.recentFiles().then(setRecent);
  }, [props.desktop]);

  useEffect(() => {
    if (!props.localStorage) {
      setLocalError(t('Browser storage is not available.'));
      return;
    }
    props.localStorage
      .listProjects()
      .then(setLocal)
      .catch((e: Error) => setLocalError(e.message));
  }, [props.localStorage, t]);

  return (
    <div className="pd-start">
      <header className="pd-start-header">
        <div className="pd-brand">
          <AppMark size={28} />
          <span>Prototyle</span>
        </div>
        <div className="pd-header-actions">
          {props.user ? (
            <>
              <span className="pd-user">{props.user.name || props.user.email}</span>
              <button className="pd-btn" onClick={props.onSignOut}>
                {t('Sign out')}
              </button>
            </>
          ) : (
            <button className="pd-btn" onClick={props.onSignIn}>
              {t('Sign in')}
            </button>
          )}
          <button className="pd-btn" onClick={props.onSettings}>
            {t('Settings')}
          </button>
        </div>
      </header>

      <main className="pd-start-main">
        <section className="pd-actions">
          <button className="pd-tile pd-primary" onClick={props.onNew}>
            <span className="pd-tile-icon">+</span>
            <span>{t('New project')}</span>
          </button>
          <button className="pd-tile" onClick={props.onOpen}>
            <span className="pd-tile-icon">⇪</span>
            <span>{t('Open file…')}</span>
          </button>
        </section>

        <section className="pd-section">
          <div className="pd-section-head">
            <h2>{t('Recent files')}</h2>
            {recent.length > 0 && (
              <button
                className="pd-link"
                onClick={() => {
                  void props.desktop.clearRecentFiles().then(() => setRecent([]));
                }}
              >
                {t('Clear')}
              </button>
            )}
          </div>
          {recent.length === 0 ? (
            <p className="pd-empty">{t('No recent files yet. Open or save a project to see it here.')}</p>
          ) : (
            <ul className="pd-list">
              {recent.map((r) => (
                <li key={r.path}>
                  <button className="pd-row" onClick={() => props.onOpenRecent(r.path)} title={r.path}>
                    <span className="pd-row-name">{r.name}</span>
                    <span className="pd-row-meta">{r.path}</span>
                    <span className="pd-row-date">{formatDate(r.openedAt, locale)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="pd-section">
          <div className="pd-section-head">
            <h2>{t('Projects on this computer')}</h2>
          </div>
          {localError ? (
            <p className="pd-empty">{localError}</p>
          ) : local === null ? (
            <p className="pd-empty">{t('Loading…')}</p>
          ) : local.length === 0 ? (
            <p className="pd-empty">{t('No projects stored in the app yet.')}</p>
          ) : (
            <ul className="pd-list">
              {local.map((p) => (
                <li key={p.id}>
                  <button className="pd-row" onClick={() => props.onOpenLocal(p.id)}>
                    <span className="pd-row-name">{p.name}</span>
                    <span className="pd-row-meta" />
                    <span className="pd-row-date">{formatDate(p.updatedAt, locale)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <CloudSection api={props.api} user={props.user} onSignIn={props.onSignIn} onOpen={props.onOpenCloud} locale={locale} />
      </main>
    </div>
  );
}

function CloudSection(props: { api: ApiClient | null; user: User | null; locale: string; onSignIn(): void; onOpen(ws: Workspace, projectId: string): void }) {
  const t = useT();
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { api, user } = props;

  useEffect(() => {
    setWorkspaces(null);
    setError(null);
    if (!api || !user) return;
    api
      .workspaces()
      .then((ws) => {
        setWorkspaces(ws);
        setActive((cur) => cur ?? ws[0]?.id ?? null);
      })
      .catch((e: Error) => setError(e.message));
  }, [api, user]);

  useEffect(() => {
    setProjects(null);
    if (!api || !active) return;
    api
      .projects(active)
      .then((p) => setProjects(p.items))
      .catch((e: Error) => setError(e.message));
  }, [api, active]);

  const workspace = workspaces?.find((w) => w.id === active) ?? null;

  return (
    <section className="pd-section">
      <div className="pd-section-head">
        <h2>{t('Cloud')}</h2>
        {workspaces && workspaces.length > 1 && (
          <select className="pd-select" value={active ?? ''} onChange={(e) => setActive(e.target.value)}>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {!user ? (
        <div className="pd-cloud-cta">
          <p className="pd-empty">{t('Sign in to open, share and co-edit projects stored in the cloud.')}</p>
          <button className="pd-btn pd-btn-primary" onClick={props.onSignIn}>
            {t('Sign in')}
          </button>
        </div>
      ) : error ? (
        <p className="pd-empty">
          {t('Could not reach the cloud server.')} {error}
        </p>
      ) : projects === null ? (
        <p className="pd-empty">{t('Loading…')}</p>
      ) : projects.length === 0 ? (
        <p className="pd-empty">{t('This workspace has no projects yet.')}</p>
      ) : (
        <ul className="pd-list">
          {projects.map((p) => (
            <li key={p.id}>
              <button className="pd-row" onClick={() => workspace && props.onOpen(workspace, p.id)}>
                <span className="pd-row-name">{p.name}</span>
                <span className="pd-row-meta">{p.description}</span>
                <span className="pd-row-date">{new Date(p.updatedAt).toLocaleString(props.locale, { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
