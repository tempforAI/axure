import type { AppCommand } from './accelerators';
import type { AuthCallback, DesktopSettings, NativeEditAction, OpenedFileDto, OsKind, RecentFile, SaveFileRequest, StoredTokens } from './ipc';

export interface PreviewProjectPayload {
  project: unknown;
  pageId: string | null;
}

/** The API the preload script exposes as `window.prototyleDesktop`. */
export interface DesktopApi {
  platform: OsKind;
  openFile(): Promise<OpenedFileDto | null>;
  /** Reopen a file from the recent list (or one already granted). Null when it no longer exists. */
  openRecent(path: string): Promise<OpenedFileDto | null>;
  saveFile(req: SaveFileRequest): Promise<{ path: string } | null>;
  exportFile(data: ArrayBuffer, suggestedName: string): Promise<{ path: string } | null>;
  recentFiles(): Promise<RecentFile[]>;
  clearRecentFiles(): Promise<void>;
  openExternal(url: string): void;
  setTitle(title: string): void;
  setDirty(dirty: boolean): void;
  /** Tell the shell whether a project is open (enables menus) and its file path, if any. */
  setDocument(doc: { open: boolean; path?: string | null }): void;
  nativeEdit(action: NativeEditAction): void;
  onMenuCommand(cb: (cmd: AppCommand) => void): () => void;
  /** Files opened from the OS (double click, argv, recent menu). Pending ones are delivered at once. */
  onOpenFile(cb: (file: OpenedFileDto) => void): () => void;
  /** Sign-in callbacks received on prototyle://auth/callback. */
  onAuthCode(cb: (result: AuthCallback) => void): () => void;
  openPreview(project: unknown, pageId: string | null): Promise<void>;
  onPreviewProject(cb: (payload: PreviewProjectPayload) => void): () => void;
  getSettings(): Promise<DesktopSettings>;
  setSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>;
  onSettingsChanged(cb: (s: DesktopSettings) => void): () => void;
  getTokens(): Promise<StoredTokens | null>;
  /** Returns true when the tokens are persisted (encrypted); false when kept in memory only. */
  setTokens(tokens: StoredTokens | null): Promise<boolean>;
}
