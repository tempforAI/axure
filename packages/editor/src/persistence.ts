/**
 * Saving: debounced autosave through the StorageAdapter, explicit save (Ctrl+S), Save As for
 * desktop files, revision conflicts for cloud projects and window title / dirty flag sync.
 */
import { serializeProject, FILE_EXTENSION, type Project } from '@prototyle/core';
import { getEnv, maybeEnv } from './context';
import { t } from './i18n';
import { markSaved, onDocChange, useDocStore } from './store/document';
import { openDialog, toast } from './store/ui';
import { RevisionConflictError } from './storage/cloud';
import { renderProjectThumbnail } from './storage/thumbnail';

export const AUTOSAVE_DELAY = 1500;
const AUTO_VERSION_INTERVAL = 10 * 60 * 1000;

let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<boolean> | null = null;
let again = false;
let lastThumbAt = 0;
let lastAutoVersionAt = Date.now();
/** When real-time collaboration persists changes, autosave only tracks status. */
let collabPersists = false;

export function setCollabPersists(v: boolean): void {
  collabPersists = v;
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

export function updateWindowTitle(): void {
  const env = maybeEnv();
  const s = useDocStore.getState();
  if (!env || !s.project) return;
  env.platform.setTitle(`${s.dirty ? '• ' : ''}${s.project.name} — Prototyle`);
  env.platform.setDirty?.(s.dirty);
}

export function scheduleAutosave(delay = AUTOSAVE_DELAY): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void saveNow({ auto: true });
  }, delay);
}

/** Start listening for document changes; returns a stop function. */
export function startAutosave(): () => void {
  const offChange = onDocChange((e) => {
    if (e.source === 'load') {
      updateWindowTitle();
      return;
    }
    if (e.source === 'remote') return;
    updateWindowTitle();
    if (collabPersists) return;
    const env = maybeEnv();
    if (!env) return;
    if (env.storage.kind === 'file' && !useDocStore.getState().path) return;
    scheduleAutosave();
  });
  const online = () => {
    if (useDocStore.getState().dirty) scheduleAutosave(200);
  };
  const offline = () => {
    if (getEnv().storage.kind === 'cloud') useDocStore.setState({ saveStatus: 'offline' });
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
  }
  const beforeUnload = (e: BeforeUnloadEvent) => {
    if (useDocStore.getState().dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('beforeunload', beforeUnload);
  return () => {
    offChange();
    if (timer) clearTimeout(timer);
    timer = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      window.removeEventListener('beforeunload', beforeUnload);
    }
  };
}

function suggestedFileName(p: Project): string {
  return `${(p.name || 'Untitled').replace(/[\\/:*?"<>|]+/g, '_')}${FILE_EXTENSION}`;
}

export interface SaveOptions {
  auto?: boolean;
  saveAs?: boolean;
  /** Ignore the server revision (conflict → Overwrite). */
  force?: boolean;
}

/** Save the open project. Resolves true when it was written. */
export async function saveNow(opts: SaveOptions = {}): Promise<boolean> {
  if (inFlight) {
    again = true;
    return inFlight;
  }
  inFlight = doSave(opts).finally(() => {
    inFlight = null;
    if (again) {
      again = false;
      if (useDocStore.getState().dirty) scheduleAutosave(50);
    }
  });
  return inFlight;
}

async function doSave(opts: SaveOptions): Promise<boolean> {
  const env = maybeEnv();
  const s = useDocStore.getState();
  if (!env || !s.project || s.readOnly) return false;
  if (collabPersists && !opts.saveAs && !opts.force) {
    markSaved();
    updateWindowTitle();
    return true;
  }
  if (!s.dirty && opts.auto) return true;
  const { storage, platform } = env;
  if (storage.kind === 'cloud' && !isOnline()) {
    useDocStore.setState({ saveStatus: 'offline' });
    return false;
  }
  const versionAtStart = s.version;
  const project: Project = { ...s.project, updatedAt: new Date().toISOString() };
  useDocStore.setState({ saveStatus: 'saving' });
  try {
    let thumbnail: string | null | undefined;
    if (!opts.auto || Date.now() - lastThumbAt > 60_000) {
      lastThumbAt = Date.now();
      thumbnail = await renderProjectThumbnail(project).catch(() => null);
    }
    let result: { revision?: number; path?: string; savedAt: string };
    const wantsFileDialog = storage.kind === 'file' && (opts.saveAs || !s.path);
    if (wantsFileDialog && platform.saveFile) {
      const r = await platform.saveFile(serializeProject(project), { path: s.path, suggestedName: suggestedFileName(project), saveAs: true });
      if (!r) {
        useDocStore.setState({ saveStatus: s.dirty ? 'unsaved' : 'saved' });
        return false;
      }
      result = { path: r.path, savedAt: new Date().toISOString() };
    } else if (opts.saveAs && platform.saveFile) {
      const r = await platform.saveFile(serializeProject(project), { suggestedName: suggestedFileName(project), saveAs: true });
      useDocStore.setState({ saveStatus: s.dirty ? 'unsaved' : 'saved' });
      if (r) toast(t('Saved a copy to {path}', { path: r.path }), 'success');
      return !!r;
    } else {
      result = await storage.saveProject(project, { baseRevision: opts.force ? undefined : s.revision, thumbnail, path: s.path });
    }
    const changedMeanwhile = useDocStore.getState().version !== versionAtStart;
    markSaved({ revision: result.revision, path: result.path, savedAt: result.savedAt });
    if (changedMeanwhile) useDocStore.setState({ dirty: true, saveStatus: 'unsaved' });
    updateWindowTitle();
    if (storage.kind === 'local' && storage.createVersion && Date.now() - lastAutoVersionAt > AUTO_VERSION_INTERVAL) {
      lastAutoVersionAt = Date.now();
      void storage.createVersion(project.id, '', project).catch(() => undefined);
    }
    if (changedMeanwhile) scheduleAutosave();
    return true;
  } catch (err) {
    if (err instanceof RevisionConflictError || (err as { code?: string })?.code === 'revision_conflict') {
      useDocStore.setState({ saveStatus: 'conflict' });
      openDialog('conflict');
      return false;
    }
    if (!isOnline()) {
      useDocStore.setState({ saveStatus: 'offline' });
      return false;
    }
    console.error(err);
    useDocStore.setState({ saveStatus: 'error' });
    if (!opts.auto) toast(t('Could not save: {message}', { message: (err as Error)?.message ?? String(err) }), 'error');
    else scheduleAutosave(10_000);
    return false;
  }
}

/** Flush a pending autosave (e.g. before closing). */
export async function flushSave(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (useDocStore.getState().dirty) await saveNow({ auto: true });
  else if (inFlight) await inFlight;
}
