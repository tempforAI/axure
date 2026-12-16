import type { Project } from '@prototyle/core';

/**
 * Hands a project from the editor tab to a preview tab (#/preview/<key>).
 * The payload goes into sessionStorage (copied into the new tab because it is opened with an opener)
 * and is also served over a BroadcastChannel, which covers tabs opened without sessionStorage access
 * and refreshes the preview when the editor previews again.
 */
export interface PreviewPayload {
  project: Project;
  pageId: string | null;
  at: number;
}

const CHANNEL = 'prototyle-preview';
const PREFIX = 'prototyle.preview.';
const payloads = new Map<string, PreviewPayload>();
let channel: BroadcastChannel | null = null;

type Msg = { type: 'request'; key: string } | { type: 'payload'; key: string; payload: PreviewPayload };

function getChannel(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent<Msg>) => {
    const m = e.data;
    if (m?.type === 'request' && payloads.has(m.key)) channel!.postMessage({ type: 'payload', key: m.key, payload: payloads.get(m.key)! } satisfies Msg);
  };
  return channel;
}

function keyFor(project: Project): string {
  return `${project.id}`.replace(/[^\w-]/g, '').slice(0, 40) || Math.random().toString(36).slice(2);
}

export function storePreview(project: Project, pageId: string | null): string {
  const key = keyFor(project);
  const payload: PreviewPayload = { project, pageId, at: Date.now() };
  payloads.set(key, payload);
  try {
    sessionStorage.setItem(PREFIX + key, JSON.stringify(payload));
  } catch {
    /* quota exceeded: the BroadcastChannel still delivers it */
  }
  getChannel()?.postMessage({ type: 'payload', key, payload } satisfies Msg);
  return key;
}

export function openPreviewTab(project: Project, pageId: string | null): void {
  const key = storePreview(project, pageId);
  const url = `${window.location.pathname}${window.location.search}#/preview/${encodeURIComponent(key)}${pageId ? `?page=${encodeURIComponent(pageId)}` : ''}`;
  // Named target: previewing again reuses the same tab.
  const w = window.open(url, `prototyle-preview-${key}`);
  w?.focus();
}

/** In the preview tab: read the payload and keep listening for newer versions. */
export function receivePreview(key: string, onPayload: (p: PreviewPayload) => void, timeoutMs = 4000): () => void {
  let latest = 0;
  const deliver = (p: PreviewPayload) => {
    if (p.at <= latest) return;
    latest = p.at;
    onPayload(p);
  };
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    if (raw) deliver(JSON.parse(raw) as PreviewPayload);
  } catch {
    /* ignore */
  }
  let ch: BroadcastChannel | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    ch = new BroadcastChannel(CHANNEL);
    ch.onmessage = (e: MessageEvent<Msg>) => {
      if (e.data?.type === 'payload' && e.data.key === key) {
        try {
          sessionStorage.setItem(PREFIX + key, JSON.stringify(e.data.payload));
        } catch {
          /* ignore */
        }
        deliver(e.data.payload);
      }
    };
    ch.postMessage({ type: 'request', key } satisfies Msg);
  }
  if (!latest) {
    timer = setTimeout(() => {
      if (!latest) onPayload({ project: null as unknown as Project, pageId: null, at: -1 });
    }, timeoutMs);
  }
  return () => {
    ch?.close();
    if (timer) clearTimeout(timer);
  };
}
