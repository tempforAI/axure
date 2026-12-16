import type { PlatformBridge } from '@prototyle/editor/storage';
import { playerBundleUrl } from '../config';
import { openPreviewTab } from './handoff';
import { openExternal } from './links';

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

let dirty = false;
const beforeUnload = (e: BeforeUnloadEvent) => {
  if (!dirty) return;
  e.preventDefault();
  e.returnValue = '';
};

export function createWebPlatform(): PlatformBridge {
  return {
    kind: 'web',
    os: 'web',
    async exportFile(blob, suggestedName) {
      downloadBlob(blob, suggestedName);
    },
    openExternal,
    openPreview: (project, pageId) => openPreviewTab(project, pageId),
    setTitle(title) {
      document.title = title ? `${title} — Prototyle` : 'Prototyle';
    },
    setDirty(d) {
      if (d === dirty) return;
      dirty = d;
      if (d) window.addEventListener('beforeunload', beforeUnload);
      else window.removeEventListener('beforeunload', beforeUnload);
    },
    playerBundleUrl: playerBundleUrl(),
  };
}

/** Called when leaving the editor route. */
export function resetDirty(): void {
  dirty = false;
  window.removeEventListener('beforeunload', beforeUnload);
}

let playerScript: Promise<string> | null = null;

/** Text of the standalone player bundle, for offline HTML downloads. */
export function loadPlayerScript(): Promise<string> {
  playerScript ??= fetch(playerBundleUrl()).then((r) => {
    if (!r.ok) throw new Error(`Player bundle unavailable (${r.status})`);
    return r.text();
  });
  playerScript.catch(() => (playerScript = null));
  return playerScript;
}
