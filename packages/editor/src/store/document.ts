/**
 * Document store: the open project, undo/redo history (core History on immer patches),
 * dirty/save status, and a change feed used by autosave and real-time collaboration.
 */
import { create } from 'zustand';
import type { Draft } from 'immer';
import { applyProjectPatches, change, getDiagram, History, type Diagram, type Id, type Patch, type Project } from '@prototyle/core';
import type { Role } from '@prototyle/api';
import { syncConnectors } from './helpers';

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'offline' | 'error' | 'conflict' | 'readonly';

export interface DocState {
  project: Project | null;
  /** Server revision (cloud) the local copy is based on. */
  revision?: number;
  role?: Role;
  path?: string;
  readOnly: boolean;
  dirty: boolean;
  /** Increments on every change (local, remote, undo). */
  version: number;
  saveStatus: SaveStatus;
  lastSavedAt: string | null;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
}

export const useDocStore = create<DocState>(() => ({
  project: null,
  readOnly: false,
  dirty: false,
  version: 0,
  saveStatus: 'saved',
  lastSavedAt: null,
  canUndo: false,
  canRedo: false,
}));

export const history = new History(300, 800);

export type ChangeSource = 'local' | 'undo' | 'redo' | 'remote' | 'load';
export interface ChangeEvent {
  source: ChangeSource;
  patches: Patch[];
  label: string;
}

const listeners = new Set<(e: ChangeEvent) => void>();
/** Subscribe to document changes (autosave, collaboration). */
export function onDocChange(fn: (e: ChangeEvent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit(e: ChangeEvent) {
  for (const fn of [...listeners]) {
    try {
      fn(e);
    } catch (err) {
      console.error(err);
    }
  }
}

function historyFlags() {
  return { canUndo: history.canUndo, canRedo: history.canRedo, undoLabel: history.undoLabel, redoLabel: history.redoLabel };
}

/** Diagram currently open in the canvas (set by the viewport store to avoid an import cycle). */
let currentDiagramRef: () => { kind: 'page' | 'master'; id: Id } | null = () => null;
export function setDiagramRefProvider(fn: typeof currentDiagramRef): void {
  currentDiagramRef = fn;
}
let afterChangeHook: (project: Project) => void = () => {};
export function setAfterChangeHook(fn: (project: Project) => void): void {
  afterChangeHook = fn;
}

export function loadDocument(project: Project, meta: { revision?: number; role?: Role; path?: string } = {}): void {
  history.clear();
  const readOnly = meta.role === 'viewer' || meta.role === 'commenter';
  useDocStore.setState({
    project,
    revision: meta.revision,
    role: meta.role,
    path: meta.path,
    readOnly,
    dirty: false,
    version: useDocStore.getState().version + 1,
    saveStatus: readOnly ? 'readonly' : 'saved',
    lastSavedAt: null,
    ...historyFlags(),
  });
  emit({ source: 'load', patches: [], label: 'load' });
}

export function closeDocument(): void {
  history.clear();
  useDocStore.setState({ project: null, dirty: false, ...historyFlags() });
}

export interface ApplyOptions {
  mergeKey?: string;
  /** Skip the undo stack (e.g. selection-only state stored in the document). */
  noHistory?: boolean;
}

/**
 * Apply an undoable change to the project. Returns the patches (empty if nothing changed).
 */
export function apply(label: string, recipe: (project: Draft<Project>) => void, opts: ApplyOptions = {}): Patch[] {
  const s = useDocStore.getState();
  if (!s.project || s.readOnly) return [];
  const ref = currentDiagramRef();
  const { next, patches, inverse } = change(s.project, (draft) => {
    recipe(draft);
    if (ref) {
      const d = getDiagram(draft as Project, ref);
      if (d) syncConnectors(d as Diagram);
    }
  });
  if (!patches.length) return [];
  if (!opts.noHistory) history.push({ patches, inverse, label, timestamp: Date.now() }, opts.mergeKey);
  useDocStore.setState({ project: next, dirty: true, version: s.version + 1, saveStatus: s.saveStatus === 'offline' ? 'offline' : 'unsaved', ...historyFlags() });
  afterChangeHook(next);
  emit({ source: 'local', patches, label });
  return patches;
}

/** Apply a change to the diagram open in the canvas. */
export function applyToDiagram(label: string, recipe: (diagram: Draft<Diagram>, project: Draft<Project>) => void, opts: ApplyOptions = {}): Patch[] {
  const ref = currentDiagramRef();
  if (!ref) return [];
  return apply(
    label,
    (p) => {
      const d = getDiagram(p as Project, ref) as Draft<Diagram> | undefined;
      if (d) recipe(d, p);
    },
    opts,
  );
}

export function undo(): boolean {
  const s = useDocStore.getState();
  if (!s.project || s.readOnly) return false;
  let r: ReturnType<History['undo']>;
  try {
    r = history.undo(s.project);
  } catch {
    // A remote change made this entry inapplicable.
    history.clear();
    useDocStore.setState(historyFlags());
    return false;
  }
  if (!r) return false;
  useDocStore.setState({ project: r.project, dirty: true, version: s.version + 1, saveStatus: 'unsaved', ...historyFlags() });
  afterChangeHook(r.project);
  emit({ source: 'undo', patches: r.change.inverse, label: r.change.label });
  return true;
}

export function redo(): boolean {
  const s = useDocStore.getState();
  if (!s.project || s.readOnly) return false;
  let r: ReturnType<History['redo']>;
  try {
    r = history.redo(s.project);
  } catch {
    history.clear();
    useDocStore.setState(historyFlags());
    return false;
  }
  if (!r) return false;
  useDocStore.setState({ project: r.project, dirty: true, version: s.version + 1, saveStatus: 'unsaved', ...historyFlags() });
  afterChangeHook(r.project);
  emit({ source: 'redo', patches: r.change.patches, label: r.change.label });
  return true;
}

/** Apply patches received from a collaborator (not added to the undo stack). */
export function applyRemote(patches: Patch[]): boolean {
  const s = useDocStore.getState();
  if (!s.project || !patches.length) return false;
  try {
    const next = applyProjectPatches(s.project, patches);
    useDocStore.setState({ project: next, version: s.version + 1 });
    afterChangeHook(next);
    emit({ source: 'remote', patches, label: 'remote' });
    return true;
  } catch (err) {
    console.warn('Could not apply remote patches', err);
    return false;
  }
}

/** Replace the whole project (reload from server, restore). Clears history. */
export function replaceProject(project: Project, meta: { revision?: number; dirty?: boolean } = {}): void {
  history.clear();
  const s = useDocStore.getState();
  useDocStore.setState({ project, revision: meta.revision ?? s.revision, dirty: !!meta.dirty, version: s.version + 1, saveStatus: meta.dirty ? 'unsaved' : 'saved', ...historyFlags() });
  afterChangeHook(project);
  emit({ source: 'load', patches: [], label: 'replace' });
}

export function markSaved(meta: { revision?: number; path?: string; savedAt?: string } = {}): void {
  useDocStore.setState((s) => ({
    dirty: false,
    saveStatus: 'saved',
    revision: meta.revision ?? s.revision,
    path: meta.path ?? s.path,
    lastSavedAt: meta.savedAt ?? new Date().toISOString(),
  }));
}

export function getProject(): Project {
  const p = useDocStore.getState().project;
  if (!p) throw new Error('No project open');
  return p;
}
