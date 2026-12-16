import type { NativeEditAction, SaveFileRequest } from '../shared/ipc';

export const MAX_PROJECT_BYTES = 512 * 1024 * 1024;
export const MAX_EXPORT_BYTES = 1024 * 1024 * 1024;

export function isString(v: unknown, max = 4096): v is string {
  return typeof v === 'string' && v.length <= max;
}

export function parseSaveRequest(v: unknown): SaveFileRequest | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.content !== 'string' || o.content.length > MAX_PROJECT_BYTES) return null;
  if (o.path !== undefined && o.path !== null && !isString(o.path)) return null;
  if (!isString(o.suggestedName, 1000)) return null;
  return {
    content: o.content,
    path: typeof o.path === 'string' ? o.path : undefined,
    suggestedName: o.suggestedName,
    saveAs: o.saveAs === true,
  };
}

/** Exports arrive as ArrayBuffer / typed arrays over structured clone. */
export function toExportBytes(v: unknown): Uint8Array | null {
  let bytes: Uint8Array | null = null;
  if (v instanceof ArrayBuffer) bytes = new Uint8Array(v);
  else if (ArrayBuffer.isView(v)) bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (!bytes || bytes.byteLength > MAX_EXPORT_BYTES) return null;
  return bytes;
}

export interface PreviewPayload {
  project: Record<string, unknown>;
  pageId: string | null;
}

/** The preview gets a project object (opaque to main) and an optional start page id. */
export function parsePreviewPayload(v: unknown): PreviewPayload | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const project = o.project;
  if (!project || typeof project !== 'object' || Array.isArray(project)) return null;
  const pages = (project as Record<string, unknown>).pages;
  if (!pages || typeof pages !== 'object') return null;
  const pageId = o.pageId;
  if (pageId !== null && pageId !== undefined && !isString(pageId, 200)) return null;
  return { project: project as Record<string, unknown>, pageId: typeof pageId === 'string' ? pageId : null };
}

const NATIVE: NativeEditAction[] = ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'delete'];
export function isNativeEdit(v: unknown): v is NativeEditAction {
  return NATIVE.includes(v as NativeEditAction);
}

/** Title shown in the window chrome: printable, bounded. */
export function cleanTitle(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300);
}
