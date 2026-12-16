/** Opening projects into the editor (from storage, files or memory). */
import { firstPage, type Id } from '@prototyle/core';
import { getEnv } from './context';
import { t } from './i18n';
import type { LoadedProject } from './platform';
import { flushSave, updateWindowTitle } from './persistence';
import { clearSelection, loadDocument, openDiagramRef, resetTransient, toast, useDocStore, useUi, useViewport } from './store';

export function openProjectObject(loaded: LoadedProject): void {
  loadDocument(loaded.project, { revision: loaded.revision, role: loaded.role, path: loaded.path });
  const first = firstPage(loaded.project);
  useViewport.setState({ diagram: null, container: { kind: 'root' }, viewId: null, backStack: [], zoom: 1, panX: 40, panY: 40 });
  if (first) openDiagramRef({ kind: 'page', id: first.id });
  clearSelection();
  resetTransient();
  useUi.setState({ showGrid: !!loaded.project.settings.showGrid, textEdit: null, contextMenu: null });
  updateWindowTitle();
}

export async function openProjectById(id: Id): Promise<boolean> {
  const env = getEnv();
  if (useDocStore.getState().project && useDocStore.getState().dirty) await flushSave();
  try {
    const loaded = await env.storage.loadProject(id);
    openProjectObject(loaded);
    return true;
  } catch (err) {
    toast(t('Could not open the project: {message}', { message: (err as Error).message }), 'error');
    return false;
  }
}
