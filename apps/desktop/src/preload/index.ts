/**
 * Preload (sandboxed): exposes a minimal, typed API to the renderer. No Node APIs leak through;
 * every call is a fixed IPC channel whose inputs main validates again.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC, type AuthCallback, type OpenedFileDto, type OsKind } from '../shared/ipc';
import type { DesktopApi, PreviewProjectPayload } from '../shared/desktop-api';
import type { AppCommand } from '../shared/accelerators';

const os: OsKind = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';

function subscribe<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, value: T) => cb(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

/**
 * Main announces queued items; the renderer pulls them, so nothing is lost before it subscribes.
 * Items pulled while nobody listens (e.g. between a React effect's cleanup and re-run) are kept here.
 */
const drains = new Map<string, { buffer: unknown[]; listeners: Set<(v: unknown) => void>; wired: boolean }>();

function drainOn<T>(notifyChannel: string, pullChannel: string, cb: (value: T) => void): () => void {
  let d = drains.get(pullChannel);
  if (!d) {
    d = { buffer: [], listeners: new Set(), wired: false };
    drains.set(pullChannel, d);
  }
  const state = d;
  const deliver = (items: unknown[]) => {
    if (state.listeners.size === 0) {
      state.buffer.push(...items);
      return;
    }
    for (const item of items) for (const l of [...state.listeners]) l(item);
  };
  const pull = async () => deliver((await ipcRenderer.invoke(pullChannel)) as unknown[]);
  if (!state.wired) {
    state.wired = true;
    ipcRenderer.on(notifyChannel, () => void pull());
  }
  const listener = cb as (v: unknown) => void;
  state.listeners.add(listener);
  const buffered = state.buffer.splice(0);
  for (const item of buffered) listener(item);
  void pull();
  return () => {
    state.listeners.delete(listener);
  };
}

const api: DesktopApi = {
  platform: os,
  openFile: () => ipcRenderer.invoke(IPC.openFile),
  openRecent: (path) => ipcRenderer.invoke(IPC.openRecent, path),
  saveFile: (req) => ipcRenderer.invoke(IPC.saveFile, { content: req.content, path: req.path, suggestedName: req.suggestedName, saveAs: req.saveAs }),
  exportFile: (data, suggestedName) => ipcRenderer.invoke(IPC.exportFile, data, suggestedName),
  recentFiles: () => ipcRenderer.invoke(IPC.recentFiles),
  clearRecentFiles: () => ipcRenderer.invoke(IPC.clearRecent),
  openExternal: (url) => ipcRenderer.send(IPC.openExternal, String(url)),
  setTitle: (title) => ipcRenderer.send(IPC.setTitle, String(title)),
  setDirty: (dirty) => ipcRenderer.send(IPC.setDirty, !!dirty),
  setDocument: (doc) => ipcRenderer.send(IPC.setDocument, { open: !!doc.open, path: doc.path ?? null }),
  nativeEdit: (action) => ipcRenderer.send(IPC.nativeEdit, action),
  onMenuCommand: (cb) => subscribe<AppCommand>(IPC.menuCommand, cb),
  onOpenFile: (cb) => drainOn<OpenedFileDto>(IPC.filesAvailable, IPC.pendingFiles, cb),
  onAuthCode: (cb) => drainOn<AuthCallback>(IPC.authAvailable, IPC.pendingAuth, cb),
  openPreview: (project, pageId) => ipcRenderer.invoke(IPC.openPreview, { project, pageId }),
  onPreviewProject: (cb) => {
    let active = true;
    const off = subscribe<PreviewProjectPayload>(IPC.previewProject, cb);
    void ipcRenderer.invoke(IPC.getPreview).then((p: PreviewProjectPayload | null) => {
      if (active && p) cb(p);
    });
    return () => {
      active = false;
      off();
    };
  },
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  setSettings: (patch) => ipcRenderer.invoke(IPC.setSettings, patch),
  onSettingsChanged: (cb) => subscribe(IPC.settingsChanged, cb),
  getTokens: () => ipcRenderer.invoke(IPC.getTokens),
  setTokens: (tokens) => ipcRenderer.invoke(IPC.setTokens, tokens),
};

contextBridge.exposeInMainWorld('prototyleDesktop', api);
