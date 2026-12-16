import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  createStore: () => ({}),
  get: async (k: string) => (db.has(k) ? JSON.parse(JSON.stringify(db.get(k))) : undefined),
  set: async (k: string, v: unknown) => void db.set(k, JSON.parse(JSON.stringify(v))),
  del: async (k: string) => void db.delete(k),
}));

import { createProject } from '@prototyle/core';
import { createLocalStorageAdapter } from '../src';
import { MAX_VERSIONS } from '../src/storage/local';

describe('local storage adapter', () => {
  beforeEach(() => db.clear());

  it('creates, lists, loads, saves, renames and deletes projects', async () => {
    const s = createLocalStorageAdapter();
    expect(s.kind).toBe('local');
    const p = createProject('Alpha');
    const item = await s.createProject(p);
    expect(item.id).toBe(p.id);
    expect((await s.listProjects()).map((x) => x.name)).toEqual(['Alpha']);
    const loaded = await s.loadProject(p.id);
    expect(loaded.project.name).toBe('Alpha');
    expect(loaded.role).toBe('owner');
    await s.saveProject({ ...loaded.project, name: 'Alpha 2' }, { thumbnail: 'data:image/png;base64,AA' });
    const list = await s.listProjects();
    expect(list[0]!.name).toBe('Alpha 2');
    expect(list[0]!.thumbnail).toBe('data:image/png;base64,AA');
    await s.renameProject!(p.id, 'Beta');
    expect((await s.loadProject(p.id)).project.name).toBe('Beta');
    await s.deleteProject!(p.id);
    expect(await s.listProjects()).toEqual([]);
    await expect(s.loadProject(p.id)).rejects.toThrow();
  });

  it('keeps the last 50 versions', async () => {
    const s = createLocalStorageAdapter();
    const p = createProject('V');
    await s.createProject(p);
    for (let i = 0; i < MAX_VERSIONS + 5; i++) {
      await s.createVersion!(p.id, i === 0 ? 'Named first' : '', { ...p, name: `v${i}` });
    }
    const versions = await s.listVersions!(p.id);
    expect(versions).toHaveLength(MAX_VERSIONS);
    expect(versions.some((v) => v.label === 'Named first')).toBe(true);
    const restored = await s.loadVersion!(p.id, versions[0]!.id);
    expect(restored.name).toMatch(/^v\d+$/);
  });
});
