/**
 * Browser storage (IndexedDB via idb-keyval) for offline projects, with version snapshots
 * (the last 50 per project are kept).
 */
import { createStore, del, get, set, type UseStore } from 'idb-keyval';
import { migrateProject, newId, type Id, type Project } from '@prototyle/core';
import type { LoadedProject, ProjectListItem, SaveMeta, SaveResult, StorageAdapter, VersionItem } from '../platform';

export const MAX_VERSIONS = 50;
const INDEX_KEY = 'projects';
const projectKey = (id: Id) => `project:${id}`;
const versionsKey = (id: Id) => `versions:${id}`;
const versionKey = (id: Id, vid: Id) => `version:${id}:${vid}`;

let sharedStore: UseStore | undefined;
function store(): UseStore | undefined {
  if (sharedStore) return sharedStore;
  try {
    sharedStore = createStore('prototyle-editor', 'kv');
  } catch {
    sharedStore = undefined;
  }
  return sharedStore;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function createLocalStorageAdapter(): StorageAdapter {
  const s = () => store();
  const readIndex = async (): Promise<ProjectListItem[]> => ((await get<ProjectListItem[]>(INDEX_KEY, s())) ?? []).filter(Boolean);
  const writeIndex = (items: ProjectListItem[]) => set(INDEX_KEY, items, s());
  const upsertIndex = async (item: ProjectListItem) => {
    const items = await readIndex();
    const i = items.findIndex((x) => x.id === item.id);
    if (i >= 0) items[i] = { ...items[i], ...item };
    else items.push(item);
    await writeIndex(items);
  };

  const adapter: StorageAdapter = {
    kind: 'local',
    label: 'This browser',
    async listProjects() {
      const items = await readIndex();
      return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async loadProject(id: Id): Promise<LoadedProject> {
      const p = await get<Project>(projectKey(id), s());
      if (!p) throw new Error(`Project ${id} not found`);
      return { project: migrateProject(p), role: 'owner' };
    },
    async createProject(project: Project) {
      const p = clone(project);
      await set(projectKey(p.id), p, s());
      const item: ProjectListItem = { id: p.id, name: p.name, updatedAt: p.updatedAt || new Date().toISOString(), location: 'local', thumbnail: null };
      await upsertIndex(item);
      return item;
    },
    async saveProject(project: Project, meta: SaveMeta): Promise<SaveResult> {
      const savedAt = new Date().toISOString();
      const p = { ...clone(project), updatedAt: savedAt };
      await set(projectKey(p.id), p, s());
      const prev = (await readIndex()).find((x) => x.id === p.id);
      await upsertIndex({ id: p.id, name: p.name, updatedAt: savedAt, location: 'local', thumbnail: meta.thumbnail === undefined ? prev?.thumbnail ?? null : meta.thumbnail });
      return { savedAt };
    },
    async deleteProject(id: Id) {
      await del(projectKey(id), s());
      const versions = (await get<VersionItem[]>(versionsKey(id), s())) ?? [];
      for (const v of versions) await del(versionKey(id, v.id), s());
      await del(versionsKey(id), s());
      await writeIndex((await readIndex()).filter((x) => x.id !== id));
    },
    async renameProject(id: Id, name: string) {
      const p = await get<Project>(projectKey(id), s());
      if (p) await set(projectKey(id), { ...p, name }, s());
      const items = await readIndex();
      const it = items.find((x) => x.id === id);
      if (it) {
        it.name = name;
        await writeIndex(items);
      }
    },
    async listVersions(id: Id) {
      const list = (await get<VersionItem[]>(versionsKey(id), s())) ?? [];
      return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async createVersion(id: Id, label: string, project: Project) {
      const auto = !label;
      const item: VersionItem = { id: newId(), label: label || 'Auto-save', createdAt: new Date().toISOString(), auto };
      await set(versionKey(id, item.id), clone(project), s());
      let list = [...((await get<VersionItem[]>(versionsKey(id), s())) ?? []), item];
      if (list.length > MAX_VERSIONS) {
        // Drop the oldest snapshots, preferring automatic ones.
        list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        while (list.length > MAX_VERSIONS) {
          const victim = list.find((v) => v.auto) ?? list[0]!;
          list = list.filter((v) => v !== victim);
          await del(versionKey(id, victim.id), s());
        }
      }
      await set(versionsKey(id), list, s());
      return item;
    },
    async loadVersion(id: Id, versionId: Id) {
      const p = await get<Project>(versionKey(id, versionId), s());
      if (!p) throw new Error('Version not found');
      return migrateProject(p);
    },
  };
  return adapter;
}
