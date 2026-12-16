/**
 * Type-only view of the editor's host contract (packages/editor/src/platform.ts). Imported by path
 * because the editor package only exports its public entry; nothing here exists at runtime.
 */
export type {
  MenuCommand,
  PlatformBridge,
  StorageAdapter,
  ProjectListItem,
  LoadedProject,
  SaveMeta,
  SaveResult,
  VersionItem,
  OpenedFile,
  CloudContext,
  EditorProps,
} from '../../../../packages/editor/src/platform';
