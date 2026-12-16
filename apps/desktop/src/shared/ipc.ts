/**
 * IPC contract shared by the main process, the preload script and the renderer.
 * Only types and constants live here, so every side can import it without pulling in Electron.
 */

export const IPC = {
  // renderer -> main (invoke)
  openFile: 'file:open',
  openRecent: 'file:open-recent',
  saveFile: 'file:save',
  exportFile: 'file:export',
  recentFiles: 'file:recent',
  clearRecent: 'file:clear-recent',
  pendingFiles: 'file:pending',
  pendingAuth: 'auth:pending',
  getSettings: 'settings:get',
  setSettings: 'settings:set',
  getTokens: 'tokens:get',
  setTokens: 'tokens:set',
  openPreview: 'preview:open',
  getPreview: 'preview:get',
  // renderer -> main (send)
  openExternal: 'shell:open-external',
  setTitle: 'window:set-title',
  setDirty: 'window:set-dirty',
  setDocument: 'window:set-document',
  nativeEdit: 'window:native-edit',
  // main -> renderer
  menuCommand: 'menu:command',
  filesAvailable: 'file:available',
  authAvailable: 'auth:available',
  previewProject: 'preview:project',
  settingsChanged: 'settings:changed',
} as const;

export type OsKind = 'windows' | 'mac' | 'linux';

export interface OpenedFileDto {
  path: string;
  name: string;
  content: string;
}

export interface RecentFile {
  path: string;
  name: string;
  openedAt: string;
}

export interface SaveFileRequest {
  content: string;
  path?: string;
  suggestedName: string;
  saveAs?: boolean;
}

export type ThemeSetting = 'system' | 'light' | 'dark';
export type LanguageSetting = 'auto' | 'zh-CN' | 'en';

export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

export interface DesktopSettings {
  /** Cloud API server origin, e.g. https://api.example.com */
  serverUrl: string;
  /** Web app origin used for the browser sign-in page. Empty = sign in with providers directly. */
  webAppUrl: string;
  theme: ThemeSetting;
  language: LanguageSetting;
  windowBounds?: WindowBounds;
}

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/** Result of a deep link: `prototyle://auth/callback?code=...` or `?error=...`. */
export type AuthCallback = { code: string } | { error: string; description?: string };

export type NativeEditAction = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll' | 'delete';

export const DEEP_LINK_SCHEME = 'prototyle';
export const AUTH_REDIRECT_URL = `${DEEP_LINK_SCHEME}://auth/callback`;
export const PROJECT_EXTENSION = '.prototyle';

/** Commands the desktop shell handles itself (not part of the editor's MenuCommand contract). */
export type DesktopCommand = 'account.signIn' | 'account.signOut' | 'app.settings';
export const DESKTOP_COMMANDS: readonly DesktopCommand[] = ['account.signIn', 'account.signOut', 'app.settings'];
