/**
 * Clipboard: our own JSON format (`prototyle/widgets`) on the system clipboard when
 * available, with an in-memory fallback. Masters and assets referenced by the copied
 * widgets travel along so pasting into another project keeps instances and images working.
 */
import type { Asset, ClipboardData, Id, Master, Project } from '@prototyle/core';

export interface EditorClipboardData extends ClipboardData {
  masters?: Record<Id, Master>;
  assets?: Record<Id, Asset>;
  /** Diagram the widgets were copied from (paste in place vs. offset). */
  sourceDiagramId?: Id;
  sourceProjectId?: Id;
}

let memory: EditorClipboardData | null = null;
let pasteCount = 0;

export function setMemoryClipboard(data: EditorClipboardData | null): void {
  memory = data;
  pasteCount = 0;
}

export function getMemoryClipboard(): EditorClipboardData | null {
  return memory;
}

export function nextPasteOffset(): number {
  pasteCount += 1;
  return pasteCount;
}

export function serializeClipboard(data: EditorClipboardData): string {
  return JSON.stringify(data);
}

/** Parse clipboard text; returns null unless it is our widget format. */
export function parseClipboardText(text: string | null | undefined): EditorClipboardData | null {
  if (!text || text.length < 20 || text[0] !== '{') return null;
  try {
    const data = JSON.parse(text) as Partial<EditorClipboardData>;
    if (data && data.format === 'prototyle/widgets' && data.widgets && Array.isArray(data.rootIds) && data.origin) return data as EditorClipboardData;
  } catch {
    /* not ours */
  }
  return null;
}

/** Collect masters (recursively) and assets used by copied widgets. */
export function attachDependencies(project: Project, data: ClipboardData): EditorClipboardData {
  const masters: Record<Id, Master> = {};
  const assets: Record<Id, Asset> = {};
  const scanAssets = (json: string) => {
    for (const m of json.matchAll(/asset:([A-Za-z0-9_-]+)/g)) {
      const a = project.assets[m[1]!];
      if (a) assets[a.id] = a;
    }
  };
  const visitMaster = (id: Id) => {
    if (masters[id]) return;
    const m = project.masters[id];
    if (!m) return;
    masters[id] = m;
    for (const w of Object.values(m.widgets)) if (w.type === 'masterInstance' && w.props.masterId) visitMaster(w.props.masterId);
  };
  for (const w of Object.values(data.widgets)) if (w.type === 'masterInstance' && w.props.masterId) visitMaster(w.props.masterId);
  scanAssets(JSON.stringify(data.widgets));
  for (const m of Object.values(masters)) scanAssets(JSON.stringify(m.widgets));
  return { ...data, masters: Object.keys(masters).length ? masters : undefined, assets: Object.keys(assets).length ? assets : undefined, sourceProjectId: project.id };
}

export async function writeSystemClipboard(data: EditorClipboardData): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(serializeClipboard(data));
      return true;
    }
  } catch {
    /* permission denied: memory only */
  }
  return false;
}

export interface ClipboardRead {
  data: EditorClipboardData | null;
  text: string | null;
  images: Blob[];
}

/** Read the system clipboard (async API); falls back to the in-memory copy. */
export async function readSystemClipboard(): Promise<ClipboardRead> {
  const out: ClipboardRead = { data: null, text: null, images: [] };
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav?.clipboard?.read) {
      const items = await nav.clipboard.read();
      for (const item of items) {
        for (const type of item.types) {
          if (type.startsWith('image/')) out.images.push(await item.getType(type));
          else if (type === 'text/plain' && out.text === null) out.text = await (await item.getType(type)).text();
        }
      }
    } else if (nav?.clipboard?.readText) out.text = await nav.clipboard.readText();
  } catch {
    /* no permission */
  }
  out.data = parseClipboardText(out.text) ?? (out.text === null && !out.images.length ? memory : null);
  if (out.data) out.text = null;
  return out;
}

/** Read a DOM paste event (synchronous clipboardData). HTML is ignored on purpose. */
export function readPasteEvent(e: ClipboardEvent): ClipboardRead {
  const out: ClipboardRead = { data: null, text: null, images: [] };
  const cd = e.clipboardData;
  if (!cd) return { ...out, data: memory };
  for (const item of Array.from(cd.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) out.images.push(f);
    }
  }
  const text = cd.getData('text/plain');
  out.data = parseClipboardText(text);
  if (!out.data && text) out.text = text;
  if (!out.data && !out.text && !out.images.length) out.data = memory;
  return out;
}
