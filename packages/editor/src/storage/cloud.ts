/** StorageAdapter backed by the Prototyle cloud API. */
import { ApiError, type ApiClient, type ProjectSummary } from '@prototyle/api';
import { migrateProject, type Id, type Project } from '@prototyle/core';
import type { LoadedProject, ProjectListItem, SaveMeta, SaveResult, StorageAdapter, VersionItem } from '../platform';

/** The server moved past the revision the editor started from (HTTP 409 revision_conflict). */
export class RevisionConflictError extends Error {
  readonly code = 'revision_conflict';
  constructor(
    message = 'The project was changed by someone else.',
    public serverRevision?: number,
  ) {
    super(message);
    this.name = 'RevisionConflictError';
  }
}

function isConflict(err: unknown): boolean {
  return err instanceof ApiError ? err.status === 409 || err.code === 'revision_conflict' : (err as { code?: string })?.code === 'revision_conflict';
}

function toItem(s: ProjectSummary): ProjectListItem {
  return { id: s.id, name: s.name, updatedAt: s.updatedAt, thumbnail: s.thumbnail, location: 'cloud', workspaceId: s.workspaceId, revision: s.revision };
}

export function createCloudStorageAdapter(api: ApiClient, workspaceId: string): StorageAdapter {
  return {
    kind: 'cloud',
    label: 'Cloud',
    async listProjects() {
      const out: ProjectListItem[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const page = await api.projects(workspaceId, cursor ? { cursor } : undefined);
        out.push(...page.items.map(toItem));
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      return out;
    },
    async loadProject(id: Id): Promise<LoadedProject> {
      const doc = await api.project(id);
      return { project: migrateProject(doc.project), revision: doc.summary.revision, role: doc.summary.role };
    },
    async createProject(project: Project) {
      const doc = await api.createProject(workspaceId, project);
      return toItem(doc.summary);
    },
    async saveProject(project: Project, meta: SaveMeta): Promise<SaveResult> {
      let baseRevision = meta.baseRevision;
      if (baseRevision === undefined) baseRevision = (await api.project(project.id)).summary.revision;
      try {
        const r = await api.saveProject(project.id, { project, baseRevision, thumbnail: meta.thumbnail });
        return { revision: r.revision, savedAt: r.updatedAt };
      } catch (err) {
        if (isConflict(err)) {
          const details = (err as ApiError).details as { revision?: number } | undefined;
          throw new RevisionConflictError((err as Error).message, details?.revision);
        }
        throw err;
      }
    },
    async deleteProject(id: Id) {
      await api.deleteProject(id);
    },
    async renameProject(id: Id, name: string) {
      await api.updateProjectMeta(id, { name });
    },
    async listVersions(id: Id): Promise<VersionItem[]> {
      const list = await api.versions(id);
      return list.map((v) => ({ id: v.id, label: v.label, createdAt: v.createdAt, auto: v.auto, authorName: v.authorName }));
    },
    async createVersion(id: Id, label: string) {
      const v = await api.createVersion(id, label || 'Auto-save');
      return { id: v.id, label: v.label, createdAt: v.createdAt, auto: v.auto, authorName: v.authorName };
    },
    async loadVersion(id: Id, versionId: Id) {
      const r = await api.version(id, versionId);
      return migrateProject(r.project);
    },
  };
}
