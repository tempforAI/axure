import { parseProject, serializeProject, type Project } from '@prototyle/core';
import type { LoadedProject, ProjectListItem, SaveMeta, SaveResult, StorageAdapter } from '../shared/editor-contract';
import type { DesktopApi } from '../shared/desktop-api';
import type { OpenedFileDto } from '../shared/ipc';
import { addFileVersion, listFileVersions, loadFileVersion } from './versions-db';

export class SaveCancelledError extends Error {
  constructor() {
    super('Save cancelled');
    this.name = 'AbortError';
  }
}

/**
 * The file currently open in the window. Shared by the `file` StorageAdapter and the PlatformBridge,
 * so Save / Save As through either keeps the path, recent list and window state in sync.
 */
export class FileSession {
  path: string | null = null;
  private listeners = new Set<() => void>();

  constructor(private desktop: DesktopApi) {}

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setPath(p: string | null) {
    this.path = p;
    this.desktop.setDocument({ open: true, path: p });
    for (const l of [...this.listeners]) l();
  }

  /** Write content; shows the Save dialog when there is no path yet or for Save As. */
  async write(content: string, opts: { path?: string | null; suggestedName: string; saveAs?: boolean }): Promise<string | null> {
    const target = opts.path ?? this.path ?? undefined;
    const r = await this.desktop.saveFile({ content, path: target, suggestedName: opts.suggestedName, saveAs: !!opts.saveAs || !target });
    if (!r) return null;
    this.setPath(r.path);
    return r.path;
  }
}

export function loadOpenedFile(file: OpenedFileDto): LoadedProject {
  return { project: parseProject(file.content), path: file.path };
}

/** StorageAdapter (kind 'file') backed by the desktop shell: projects are `.prototyle` files on disk. */
export function createFileStorageAdapter(desktop: DesktopApi, session: FileSession): StorageAdapter {
  const docKey = (id: string) => session.path ?? id;
  return {
    kind: 'file',
    label: 'Files',
    async listProjects(): Promise<ProjectListItem[]> {
      const recent = await desktop.recentFiles();
      return recent.map((r) => ({ id: r.path, name: r.name, updatedAt: r.openedAt, location: 'file', path: r.path }));
    },
    async loadProject(id: string): Promise<LoadedProject> {
      const opened = await desktop.openRecent(id);
      if (!opened) throw new Error('The file no longer exists.');
      session.setPath(opened.path);
      return loadOpenedFile(opened);
    },
    async createProject(project: Project): Promise<ProjectListItem> {
      session.setPath(null);
      return { id: project.id, name: project.name, updatedAt: project.updatedAt, location: 'file' };
    },
    async saveProject(project: Project, meta: SaveMeta): Promise<SaveResult> {
      const path = await session.write(serializeProject(project), { path: meta.path ?? null, suggestedName: project.name || 'Untitled' });
      if (!path) throw new SaveCancelledError();
      return { path, savedAt: new Date().toISOString() };
    },
    async deleteProject(): Promise<void> {
      throw new Error('Project files are not deleted from the app. Remove the file in your file manager.');
    },
    async listVersions(id: string) {
      return listFileVersions(docKey(id));
    },
    async createVersion(id: string, label: string, project: Project) {
      return addFileVersion(docKey(id), label, project);
    },
    async loadVersion(id: string, versionId: string) {
      return loadFileVersion(docKey(id), versionId);
    },
  };
}
