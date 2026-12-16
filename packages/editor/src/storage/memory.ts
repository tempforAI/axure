/** In-memory StorageAdapter (tests, demos, read-only embeds). */
import { newId, type Id, type Project } from '@prototyle/core';
import type { ProjectListItem, StorageAdapter, VersionItem } from '../platform';

export function createMemoryStorageAdapter(initial: Project[] = []): StorageAdapter & { projects: Map<Id, Project> } {
  const projects = new Map<Id, Project>(initial.map((p) => [p.id, p]));
  const versions = new Map<Id, Array<{ item: VersionItem; project: Project }>>();
  const clone = <T,>(v: T) => JSON.parse(JSON.stringify(v)) as T;
  const item = (p: Project): ProjectListItem => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, location: 'local' });
  return {
    kind: 'local',
    label: 'Memory',
    projects,
    async listProjects() {
      return [...projects.values()].map(item);
    },
    async loadProject(id) {
      const p = projects.get(id);
      if (!p) throw new Error('not found');
      return { project: clone(p), role: 'owner' };
    },
    async createProject(p) {
      projects.set(p.id, clone(p));
      return item(p);
    },
    async saveProject(p) {
      const savedAt = new Date().toISOString();
      projects.set(p.id, clone({ ...p, updatedAt: savedAt }));
      return { savedAt };
    },
    async deleteProject(id) {
      projects.delete(id);
    },
    async renameProject(id, name) {
      const p = projects.get(id);
      if (p) p.name = name;
    },
    async listVersions(id) {
      return (versions.get(id) ?? []).map((v) => v.item).reverse();
    },
    async createVersion(id, label, project) {
      const it: VersionItem = { id: newId(), label: label || 'Auto-save', createdAt: new Date().toISOString(), auto: !label };
      versions.set(id, [...(versions.get(id) ?? []), { item: it, project: clone(project) }]);
      return it;
    },
    async loadVersion(id, vid) {
      const v = (versions.get(id) ?? []).find((x) => x.item.id === vid);
      if (!v) throw new Error('not found');
      return clone(v.project);
    },
  };
}
