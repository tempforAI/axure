/** The editor shell: menu bar, toolbar, left/right panels, canvas, dialogs, preview, toasts. */
import { PanelLeftOpen, PanelRightOpen } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Canvas } from './canvas/Canvas';
import { startCollab, stopCollab } from './collab/session';
import { runCommand } from './commands';
import { ContextMenu, IconButton } from './components';
import { EditorEnvContext, setEnv, type EditorEnv } from './context';
import { DialogHost } from './dialogs/DialogHost';
import { getLocale, setLocale, subscribeLocale, t, useT } from './i18n';
import { MenuBar } from './menus/MenuBar';
import { installKeyboard } from './menus/shortcuts';
import { Toolbar } from './menus/Toolbar';
import { LeftSidebar, RightSidebar } from './panels/Sidebars';
import { flushSave, startAutosave } from './persistence';
import type { EditorProps } from './platform';
import { PreviewOverlay } from './PreviewOverlay';
import { openProjectById, openProjectObject } from './session';
import { closeDocument, hideContextMenu, openDialog, useDocStore, useUi } from './store';

let mountCounter = 0;

function initialTheme(): 'light' | 'dark' {
  try {
    const v = localStorage.getItem('prototyle.editor.theme');
    if (v === 'dark' || v === 'light') return v;
  } catch {
    /* ignore */
  }
  return 'light';
}

function Toasts() {
  const toasts = useUi((s) => s.toasts);
  return (
    <div className="pe-toasts" role="status" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.id} className={`pe-toast pe-toast-${x.kind}`}>
          {x.text}
        </div>
      ))}
    </div>
  );
}

function ContextMenuHost() {
  const cm = useUi((s) => s.contextMenu);
  if (!cm) return null;
  return <ContextMenu x={cm.x} y={cm.y} items={cm.items} onClose={hideContextMenu} />;
}

function Workspace() {
  useT();
  const leftOpen = useUi((s) => s.leftOpen);
  const rightOpen = useUi((s) => s.rightOpen);
  return (
    <div className="pe-main">
      {leftOpen ? (
        <LeftSidebar />
      ) : (
        <div className="pe-collapsed pe-collapsed-left">
          <IconButton icon={PanelLeftOpen} size={16} title={t('Show left panels')} onClick={() => useUi.setState({ leftOpen: true })} />
        </div>
      )}
      <Canvas />
      {rightOpen ? (
        <RightSidebar />
      ) : (
        <div className="pe-collapsed pe-collapsed-right">
          <IconButton icon={PanelRightOpen} size={16} title={t('Show right panels')} onClick={() => useUi.setState({ rightOpen: true })} />
        </div>
      )}
    </div>
  );
}

function StartScreen() {
  useT();
  return (
    <div className="pe-start">
      <div className="pe-start-card">
        <h2>{t('Welcome to Prototyle')}</h2>
        <p className="pe-muted">{t('Create a new project or open an existing one.')}</p>
        <div className="pe-row pe-gap">
          <button type="button" className="pe-btn pe-btn-primary" onClick={() => openDialog('open', { tab: 'new' })}>
            {t('New Project')}
          </button>
          <button type="button" className="pe-btn" onClick={() => openDialog('open', { tab: 'open' })}>
            {t('Open Project…')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function EditorApp(props: EditorProps) {
  const { storage, platform, cloud = null, onExit, projectId, initialProject, locale } = props;
  const env = useMemo<EditorEnv>(() => ({ storage, platform, cloud, onExit }), [storage, platform, cloud, onExit]);
  // Commands and autosave read the env through a module reference; set it before children render.
  setEnv(env);
  const rootRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>(initialProject || projectId ? 'loading' : 'empty');
  const [error, setError] = useState<string | null>(null);
  const theme = useUi((s) => s.theme);
  const project = useDocStore((s) => s.project);
  const currentLocale = useSyncExternalStore(subscribeLocale, getLocale, getLocale);

  useLayoutEffect(() => {
    if (locale) setLocale(locale);
  }, [locale]);

  useLayoutEffect(() => {
    useUi.setState({ theme: initialTheme() });
  }, []);

  // Load the project.
  useEffect(() => {
    let cancelled = false;
    if (initialProject) {
      openProjectObject(initialProject);
      setStatus('ready');
    } else if (projectId) {
      setStatus('loading');
      env.storage
        .loadProject(projectId)
        .then((loaded) => {
          if (cancelled) return;
          openProjectObject(loaded);
          setStatus('ready');
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setError((err as Error)?.message ?? String(err));
          setStatus('error');
        });
    } else {
      setStatus(useDocStore.getState().project ? 'ready' : 'empty');
    }
    return () => {
      cancelled = true;
    };
  }, [projectId, initialProject?.project.id, initialProject?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  // A project opened later (from the Open dialog) switches the shell to ready.
  useEffect(() => {
    if (project && status !== 'ready' && status !== 'loading') setStatus('ready');
  }, [project, status]);

  // Autosave, keyboard and native menu commands.
  useEffect(() => {
    const offSave = startAutosave();
    const offKeys = installKeyboard(() => rootRef.current);
    const offMenu = platform.onMenuCommand?.((cmd) => runCommand(cmd));
    return () => {
      offSave();
      offKeys();
      offMenu?.();
    };
  }, [platform]);

  // Comments & real-time collaboration for cloud projects.
  const openId = project?.id;
  useEffect(() => {
    if (!openId || !cloud || storage.kind !== 'cloud') return;
    const stop = startCollab(env, openId);
    return () => stop();
  }, [openId, cloud, storage, env]);

  // Unmount: flush pending saves and release the document.
  useEffect(() => {
    const mount = ++mountCounter;
    return () => {
      stopCollab();
      useUi.setState({ dialogs: [], preview: null, contextMenu: null, textEdit: null });
      void flushSave().finally(() => {
        // A newer editor instance may already have opened another document.
        if (mountCounter === mount) closeDocument();
      });
    };
  }, []);

  const showMenuBar = platform.kind !== 'desktop';
  return (
    <EditorEnvContext.Provider value={env}>
      <div ref={rootRef} className="pe-root" data-theme={theme} lang={currentLocale} data-platform={platform.kind} data-testid="editor-root">
        {showMenuBar && <MenuBar />}
        <Toolbar />
        {status === 'ready' && project ? (
          <Workspace key={currentLocale} />
        ) : status === 'loading' ? (
          <div className="pe-loading">
            <div className="pe-spinner" />
            <span>{t('Loading project…')}</span>
          </div>
        ) : status === 'error' ? (
          <div className="pe-loading pe-error-screen">
            <h3>{t('Could not open the project')}</h3>
            <p className="pe-muted">{error}</p>
            <div className="pe-row pe-gap">
              {projectId && (
                <button type="button" className="pe-btn pe-btn-primary" onClick={() => void openProjectById(projectId).then((ok) => ok && setStatus('ready'))}>
                  {t('Try again')}
                </button>
              )}
              {onExit && (
                <button type="button" className="pe-btn" onClick={onExit}>
                  {t('Back')}
                </button>
              )}
            </div>
          </div>
        ) : (
          <StartScreen />
        )}
        <DialogHost />
        <ContextMenuHost />
        <PreviewOverlay />
        <Toasts />
      </div>
    </EditorEnvContext.Provider>
  );
}
