import { createContext, useContext } from 'react';
import type { CloudContext, PlatformBridge, StorageAdapter } from './platform';

export interface EditorEnv {
  storage: StorageAdapter;
  platform: PlatformBridge;
  cloud: CloudContext | null;
  onExit?(): void;
}

export const EditorEnvContext = createContext<EditorEnv | null>(null);

/** Host services (storage, platform bridge, cloud) of the running editor. */
export function useEnv(): EditorEnv {
  const env = useContext(EditorEnvContext);
  if (!env) throw new Error('EditorEnvContext missing');
  return env;
}

/** Module-level reference used by non-React code (commands, autosave). */
let currentEnv: EditorEnv | null = null;
export function setEnv(env: EditorEnv | null): void {
  currentEnv = env;
}
export function getEnv(): EditorEnv {
  if (!currentEnv) throw new Error('Editor not mounted');
  return currentEnv;
}
export function maybeEnv(): EditorEnv | null {
  return currentEnv;
}
