/** Storage helpers without the editor UI, so hosts can use them without loading the editor bundle. */
export { createLocalStorageAdapter } from './local';
export { createCloudStorageAdapter, RevisionConflictError } from './cloud';
export { createMemoryStorageAdapter } from './memory';
export { exportProjectFile, importProjectFile } from './file';
export type { LoadedProject, ProjectListItem, SaveMeta, SaveResult, StorageAdapter, VersionItem, PlatformBridge, CloudContext } from '../platform';
