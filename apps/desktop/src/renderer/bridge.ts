import type { Project } from '@prototyle/core';
import type { OpenedFile, PlatformBridge } from '../shared/editor-contract';
import type { DesktopApi } from '../shared/desktop-api';
import type { CommandRouter } from './commands';
import type { FileSession } from './file-session';

export interface DesktopBridgeHooks {
  onDirty?(dirty: boolean): void;
}

/** URL of the standalone player bundled next to index.html (see vite.config.ts). */
export function playerBundleUrl(): string {
  return new URL('prototyle-player.js', document.baseURI).href;
}

/** PlatformBridge for the editor running inside the desktop shell. */
export function createDesktopPlatform(desktop: DesktopApi, router: CommandRouter, session: FileSession, hooks: DesktopBridgeHooks = {}): PlatformBridge {
  return {
    kind: 'desktop',
    os: desktop.platform,
    async openFile(): Promise<OpenedFile | null> {
      const file = await desktop.openFile();
      if (file) session.setPath(file.path);
      return file;
    },
    async saveFile(content, opts) {
      const path = await session.write(content, { path: opts.path ?? null, suggestedName: opts.suggestedName, saveAs: opts.saveAs });
      return path ? { path } : null;
    },
    async exportFile(blob: Blob, suggestedName: string) {
      await desktop.exportFile(await blob.arrayBuffer(), suggestedName);
    },
    openExternal(url: string) {
      desktop.openExternal(url);
    },
    openPreview(project: Project, pageId: string | null) {
      void desktop.openPreview(project, pageId);
    },
    setTitle(title: string) {
      desktop.setTitle(title);
    },
    setDirty(dirty: boolean) {
      desktop.setDirty(dirty);
      hooks.onDirty?.(dirty);
    },
    onMenuCommand(cb) {
      return router.subscribeEditor(cb);
    },
    recentFiles() {
      return desktop.recentFiles();
    },
    playerBundleUrl: playerBundleUrl(),
  };
}
