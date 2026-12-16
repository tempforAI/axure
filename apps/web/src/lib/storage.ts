import { createLocalStorageAdapter, type StorageAdapter } from '@prototyle/editor/storage';

let local: StorageAdapter | null = null;

/** The browser (IndexedDB) project store, shared by the dashboard and the editor. */
export function localStorageAdapter(): StorageAdapter {
  local ??= createLocalStorageAdapter();
  return local;
}

/** Thumbnails come from storage/the server; only render image data URLs and http(s) images. */
export function safeThumbnail(src: string | null | undefined): string | null {
  if (!src) return null;
  if (/^data:image\/(png|jpe?g|webp|gif|svg\+xml);/i.test(src)) return src;
  if (/^https?:\/\//i.test(src)) return src;
  return null;
}
