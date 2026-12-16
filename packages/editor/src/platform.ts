/**
 * Contracts between the editor and its hosts (web app, desktop app).
 * The editor never talks to the file system or the network directly: hosts pass a
 * StorageAdapter (where projects live) and a PlatformBridge (OS integration).
 */
import type { Id, Project } from '@prototyle/core';
import type { ApiClient, Comment, Presence, RealtimeClient, Role, User, Workspace } from '@prototyle/api';

export interface ProjectListItem {
  id: Id;
  name: string;
  updatedAt: string;
  thumbnail?: string | null;
  /** 'local' = browser/IndexedDB or a file on disk, 'cloud' = server. */
  location: 'local' | 'cloud' | 'file';
  /** Absolute path for desktop files. */
  path?: string;
  workspaceId?: Id;
  revision?: number;
}

export interface VersionItem {
  id: Id;
  label: string;
  createdAt: string;
  auto: boolean;
  authorName?: string | null;
}

export interface LoadedProject {
  project: Project;
  /** Server revision for cloud projects. */
  revision?: number;
  /** Caller's role; editors below 'editor' open read-only. */
  role?: Role;
  path?: string;
}

export interface SaveMeta {
  /** Revision the editor started from (cloud). */
  baseRevision?: number;
  thumbnail?: string | null;
  /** Target path for desktop files (Save As). */
  path?: string;
}

export interface SaveResult {
  revision?: number;
  path?: string;
  savedAt: string;
}

export interface StorageAdapter {
  kind: 'local' | 'cloud' | 'file';
  label: string;
  listProjects(): Promise<ProjectListItem[]>;
  loadProject(id: Id): Promise<LoadedProject>;
  /** Create a new project in this storage and return its id. */
  createProject(project: Project): Promise<ProjectListItem>;
  saveProject(project: Project, meta: SaveMeta): Promise<SaveResult>;
  deleteProject(id: Id): Promise<void>;
  renameProject?(id: Id, name: string): Promise<void>;
  listVersions?(id: Id): Promise<VersionItem[]>;
  createVersion?(id: Id, label: string, project: Project): Promise<VersionItem>;
  loadVersion?(id: Id, versionId: Id): Promise<Project>;
}

export type MenuCommand =
  | 'file.new'
  | 'file.open'
  | 'file.save'
  | 'file.saveAs'
  | 'file.import'
  | 'file.exportHtml'
  | 'file.exportImage'
  | 'file.exportPdf'
  | 'file.exportSpec'
  | 'file.close'
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.cut'
  | 'edit.copy'
  | 'edit.paste'
  | 'edit.duplicate'
  | 'edit.delete'
  | 'edit.selectAll'
  | 'edit.find'
  | 'view.zoomIn'
  | 'view.zoomOut'
  | 'view.zoomFit'
  | 'view.zoom100'
  | 'view.toggleGrid'
  | 'view.toggleRulers'
  | 'view.toggleLeftPanels'
  | 'view.toggleRightPanels'
  | 'arrange.group'
  | 'arrange.ungroup'
  | 'arrange.bringToFront'
  | 'arrange.sendToBack'
  | 'arrange.bringForward'
  | 'arrange.sendBackward'
  | 'project.adaptiveViews'
  | 'project.variables'
  | 'project.styles'
  | 'project.noteFields'
  | 'project.settings'
  | 'publish.preview'
  | 'publish.share'
  | 'publish.versions'
  | 'help.shortcuts'
  | 'help.about';

export interface OpenedFile {
  path: string;
  name: string;
  content: string;
}

export interface PlatformBridge {
  kind: 'web' | 'desktop';
  os?: 'windows' | 'mac' | 'linux' | 'web';
  /** Desktop: show the OS open dialog for .prototyle files. */
  openFile?(): Promise<OpenedFile | null>;
  /** Desktop: write a project file; returns the chosen path or null if cancelled. */
  saveFile?(content: string, opts: { path?: string; suggestedName: string; saveAs?: boolean }): Promise<{ path: string } | null>;
  /** Save an exported blob (download on web, save dialog on desktop). */
  exportFile(blob: Blob, suggestedName: string): Promise<void>;
  openExternal(url: string): void;
  /** Open the interactive preview. Web opens a new tab; desktop a new window. */
  openPreview?(project: Project, pageId: Id | null): void;
  setTitle(title: string): void;
  setDirty?(dirty: boolean): void;
  /** Native menus (desktop) send commands here. Returns an unsubscribe function. */
  onMenuCommand?(cb: (cmd: MenuCommand) => void): () => void;
  recentFiles?(): Promise<Array<{ path: string; name: string; openedAt: string }>>;
  /** URL of the standalone player bundle used by HTML export. */
  playerBundleUrl?: string;
}

/** Cloud features available when the user is signed in. Null in offline/local mode. */
export interface CloudContext {
  api: ApiClient;
  realtime: RealtimeClient | null;
  user: User;
  workspace: Workspace;
  /** Open the host's sign-in / upgrade / billing screens. */
  navigate(to: 'login' | 'billing' | 'dashboard' | 'settings'): void;
}

export interface CommentsContext {
  comments: Comment[];
  peers: Presence[];
}

export interface EditorProps {
  storage: StorageAdapter;
  platform: PlatformBridge;
  /** Project to open from storage. */
  projectId?: Id;
  /** Or an in-memory project (desktop file open). */
  initialProject?: LoadedProject;
  cloud?: CloudContext | null;
  locale?: 'zh-CN' | 'en';
  /** Called when the user closes the project (back to dashboard / start screen). */
  onExit?(): void;
}
