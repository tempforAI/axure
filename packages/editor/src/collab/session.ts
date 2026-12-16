/**
 * Real-time co-editing and comments for cloud projects.
 * Local changes are sent as WirePatches; incoming patches are applied without touching the
 * undo stack; a rejected operation reloads the project from the server.
 */
import { planHas, type ApiError, type ClientMessage, type ServerMessage, type WirePatch } from '@prototyle/api';
import { newId, type Id, type Patch } from '@prototyle/core';
import type { EditorEnv } from '../context';
import { t } from '../i18n';
import { setCollabPersists, updateWindowTitle } from '../persistence';
import { applyRemote, markSaved, onDocChange, replaceProject, toast, useDocStore, useSelection, useViewport } from '../store';
import { removeComment, resetCollab, upsertComment, useCollab } from './store';

let active: { projectId: Id; env: EditorEnv; stop: () => void } | null = null;
let presenceTimer: ReturnType<typeof setTimeout> | null = null;
let lastPresenceAt = 0;
let cursor: { x: number; y: number } | null = null;
const pending = new Map<string, number>();

export function toWire(patches: Patch[]): WirePatch[] {
  return patches.map((p) => ({ op: p.op, path: p.path.slice(), ...(p.op === 'remove' ? {} : { value: p.value }) }));
}

export function fromWire(patches: WirePatch[]): Patch[] {
  return patches.map((p) => ({ op: p.op, path: p.path.slice(), ...(p.op === 'remove' ? {} : { value: p.value }) }) as Patch);
}

export function collabActive(): boolean {
  return !!active && useCollab.getState().joined;
}

function send(m: ClientMessage): void {
  active?.env.cloud?.realtime?.send(m);
}

/** Report the cursor position in diagram coordinates (throttled to ~10/s). */
export function reportCursor(p: { x: number; y: number } | null): void {
  cursor = p;
  schedulePresence();
}

function schedulePresence(): void {
  if (!active || !useCollab.getState().joined) return;
  if (presenceTimer) return;
  const wait = Math.max(0, 100 - (Date.now() - lastPresenceAt));
  presenceTimer = setTimeout(() => {
    presenceTimer = null;
    lastPresenceAt = Date.now();
    const ref = useViewport.getState().diagram;
    send({
      type: 'presence',
      projectId: active!.projectId,
      presence: { pageId: ref?.kind === 'page' ? ref.id : null, cursor, selection: useSelection.getState().ids },
    });
  }, wait);
}

async function reload(reason: string): Promise<void> {
  if (!active) return;
  const { env, projectId } = active;
  try {
    const loaded = await env.storage.loadProject(projectId);
    replaceProject(loaded.project, { revision: loaded.revision });
    pending.clear();
    toast(reason, 'info');
    if (active) send({ type: 'join', projectId, revision: loaded.revision ?? 0 });
  } catch (err) {
    toast(t('Could not reload the project: {error}', { error: (err as Error).message }), 'error');
  }
}

function onMessage(m: ServerMessage): void {
  if (!active) return;
  if ('projectId' in m && m.projectId !== active.projectId) return;
  const st = useCollab.getState();
  switch (m.type) {
    case 'joined': {
      useCollab.setState({ joined: true, clientId: m.clientId, peers: m.peers.filter((p) => p.clientId !== m.clientId) });
      setCollabPersists(true);
      if ('project' in m.catchUp) replaceProject(m.catchUp.project, { revision: m.revision });
      else {
        if (m.catchUp.patches.length) applyRemote(fromWire(m.catchUp.patches));
        useDocStore.setState({ revision: m.revision });
      }
      // Unsaved local edits made before joining are pushed as one operation.
      if (useDocStore.getState().dirty) void import('../persistence').then((p) => p.saveNow({ force: true }));
      schedulePresence();
      break;
    }
    case 'patch': {
      if (m.fromClientId === st.clientId) break;
      applyRemote(fromWire(m.patches));
      useDocStore.setState({ revision: m.revision });
      break;
    }
    case 'ack': {
      pending.delete(m.opId);
      useDocStore.setState({ revision: m.revision });
      if (!pending.size) {
        markSaved({ revision: m.revision });
        updateWindowTitle();
      }
      break;
    }
    case 'reject': {
      pending.delete(m.opId);
      void reload(t('Your last change conflicted with a collaborator and the project was reloaded.'));
      break;
    }
    case 'presence': {
      if (m.presence.clientId === st.clientId) break;
      useCollab.setState((s) => ({ peers: [...s.peers.filter((p) => p.clientId !== m.presence.clientId), m.presence] }));
      break;
    }
    case 'peer-left':
      useCollab.setState((s) => ({ peers: s.peers.filter((p) => p.clientId !== m.clientId) }));
      break;
    case 'comment':
      if (m.action === 'deleted') removeComment(m.comment.id);
      else upsertComment(m.comment);
      break;
    case 'error':
      break;
    default:
      break;
  }
}

/** Start collaboration for the open cloud project. Returns a stop function. */
export function startCollab(env: EditorEnv, projectId: Id): () => void {
  stopCollab();
  resetCollab();
  const cloud = env.cloud;
  if (!cloud || env.storage.kind !== 'cloud') return () => undefined;
  useCollab.setState({ enabled: true });
  void loadComments(env, projectId);
  const rt = cloud.realtime;
  const canRealtime = !!rt && planHas(cloud.workspace.plan, 'realtime');
  const offs: Array<() => void> = [];
  if (rt) {
    // Comment notifications arrive even without co-editing.
    offs.push(rt.on(onMessage));
  }
  if (rt && canRealtime) {
    const join = () => send({ type: 'join', projectId, revision: useDocStore.getState().revision ?? 0 });
    offs.push(
      rt.onStatus((s) => {
        useCollab.setState({ status: s });
        if (s === 'open') join();
        else if (s === 'closed') {
          useCollab.setState({ joined: false, peers: [] });
          setCollabPersists(false);
        }
      }),
    );
    useCollab.setState({ status: 'connecting' });
    offs.push(
      onDocChange((e) => {
        if (!active || !useCollab.getState().joined) return;
        if (e.source !== 'local' && e.source !== 'undo' && e.source !== 'redo') return;
        if (!e.patches.length || useDocStore.getState().readOnly) return;
        const opId = newId();
        pending.set(opId, Date.now());
        useDocStore.setState({ saveStatus: 'saving' });
        send({ type: 'patch', projectId, baseRevision: useDocStore.getState().revision ?? 0, patches: toWire(e.patches), opId });
      }),
    );
    offs.push(useSelection.subscribe(() => schedulePresence()));
    offs.push(useViewport.subscribe((s, p) => s.diagram !== p.diagram && schedulePresence()));
    join();
  }
  const stop = () => {
    for (const o of offs) o();
    if (useCollab.getState().joined) send({ type: 'leave', projectId });
    setCollabPersists(false);
    pending.clear();
    if (presenceTimer) clearTimeout(presenceTimer);
    presenceTimer = null;
    resetCollab();
  };
  active = { projectId, env, stop };
  return stop;
}

export function stopCollab(): void {
  const a = active;
  active = null;
  a?.stop();
}

// ------------------------------------------------------------------- comments

function api() {
  const c = active?.env.cloud;
  if (!c) throw new Error(t('Sign in to comment'));
  return { api: c.api, projectId: active!.projectId, user: c.user };
}

export async function loadComments(env: EditorEnv, projectId: Id): Promise<void> {
  if (!env.cloud) return;
  try {
    const list = await env.cloud.api.comments(projectId);
    useCollab.setState({ comments: list, commentsLoaded: true, commentsError: null });
  } catch (err) {
    const e = err as ApiError;
    useCollab.setState({ commentsLoaded: true, commentsError: e.code === 'plan_feature' ? 'plan' : e.message });
  }
}

async function run<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    const e = err as ApiError;
    if (e?.code === 'plan_feature' || e?.code === 'plan_limit') {
      toast(t('Comments are not available on your current plan.'), 'error');
      useCollab.setState({ commentsError: 'plan' });
    } else toast(e?.message ?? String(err), 'error');
    return null;
  }
}

export async function addComment(input: { pageId: Id; widgetId?: Id | null; x?: number | null; y?: number | null; parentId?: Id | null; body: string }): Promise<boolean> {
  const { api: a, projectId } = api();
  const c = await run(() => a.addComment(projectId, input));
  if (c) {
    upsertComment(c);
    if (!c.parentId) useCollab.setState({ activeThread: c.id });
  }
  return !!c;
}

export async function editComment(id: Id, body: string): Promise<void> {
  const { api: a } = api();
  const c = await run(() => a.updateComment(id, body));
  if (c) upsertComment(c);
}

export async function deleteComment(id: Id): Promise<void> {
  const { api: a } = api();
  const ok = await run(() => a.deleteComment(id));
  if (ok !== null) removeComment(id);
}

export async function resolveComment(id: Id, resolved: boolean): Promise<void> {
  const { api: a } = api();
  const c = await run(() => a.resolveComment(id, resolved));
  if (c) upsertComment(c);
}

export async function reactComment(id: Id, emoji: string): Promise<void> {
  const { api: a } = api();
  const c = await run(() => a.reactComment(id, emoji));
  if (c) upsertComment(c);
}

export async function searchMentions(q: string): Promise<Array<{ userId: Id; name: string; email: string | null; avatarUrl: string | null }>> {
  try {
    const { api: a, projectId } = api();
    return (await a.mentionable(projectId, q)) as Array<{ userId: Id; name: string; email: string | null; avatarUrl: string | null }>;
  } catch {
    return [];
  }
}

export function currentUserId(): Id | null {
  return active?.env.cloud?.user.id ?? null;
}
