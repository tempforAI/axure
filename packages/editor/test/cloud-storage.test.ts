import { describe, expect, it } from 'vitest';
import { ApiError, type ApiClient } from '@prototyle/api';
import { createProject } from '@prototyle/core';
import { createCloudStorageAdapter, RevisionConflictError } from '../src';

function fakeApi(saveImpl: () => Promise<unknown>): ApiClient {
  const p = createProject('Cloud');
  return {
    project: async () => ({ project: p, summary: { id: p.id, name: p.name, revision: 7, role: 'editor', updatedAt: p.updatedAt, workspaceId: 'w1', thumbnail: null } }),
    saveProject: saveImpl,
    projects: async () => ({ items: [{ id: p.id, name: p.name, revision: 7, updatedAt: p.updatedAt, workspaceId: 'w1', thumbnail: null }], nextCursor: null }),
  } as unknown as ApiClient;
}

describe('cloud storage adapter', () => {
  it('maps 409 revision_conflict to RevisionConflictError', async () => {
    const api = fakeApi(async () => {
      throw new ApiError(409, 'revision_conflict', 'conflict', { revision: 9 });
    });
    const s = createCloudStorageAdapter(api, 'w1');
    await expect(s.saveProject(createProject('x'), { baseRevision: 7 })).rejects.toBeInstanceOf(RevisionConflictError);
  });

  it('passes other errors through', async () => {
    const api = fakeApi(async () => {
      throw new ApiError(500, 'internal', 'boom');
    });
    const s = createCloudStorageAdapter(api, 'w1');
    await expect(s.saveProject(createProject('x'), { baseRevision: 7 })).rejects.toBeInstanceOf(ApiError);
  });

  it('returns the new revision on save and loads revision + role', async () => {
    const api = fakeApi(async () => ({ revision: 8, updatedAt: '2026-01-01T00:00:00.000Z' }));
    const s = createCloudStorageAdapter(api, 'w1');
    const r = await s.saveProject(createProject('x'), { baseRevision: 7 });
    expect(r.revision).toBe(8);
    const loaded = await s.loadProject('any');
    expect(loaded.revision).toBe(7);
    expect(loaded.role).toBe('editor');
    expect((await s.listProjects())[0]!.location).toBe('cloud');
  });
});
