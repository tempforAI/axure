import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createProject, type Project } from '@prototyle/core';
import { ApiError, RealtimeClient, type ApiClient, type AuthTokens, type User, type Workspace } from '@prototyle/api';
import {
  createCloudStorageAdapter,
  createLocalStorageAdapter,
  detectLocale,
  EditorApp,
  setLocale,
  useT,
  type Locale,
} from '@prototyle/editor';
import type { CloudContext, LoadedProject, StorageAdapter } from '../shared/editor-contract';
import type { AuthCallback, DesktopSettings, OpenedFileDto } from '../shared/ipc';
import type { AppCommand } from '../shared/accelerators';
import { getDesktop } from './desktop';
import { getCommandRouter } from './commands';
import { createDesktopPlatform } from './bridge';
import { createFileStorageAdapter, FileSession, loadOpenedFile } from './file-session';
import { createApi, createDesktopTokenStore, webSignInUrl } from './cloud';
import { StartScreen } from './StartScreen';
import { AboutDialog, SettingsDialog, SignInDialog } from './dialogs';

type EditorView = {
  kind: 'editor';
  key: number;
  storage: StorageAdapter;
  projectId?: string;
  initialProject?: LoadedProject;
  cloud: CloudContext | null;
  realtime: RealtimeClient | null;
};
type View = { kind: 'start' } | EditorView;

function resolveLocale(s: DesktopSettings | null): Locale {
  return s && s.language !== 'auto' ? s.language : detectLocale();
}

export function App() {
  const desktop = useMemo(() => getDesktop(), []);
  const router = useMemo(() => getCommandRouter(desktop), [desktop]);
  const session = useMemo(() => new FileSession(desktop), [desktop]);
  const t = useT();

  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const [tokens, setTokens] = useState<AuthTokens | null | undefined>(undefined);
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<View>({ kind: 'start' });
  const [dialog, setDialog] = useState<'settings' | 'signIn' | 'about' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dirty = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const keyRef = useRef(1);

  // ------------------------------------------------------------------ settings, locale, tokens
  useEffect(() => {
    void desktop.getSettings().then(setSettings);
    void desktop.getTokens().then((t) => setTokens(t));
    return desktop.onSettingsChanged(setSettings);
  }, [desktop]);

  const locale = resolveLocale(settings);
  useEffect(() => {
    setLocale(locale);
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const theme = mq.matches ? 'dark' : 'light';
      document.documentElement.dataset.theme = theme;
      document.documentElement.style.colorScheme = theme;
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.theme]);

  const api: ApiClient | null = useMemo(() => {
    if (!settings || tokens === undefined || !settings.serverUrl) return null;
    const store = createDesktopTokenStore(desktop, tokens, (next) => {
      if (!next) setUser(null);
    });
    return createApi(settings.serverUrl, store, () => setUser(null));
    // Recreate only when the server changes or after sign-in/out from outside the client.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop, settings?.serverUrl, tokens]);

  useEffect(() => {
    if (!api || !api.signedIn) {
      setUser(null);
      return;
    }
    let cancelled = false;
    api
      .me()
      .then((u) => !cancelled && setUser(u))
      .catch(() => !cancelled && setUser(null));
    return () => {
      cancelled = true;
    };
  }, [api]);

  // ------------------------------------------------------------------ opening projects
  const confirmDiscard = useCallback(() => {
    if (viewRef.current.kind !== 'editor' || !dirty.current) return true;
    return window.confirm(t('This project has unsaved changes. Discard them and continue?'));
  }, [t]);

  const closeEditor = useCallback(() => {
    const v = viewRef.current;
    if (v.kind === 'editor') v.realtime?.close();
    dirty.current = false;
    desktop.setDirty(false);
    desktop.setDocument({ open: false });
    desktop.setTitle('Prototyle');
    session.path = null;
    setView({ kind: 'start' });
  }, [desktop, session]);

  const fileStorage = useMemo(() => createFileStorageAdapter(desktop, session), [desktop, session]);

  const openEditor = useCallback(
    (v: Omit<EditorView, 'kind' | 'key'>) => {
      const prev = viewRef.current;
      if (prev.kind === 'editor') prev.realtime?.close();
      dirty.current = false;
      desktop.setDirty(false);
      setView({ kind: 'editor', key: keyRef.current++, ...v });
    },
    [desktop],
  );

  const openFile = useCallback(
    (file: OpenedFileDto) => {
      if (!confirmDiscard()) return;
      let loaded: LoadedProject;
      try {
        loaded = loadOpenedFile(file);
      } catch (e) {
        setNotice(`${t('The file could not be opened.')} ${(e as Error).message}`);
        return;
      }
      session.setPath(file.path);
      openEditor({ storage: fileStorage, initialProject: loaded, projectId: undefined, cloud: null, realtime: null });
    },
    [confirmDiscard, fileStorage, openEditor, session, t],
  );

  const newProject = useCallback(() => {
    if (!confirmDiscard()) return;
    const project: Project = createProject(t('Untitled'));
    session.setPath(null);
    openEditor({ storage: fileStorage, initialProject: { project }, cloud: null, realtime: null });
  }, [confirmDiscard, fileStorage, openEditor, session, t]);

  const pickFile = useCallback(async () => {
    const file = await desktop.openFile();
    if (file) openFile(file);
  }, [desktop, openFile]);

  const openRecent = useCallback(
    async (path: string) => {
      try {
        const file = await desktop.openRecent(path);
        if (file) openFile(file);
        else setNotice(t('The file no longer exists. It was removed from the recent files list.'));
      } catch (e) {
        setNotice(`${t('The file could not be opened.')} ${(e as Error).message}`);
      }
    },
    [desktop, openFile, t],
  );

  const localStorageAdapter = useMemo<StorageAdapter | null>(() => {
    try {
      return createLocalStorageAdapter();
    } catch {
      return null;
    }
  }, []);

  const openLocal = useCallback(
    (projectId: string) => {
      if (!localStorageAdapter || !confirmDiscard()) return;
      desktop.setDocument({ open: true, path: null });
      openEditor({ storage: localStorageAdapter, projectId, cloud: null, realtime: null });
    },
    [confirmDiscard, desktop, localStorageAdapter, openEditor],
  );

  const openCloud = useCallback(
    (workspace: Workspace, projectId: string) => {
      if (!api || !user || !confirmDiscard()) return;
      const realtime = new RealtimeClient(api);
      realtime.connect();
      const cloud: CloudContext = {
        api,
        realtime,
        user,
        workspace,
        navigate(to) {
          if (to === 'login') setDialog('signIn');
          else if (to === 'dashboard') closeEditor();
          else if (settings?.webAppUrl) {
            const path = to === 'billing' ? `/#/workspaces/${workspace.id}/billing` : '/#/settings';
            desktop.openExternal(`${settings.webAppUrl}${path}`);
          }
        },
      };
      desktop.setDocument({ open: true, path: null });
      openEditor({ storage: createCloudStorageAdapter(api, workspace.id), projectId, cloud, realtime });
    },
    [api, closeEditor, confirmDiscard, desktop, openEditor, settings?.webAppUrl, user],
  );

  // ------------------------------------------------------------------ auth
  const signOut = useCallback(async () => {
    try {
      await api?.logout();
    } catch {
      /* server unreachable: tokens are cleared anyway */
    }
    await desktop.setTokens(null);
    setTokens(null);
    setUser(null);
  }, [api, desktop]);

  const onSignedIn = useCallback((u: User) => {
    setUser(u);
    setAuthError(null);
    setDialog(null);
  }, []);

  const handleAuth = useCallback(
    async (result: AuthCallback) => {
      if ('error' in result) {
        setAuthError(result.description || result.error);
        setDialog('signIn');
        return;
      }
      if (!api) return;
      try {
        const r = await api.exchangeCode(result.code);
        onSignedIn(r.user);
      } catch (e) {
        setAuthError(e instanceof ApiError ? e.message : t('Sign-in failed. Try again.'));
        setDialog('signIn');
      }
    },
    [api, onSignedIn, t],
  );

  const handleAuthRef = useRef(handleAuth);
  handleAuthRef.current = handleAuth;
  const apiReady = !!api;
  useEffect(() => {
    if (!apiReady) return;
    return desktop.onAuthCode((r) => void handleAuthRef.current(r));
  }, [desktop, apiReady]);

  const openFileRef = useRef(openFile);
  openFileRef.current = openFile;
  useEffect(() => desktop.onOpenFile((f) => openFileRef.current(f)), [desktop]);

  // ------------------------------------------------------------------ menu commands for the shell
  useEffect(
    () =>
      router.setShellHandler((cmd: AppCommand, editorMounted: boolean) => {
        switch (cmd) {
          case 'app.settings':
            setDialog('settings');
            return true;
          case 'account.signIn':
            setDialog('signIn');
            return true;
          case 'account.signOut':
            void signOut();
            return true;
        }
        if (editorMounted) return false;
        switch (cmd) {
          case 'file.new':
            newProject();
            return true;
          case 'file.open':
          case 'file.import':
            void pickFile();
            return true;
          case 'help.about':
            setDialog('about');
            return true;
          case 'help.shortcuts':
            setDialog('about');
            return true;
          default:
            return true; // nothing else applies without an open project
        }
      }),
    [router, newProject, pickFile, signOut],
  );

  const platform = useMemo(
    () =>
      createDesktopPlatform(desktop, router, session, {
        onDirty: (d) => {
          dirty.current = d;
        },
      }),
    [desktop, router, session],
  );

  useEffect(() => {
    if (view.kind === 'start') desktop.setTitle('Prototyle');
  }, [desktop, view.kind]);

  if (!settings || tokens === undefined) return <div className="pd-loading" />;

  return (
    <>
      {view.kind === 'editor' ? (
        <EditorApp
          key={view.key}
          storage={view.storage}
          platform={platform}
          projectId={view.projectId}
          initialProject={view.initialProject}
          cloud={view.cloud}
          locale={locale}
          onExit={closeEditor}
        />
      ) : (
        <StartScreen
          desktop={desktop}
          api={api}
          user={user}
          localStorage={localStorageAdapter}
          onNew={newProject}
          onOpen={() => void pickFile()}
          onOpenRecent={(p) => void openRecent(p)}
          onOpenLocal={openLocal}
          onOpenCloud={openCloud}
          onSignIn={() => setDialog('signIn')}
          onSignOut={() => void signOut()}
          onSettings={() => setDialog('settings')}
        />
      )}
      {notice && (
        <div className="pd-toast" role="status" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
      {dialog === 'settings' && (
        <SettingsDialog
          settings={settings}
          onClose={() => setDialog(null)}
          onSave={async (patch) => {
            const serverChanged = patch.serverUrl !== undefined && patch.serverUrl !== settings.serverUrl;
            if (serverChanged && tokens) {
              // Tokens belong to the previous server.
              await desktop.setTokens(null);
              setTokens(null);
            }
            setSettings(await desktop.setSettings(patch));
            setDialog(null);
          }}
        />
      )}
      {dialog === 'signIn' && api && (
        <SignInDialog
          api={api}
          webSignInUrl={webSignInUrl(settings.webAppUrl)}
          error={authError}
          onOpenExternal={(url) => desktop.openExternal(url)}
          onSignedIn={onSignedIn}
          onClose={() => {
            setAuthError(null);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'about' && <AboutDialog onClose={() => setDialog(null)} onOpenExternal={(u) => desktop.openExternal(u)} />}
    </>
  );
}
