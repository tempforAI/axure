/** File-level actions shared by menus and dialogs. */
import { exportProjectFile } from '../storage/file';
import { getEnv } from '../context';
import { t } from '../i18n';
import { toast, useDocStore } from '../store';

export function safeFileName(name: string): string {
  return (name || 'prototype').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'prototype';
}

export async function downloadProjectFile(): Promise<void> {
  const p = useDocStore.getState().project;
  if (!p) return;
  try {
    await getEnv().platform.exportFile(exportProjectFile(p), `${safeFileName(p.name)}.prototyle`);
  } catch (err) {
    toast(t('Export failed: {error}', { error: (err as Error).message }), 'error');
  }
}

/** Save As: a file dialog on desktop, otherwise a copy in the same storage. */
export async function saveAsCmd(): Promise<void> {
  const env = getEnv();
  const s = useDocStore.getState();
  if (!s.project) return;
  if (env.platform.saveFile || env.storage.kind === 'file') {
    const { saveNow } = await import('../persistence');
    await saveNow({ saveAs: true });
    return;
  }
  const { promptDialog } = await import('../store');
  const name = await promptDialog(t('Save a Copy'), t('{name} copy', { name: s.project.name }));
  if (!name) return;
  const { newId } = await import('@prototyle/core');
  const copy = { ...JSON.parse(JSON.stringify(s.project)), id: newId(), name, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  try {
    const item = await env.storage.createProject(copy);
    toast(t('Saved a copy "{name}"', { name }), 'success');
    const { confirmDialog } = await import('../store');
    const open = await confirmDialog(t('Open the copy now?'), { ok: t('Open'), cancel: t('Stay here') });
    if (open) {
      const { openProjectById } = await import('../session');
      await openProjectById(item.id);
    }
  } catch (err) {
    toast(t('Could not save a copy: {error}', { error: (err as Error).message }), 'error');
  }
}
