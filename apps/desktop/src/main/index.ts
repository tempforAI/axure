/**
 * Prototyle desktop — Electron main process.
 *
 * Security model: the renderer is sandboxed (contextIsolation, no Node, sandbox, webSecurity) and is
 * served from the privileged `app://renderer` scheme with a strict CSP. It reaches the OS only through
 * the small preload API; every IPC input is validated here, and file paths must have been granted by a
 * native dialog, the OS (argv / open-file / second instance) or the recent-files list.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';
import { DEEP_LINK_SCHEME, IPC, PROJECT_EXTENSION, type AuthCallback, type DesktopSettings, type OpenedFileDto, type StoredTokens } from '../shared/ipc';
import type { AppCommand } from '../shared/accelerators';
import { buildCsp } from './csp';
import { deepLinkFromArgv, parseAuthDeepLink } from './deeplink';
import { PathGrants, isProjectPath, projectPathsFromArgv, sanitizeFileName, withExtension } from './grants';
import { buildMenuTemplate, WEBSITE_URL, type MenuLocale } from './menu-template';
import { APP_HOST, APP_ORIGIN, APP_SCHEME, mimeType, resolveAppPath } from './protocol';
import { RecentFilesStore, saveWithBackup, SettingsStore, writeFileAtomic } from './store';
import { TokenVault, validTokens } from './tokens';
import { isSafeExternalUrl } from './url';
import { cleanTitle, isNativeEdit, MAX_PROJECT_BYTES, parsePreviewPayload, parseSaveRequest, toExportBytes, type PreviewPayload } from './validate';

const devServerUrl = !app.isPackaged ? (process.env.VITE_DEV_SERVER_URL ?? null) : null;
const isDev = !!devServerUrl;
const rendererDir = path.join(__dirname, '..', 'dist', 'renderer');

// --------------------------------------------------------------------------- per-window state

interface WindowState {
  dirty: boolean;
  forceClose: boolean;
  closeAfterSave: boolean;
  docPath: string | null;
  hasDocument: boolean;
}

let mainWindow: BrowserWindow | null = null;
const windowState = new Map<number, WindowState>();
const previewWindows = new Map<number, BrowserWindow>(); // keyed by parent window id
const previewPayloads = new Map<number, PreviewPayload>(); // keyed by preview webContents id

const grants = new PathGrants();
const pendingFiles: OpenedFileDto[] = [];
const pendingAuth: AuthCallback[] = [];
const startupPaths: string[] = [];
let startupDeepLink: string | null = null;

let settings: SettingsStore;
let recent: RecentFilesStore;
let vault: TokenVault;

const DIALOG = {
  en: {
    unsavedMessage: 'Do you want to save the changes to this project?',
    unsavedDetail: 'Your changes will be lost if you don’t save them.',
    save: 'Save',
    dontSave: 'Don’t Save',
    cancel: 'Cancel',
    projectFilter: 'Prototyle Project',
    allFiles: 'All Files',
    openFailed: 'The file could not be opened.',
    notFound: 'The file no longer exists. It was removed from the recent files list.',
  },
  'zh-CN': {
    unsavedMessage: '是否保存对此项目的更改？',
    unsavedDetail: '如果不保存，你的更改将会丢失。',
    save: '保存',
    dontSave: '不保存',
    cancel: '取消',
    projectFilter: 'Prototyle 项目',
    allFiles: '所有文件',
    openFailed: '无法打开该文件。',
    notFound: '该文件已不存在，已从最近文件列表中移除。',
  },
} as const;

function locale(): MenuLocale {
  const lang = settings?.get().language ?? 'auto';
  if (lang === 'zh-CN' || lang === 'en') return lang;
  return app.getLocale().toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
}
const D = () => DIALOG[locale()];

// --------------------------------------------------------------------------- protocol + deep links

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
]);

function registerDeepLinkScheme() {
  if (process.defaultApp && process.argv.length >= 2) {
    // Development (`electron .`): register the electron binary plus the app path.
    app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
  }
}

function currentCsp(): string {
  return buildCsp({ devServerUrl, serverUrl: settings?.get().serverUrl });
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    const file = resolveAppPath(rendererDir, request.url);
    if (!file || request.method !== 'GET') return new Response('Not found', { status: 404 });
    try {
      const data = await fs.promises.readFile(file);
      const headers: Record<string, string> = {
        'content-type': mimeType(file),
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-cache',
      };
      if (file.endsWith('.html')) headers['content-security-policy'] = currentCsp();
      return new Response(data, { status: 200, headers });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function rendererUrl(hash = ''): string {
  const base = devServerUrl ? `${devServerUrl.replace(/\/$/, '')}/` : `${APP_ORIGIN}/index.html`;
  return hash ? `${base}#${hash}` : base;
}

function isRendererUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol === `${APP_SCHEME}:` && u.host === APP_HOST) return true;
    if (devServerUrl && u.origin === new URL(devServerUrl).origin) return true;
  } catch {
    /* fall through */
  }
  return false;
}

/** IPC must come from the top frame of one of our windows showing the renderer. */
function trusted(e: IpcMainInvokeEvent | IpcMainEvent): boolean {
  const frame = e.senderFrame;
  if (!frame || frame !== e.sender.mainFrame) return false;
  return isRendererUrl(frame.url);
}

function handleDeepLink(raw: string) {
  const parsed = parseAuthDeepLink(raw);
  if (!parsed) return;
  pendingAuth.push(parsed);
  const win = ensureMainWindow();
  focusWindow(win);
  win.webContents.send(IPC.authAvailable);
}

// --------------------------------------------------------------------------- files

function readProjectFile(p: string): OpenedFileDto {
  const stat = fs.statSync(p);
  if (!stat.isFile()) throw new Error('Not a file');
  if (stat.size > MAX_PROJECT_BYTES) throw new Error('File too large');
  const content = fs.readFileSync(p, 'utf8');
  const granted = grants.grant(p);
  recent.add(granted);
  app.addRecentDocument(granted);
  rebuildMenu();
  return { path: granted, name: path.basename(granted, PROJECT_EXTENSION), content };
}

/** A file the OS or the recent menu asked us to open: queue it for the renderer. */
function openFromOs(p: string) {
  if (!app.isReady()) {
    startupPaths.push(p);
    return;
  }
  try {
    pendingFiles.push(readProjectFile(p));
  } catch {
    if (recent.has(p)) recent.remove(p);
    rebuildMenu();
    dialog.showErrorBox('Prototyle', `${D().openFailed}\n${p}`);
    return;
  }
  const win = ensureMainWindow();
  focusWindow(win);
  win.webContents.send(IPC.filesAvailable);
}

function openRecentFromMenu(p: string) {
  if (!recent.has(p)) return;
  if (!fs.existsSync(p)) {
    recent.remove(p);
    rebuildMenu();
    dialog.showErrorBox('Prototyle', `${D().notFound}\n${p}`);
    return;
  }
  openFromOs(p);
}

function projectFilters() {
  return [{ name: D().projectFilter, extensions: ['prototyle'] }];
}

function exportFilters(name: string) {
  const ext = path.extname(name).replace(/^\./, '').toLowerCase();
  const filters = ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [];
  return [...filters, { name: D().allFiles, extensions: ['*'] }];
}

// --------------------------------------------------------------------------- windows

function stateOf(win: BrowserWindow): WindowState {
  let s = windowState.get(win.id);
  if (!s) {
    s = { dirty: false, forceClose: false, closeAfterSave: false, docPath: null, hasDocument: false };
    windowState.set(win.id, s);
  }
  return s;
}

function focusWindow(win: BrowserWindow) {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function secureWebPreferences(): Electron.WebPreferences {
  return {
    preload: path.join(__dirname, 'preload.cjs'),
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    navigateOnDragDrop: false,
    spellcheck: false,
    devTools: isDev,
  };
}

function restoredBounds(): { x?: number; y?: number; width: number; height: number; maximized: boolean } {
  const b = settings.get().windowBounds;
  const fallback = { width: 1440, height: 900, maximized: false };
  if (!b) return fallback;
  const out: { x?: number; y?: number; width: number; height: number; maximized: boolean } = { width: b.width, height: b.height, maximized: !!b.maximized };
  if (b.x !== undefined && b.y !== undefined) {
    // Keep the position only if the window is still on a connected display.
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return b.x! < a.x + a.width - 50 && b.x! + b.width > a.x + 50 && b.y! < a.y + a.height - 50 && b.y! + 30 > a.y;
    });
    if (visible) Object.assign(out, { x: b.x, y: b.y });
  }
  return out;
}

function createMainWindow(): BrowserWindow {
  const bounds = restoredBounds();
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Prototyle',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1d21' : '#f4f5f7',
    ...(process.platform === 'linux' && fs.existsSync(path.join(__dirname, '..', 'build', 'icon.png')) ? { icon: path.join(__dirname, '..', 'build', 'icon.png') } : {}),
    webPreferences: secureWebPreferences(),
  });
  stateOf(win);
  if (bounds.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  win.on('close', (e) => {
    const s = stateOf(win);
    if (s.dirty && !s.forceClose) {
      e.preventDefault();
      const d = D();
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        buttons: [d.save, d.dontSave, d.cancel],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
        message: d.unsavedMessage,
        detail: d.unsavedDetail,
      });
      if (choice === 0) {
        s.closeAfterSave = true;
        win.webContents.send(IPC.menuCommand, 'file.save' satisfies AppCommand);
      } else if (choice === 1) {
        s.forceClose = true;
        win.close();
      }
      return;
    }
    saveBounds(win);
    for (const [parentId, pw] of previewWindows) {
      if (parentId === win.id && !pw.isDestroyed()) pw.close();
    }
  });
  win.on('closed', () => {
    windowState.delete(win.id);
    previewWindows.delete(win.id);
    if (mainWindow === win) mainWindow = null;
  });
  win.on('focus', () => rebuildMenu());

  void win.loadURL(rendererUrl());
  return win;
}

function ensureMainWindow(): BrowserWindow {
  if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createMainWindow();
  return mainWindow;
}

function saveBounds(win: BrowserWindow) {
  try {
    const maximized = win.isMaximized();
    const b = maximized ? win.getNormalBounds() : win.getBounds();
    settings.update({ windowBounds: { ...b, maximized } });
  } catch {
    /* ignore */
  }
}

function openPreviewWindow(parent: BrowserWindow, payload: PreviewPayload) {
  const existing = previewWindows.get(parent.id);
  if (existing && !existing.isDestroyed()) {
    previewPayloads.set(existing.webContents.id, payload);
    existing.webContents.send(IPC.previewProject, payload);
    focusWindow(existing);
    return;
  }
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 480,
    minHeight: 360,
    show: false,
    title: 'Prototyle',
    backgroundColor: '#f4f5f7',
    webPreferences: secureWebPreferences(),
  });
  const wcId = win.webContents.id;
  previewWindows.set(parent.id, win);
  previewPayloads.set(wcId, payload);
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    previewPayloads.delete(wcId);
    if (previewWindows.get(parent.id) === win) previewWindows.delete(parent.id);
  });
  void win.loadURL(rendererUrl('/preview'));
}

/** Lock down every web contents: no new windows, no navigation away from the app, no webviews. */
function hardenWebContents(wc: WebContents) {
  wc.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (isRendererUrl(url)) return;
    e.preventDefault();
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
  });
  wc.on('will-redirect', (e, url) => {
    if (!isRendererUrl(url)) e.preventDefault();
  });
  wc.on('will-attach-webview', (e) => e.preventDefault());
}

// --------------------------------------------------------------------------- menu

function sendCommand(cmd: AppCommand) {
  const focused = BrowserWindow.getFocusedWindow();
  // In a preview window, Close closes the preview; other commands go to its editor window.
  if (cmd === 'file.close' && focused && [...previewWindows.values()].includes(focused)) {
    focused.close();
    return;
  }
  let target = focused && windowState.has(focused.id) ? focused : mainWindow;
  if (!target || target.isDestroyed()) {
    target = ensureMainWindow();
    // No renderer is listening yet: handle what we can here.
    if (cmd === 'file.open') void openViaDialog(target);
    return;
  }
  target.webContents.send(IPC.menuCommand, cmd);
}

async function openViaDialog(win: BrowserWindow) {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: projectFilters() });
  if (!r.canceled && r.filePaths[0]) openFromOs(r.filePaths[0]);
}

function rebuildMenu() {
  if (!app.isReady()) return;
  const focused = BrowserWindow.getFocusedWindow();
  const s = focused ? windowState.get(focused.id) : mainWindow ? windowState.get(mainWindow.id) : undefined;
  const template = buildMenuTemplate(
    {
      platform: process.platform,
      isDev,
      locale: locale(),
      recent: recent.list(),
      signedIn: !!vault.get(),
      hasDocument: !!s?.hasDocument,
    },
    {
      command: sendCommand,
      openRecent: openRecentFromMenu,
      clearRecent: () => {
        recent.clear();
        app.clearRecentDocuments();
        rebuildMenu();
      },
      openWebsite: () => void shell.openExternal(WEBSITE_URL),
    },
  );
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --------------------------------------------------------------------------- IPC

function windowOf(e: IpcMainInvokeEvent | IpcMainEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(e.sender);
}

function broadcastSettings(value: DesktopSettings) {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.settingsChanged, value);
}

function registerIpc() {
  const handle = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e, ...args) => {
      if (!trusted(e)) throw new Error('Untrusted sender');
      return fn(e, ...args);
    });
  const on = (channel: string, fn: (e: IpcMainEvent, ...args: unknown[]) => void) =>
    ipcMain.on(channel, (e, ...args) => {
      if (trusted(e)) fn(e, ...args);
    });

  handle(IPC.openFile, async (e) => {
    const win = windowOf(e);
    const opts: Electron.OpenDialogOptions = { properties: ['openFile'], filters: projectFilters() };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths[0]) return null;
    return readProjectFile(r.filePaths[0]);
  });

  handle(IPC.openRecent, (_e, p) => {
    if (!isProjectPath(p) || !(recent.has(p) || grants.has(p))) throw new Error('Path not allowed');
    if (!fs.existsSync(p)) {
      recent.remove(p);
      rebuildMenu();
      return null;
    }
    return readProjectFile(p);
  });

  handle(IPC.saveFile, async (e, raw) => {
    const req = parseSaveRequest(raw);
    if (!req) throw new Error('Invalid save request');
    const win = windowOf(e);
    let target: string | null = !req.saveAs && req.path && grants.has(req.path) ? req.path : null;
    if (!target) {
      const name = withExtension(sanitizeFileName(req.suggestedName), PROJECT_EXTENSION);
      const defaultPath = req.path && grants.has(req.path) ? req.path : path.join(app.getPath('documents'), name);
      const opts: Electron.SaveDialogOptions = { defaultPath, filters: projectFilters(), properties: ['createDirectory', 'showOverwriteConfirmation'] };
      const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (r.canceled || !r.filePath) {
        if (win) stateOf(win).closeAfterSave = false;
        return null;
      }
      target = grants.grant(withExtension(r.filePath, PROJECT_EXTENSION));
    }
    saveWithBackup(target, req.content);
    recent.add(target);
    app.addRecentDocument(target);
    if (win) {
      const s = stateOf(win);
      s.docPath = target;
      if (process.platform === 'darwin') win.setRepresentedFilename(target);
    }
    rebuildMenu();
    return { path: target };
  });

  handle(IPC.exportFile, async (e, data, suggestedName) => {
    const bytes = toExportBytes(data);
    if (!bytes) throw new Error('Invalid export data');
    const name = sanitizeFileName(suggestedName, 'export');
    const win = windowOf(e);
    const opts: Electron.SaveDialogOptions = {
      defaultPath: path.join(app.getPath('documents'), name),
      filters: exportFilters(name),
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    };
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return null;
    writeFileAtomic(r.filePath, bytes);
    return { path: r.filePath };
  });

  handle(IPC.recentFiles, () => recent.list());
  handle(IPC.clearRecent, () => {
    recent.clear();
    app.clearRecentDocuments();
    rebuildMenu();
  });
  handle(IPC.pendingFiles, () => pendingFiles.splice(0));
  handle(IPC.pendingAuth, () => pendingAuth.splice(0));

  handle(IPC.getSettings, () => settings.get());
  handle(IPC.setSettings, (_e, patch) => {
    if (!patch || typeof patch !== 'object') throw new Error('Invalid settings');
    const { windowBounds: _ignored, ...rest } = patch as Record<string, unknown>;
    const value = settings.update(rest);
    nativeTheme.themeSource = value.theme;
    rebuildMenu();
    broadcastSettings(value);
    return value;
  });

  handle(IPC.getTokens, () => vault.get());
  handle(IPC.setTokens, (_e, tokens) => {
    if (tokens !== null && !validTokens(tokens)) throw new Error('Invalid tokens');
    vault.set(tokens as StoredTokens | null);
    rebuildMenu();
    return vault.canPersist();
  });

  handle(IPC.openPreview, (e, raw) => {
    const payload = parsePreviewPayload(raw);
    const win = windowOf(e);
    if (!payload || !win) throw new Error('Invalid preview request');
    openPreviewWindow(win, payload);
  });
  handle(IPC.getPreview, (e) => previewPayloads.get(e.sender.id) ?? null);

  on(IPC.openExternal, (_e, url) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
  });
  on(IPC.setTitle, (e, title) => {
    const t = cleanTitle(title);
    const win = windowOf(e);
    if (t !== null && win) win.setTitle(t || 'Prototyle');
  });
  on(IPC.setDirty, (e, dirty) => {
    const win = windowOf(e);
    if (!win || typeof dirty !== 'boolean') return;
    const s = stateOf(win);
    s.dirty = dirty;
    if (process.platform === 'darwin') win.setDocumentEdited(dirty);
    if (!dirty && s.closeAfterSave) {
      s.closeAfterSave = false;
      s.forceClose = true;
      win.close();
    }
  });
  on(IPC.setDocument, (e, raw) => {
    const win = windowOf(e);
    if (!win || !raw || typeof raw !== 'object') return;
    const { open, path: p } = raw as { open?: unknown; path?: unknown };
    const s = stateOf(win);
    s.hasDocument = open === true;
    s.docPath = typeof p === 'string' && grants.has(p) ? p : null;
    if (!s.hasDocument) s.dirty = false;
    if (process.platform === 'darwin') {
      win.setRepresentedFilename(s.docPath ?? '');
      if (!s.hasDocument) win.setDocumentEdited(false);
    }
    rebuildMenu();
  });
  on(IPC.nativeEdit, (e, action) => {
    if (!isNativeEdit(action)) return;
    const wc = e.sender;
    wc[action]();
  });
}

// --------------------------------------------------------------------------- lifecycle

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const link = deepLinkFromArgv(argv);
    if (link) handleDeepLink(link);
    for (const p of projectPathsFromArgv(argv.slice(1))) openFromOs(p);
    if (app.isReady()) focusWindow(ensureMainWindow());
  });

  // macOS delivers files and deep links as events, possibly before `ready`.
  app.on('open-file', (e, p) => {
    e.preventDefault();
    if (isProjectPath(p)) openFromOs(p);
  });
  app.on('open-url', (e, url) => {
    e.preventDefault();
    if (!app.isReady()) startupDeepLink = url;
    else handleDeepLink(url);
  });

  app.on('web-contents-created', (_e, wc) => hardenWebContents(wc));

  app.whenReady().then(() => {
    const userData = app.getPath('userData');
    settings = new SettingsStore(userData);
    recent = new RecentFilesStore(userData);
    vault = new TokenVault(userData, safeStorage);
    nativeTheme.themeSource = settings.get().theme;

    registerAppProtocol();
    registerDeepLinkScheme();
    registerIpc();

    const ses = session.defaultSession;
    const allowed = new Set(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);
    ses.setPermissionRequestHandler((_wc, permission, cb, details) => cb(allowed.has(permission) && isRendererUrl(details.requestingUrl)));
    ses.setPermissionCheckHandler((_wc, permission, origin) => allowed.has(permission) && isRendererUrl(origin || ''));
    if (devServerUrl) {
      // The dev server serves the HTML itself; add the CSP header on the way in.
      ses.webRequest.onHeadersReceived({ urls: [`${new URL(devServerUrl).origin}/*`] }, (details, cb) => {
        cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [currentCsp()] } });
      });
    }

    rebuildMenu();
    ensureMainWindow();

    const argvLink = deepLinkFromArgv(process.argv) ?? startupDeepLink;
    for (const p of [...startupPaths.splice(0), ...projectPathsFromArgv(process.argv.slice(app.isPackaged ? 1 : 2))]) openFromOs(p);
    if (argvLink) handleDeepLink(argvLink);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) ensureMainWindow();
    });
  }).catch((err: unknown) => {
    console.error('[prototyle] startup failed', err);
    dialog.showErrorBox('Prototyle', `Prototyle could not start.\n${String((err as Error)?.stack ?? err)}`);
    app.exit(1);
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

