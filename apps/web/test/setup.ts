import { afterEach, vi } from 'vitest';

// React 18 act() support in a non-RTL environment.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The editor package is mocked so tests do not load the canvas editor (and its export libraries).
// The real i18n module is kept, so the app's translations are exercised too.
const storageMock = () => {
  const adapter = {
    kind: 'local' as const,
    label: 'This device',
    listProjects: vi.fn(async () => []),
    loadProject: vi.fn(async () => {
      throw new Error('not found');
    }),
    createProject: vi.fn(async (p: { id: string; name: string }) => ({ id: p.id, name: p.name, updatedAt: new Date().toISOString(), thumbnail: null })),
    saveProject: vi.fn(async () => ({ revision: 1 })),
    deleteProject: vi.fn(async () => undefined),
    renameProject: vi.fn(async () => undefined),
  };
  return {
    createLocalStorageAdapter: () => adapter,
    createCloudStorageAdapter: () => adapter,
    createMemoryStorageAdapter: () => adapter,
    RevisionConflictError: class RevisionConflictError extends Error {},
    exportProjectFile: vi.fn(() => new Blob(['{}'], { type: 'application/json' })),
    importProjectFile: vi.fn(async () => {
      throw new Error('not supported in tests');
    }),
  };
};

// The editor package is mocked so tests do not load the canvas editor (and its export libraries).
// The real i18n module (@prototyle/editor/i18n) is kept, so the app's translations are exercised too.
vi.mock('@prototyle/editor/storage', () => storageMock());
vi.mock('@prototyle/editor', async () => {
  const i18n = await vi.importActual<typeof import('../../../packages/editor/src/i18n')>('@prototyle/editor/i18n');
  return {
    ...i18n,
    ...storageMock(),
    EditorApp: () => null,
    renderProjectThumbnail: vi.fn(async () => null),
  };
});

// The prototype player is mocked: it renders real pages in the browser, which tests do not need.
vi.mock('@prototyle/runtime', () => ({
  mountPrototypeViewer: vi.fn((container: HTMLElement, project: { pages?: Array<{ id: string }> }) => {
    const viewport = document.createElement('div');
    viewport.className = 'pty-player-viewport';
    const stage = document.createElement('div');
    stage.className = 'pty-player-stage';
    stage.setAttribute('data-testid', 'player-stage');
    viewport.appendChild(stage);
    container.appendChild(viewport);
    const player = {
      currentPageId: project.pages?.[0]?.id ?? null,
      currentScale: 1,
      on: () => () => undefined,
      pageContentSize: () => ({ width: 1024, height: 768 }),
    };
    return {
      player,
      goToPage: vi.fn(),
      destroy: () => viewport.remove(),
    };
  }),
  exportSingleHtml: vi.fn(() => '<!doctype html><html></html>'),
}));

if (typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => undefined;
window.scrollTo = (() => undefined) as typeof window.scrollTo;

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});
