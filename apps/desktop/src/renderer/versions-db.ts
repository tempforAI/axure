import type { Project } from '@prototyle/core';
import type { VersionItem } from '../shared/editor-contract';

/** Snapshots of file-based projects, kept in IndexedDB and keyed by the file path (or project id). */
interface VersionRecord extends VersionItem {
  doc: string;
  project: Project;
}

const DB_NAME = 'prototyle-desktop';
const STORE = 'versions';
const MAX_PER_DOC = 50;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('byDoc', 'doc');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await open();
  try {
    return await fn(db.transaction(STORE, mode).objectStore(STORE));
  } finally {
    db.close();
  }
}

export async function listFileVersions(doc: string): Promise<VersionItem[]> {
  const rows = await withStore('readonly', (s) => done(s.index('byDoc').getAll(doc) as IDBRequest<VersionRecord[]>));
  return rows
    .map(({ id, label, createdAt, auto, authorName }) => ({ id, label, createdAt, auto, authorName }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addFileVersion(doc: string, label: string, project: Project, auto = false): Promise<VersionItem> {
  const item: VersionRecord = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    label,
    createdAt: new Date().toISOString(),
    auto,
    authorName: null,
    doc,
    project: JSON.parse(JSON.stringify(project)) as Project,
  };
  await withStore('readwrite', async (s) => {
    await done(s.put(item));
    const all = (await done(s.index('byDoc').getAll(doc))) as VersionRecord[];
    const extra = all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(MAX_PER_DOC);
    for (const old of extra) await done(s.delete(old.id));
  });
  const { project: _p, doc: _d, ...meta } = item;
  return meta;
}

export async function loadFileVersion(doc: string, id: string): Promise<Project> {
  const row = await withStore('readonly', (s) => done(s.get(id) as IDBRequest<VersionRecord | undefined>));
  if (!row || row.doc !== doc) throw new Error('Version not found');
  return row.project;
}
