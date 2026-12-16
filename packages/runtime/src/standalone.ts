/**
 * Standalone browser bundle entry. Exposes `window.Prototyle` with `mount()` for exported
 * prototypes; the editor fetches the built bundle and inlines it into HTML exports.
 */
import type { Project } from '@prototyle/core';
import { Player } from './player/player';
import { renderDiagramStatic } from './render/diagram';
import { mountPrototypeViewer, type ViewerHandle, type ViewerOptions } from './viewer';

export interface MountOptions extends ViewerOptions {
  /** Read and write the current page in `location.hash` (`#page=<id>`). Defaults to true. */
  useHash?: boolean;
}

function hashPage(win: Window): string | undefined {
  const m = /(?:^#|&)page=([^&]+)/.exec(win.location.hash || '');
  return m ? decodeURIComponent(m[1]!) : undefined;
}

export function mount(container: HTMLElement, project: Project, opts: MountOptions = {}): ViewerHandle {
  const win = container.ownerDocument.defaultView ?? window;
  const useHash = opts.useHash !== false;
  const fromHash = useHash ? hashPage(win) : undefined;
  const startPageId = fromHash && project.pages[fromHash] ? fromHash : opts.startPageId;
  const handle = mountPrototypeViewer(container, project, {
    ...opts,
    startPageId,
    onPageChange: (id) => {
      if (useHash) {
        try {
          win.history.replaceState(null, '', `#page=${encodeURIComponent(id)}`);
        } catch {
          /* sandboxed */
        }
      }
      opts.onPageChange?.(id);
    },
  });
  if (useHash) {
    win.addEventListener('hashchange', () => {
      const id = hashPage(win);
      if (id && id !== handle.player.currentPageId && project.pages[id]) handle.goToPage(id);
    });
  }
  return handle;
}

const api = { mount, mountViewer: mountPrototypeViewer, Player, renderDiagramStatic, version: '0.1.0' };

declare global {
  interface Window {
    Prototyle?: typeof api;
    PROTOTYLE_PROJECT?: Project;
  }
}

if (typeof window !== 'undefined') window.Prototyle = api;

export default api;
