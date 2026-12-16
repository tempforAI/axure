/** Collaboration state: realtime connection, peers (presence) and comments. */
import { create } from 'zustand';
import type { Comment, Presence } from '@prototyle/api';
import type { Id } from '@prototyle/core';

export type CollabStatus = 'off' | 'connecting' | 'open' | 'closed';

export interface CommentComposer {
  pageId: Id;
  widgetId: Id | null;
  x: number;
  y: number;
}

export interface CollabState {
  status: CollabStatus;
  /** Realtime co-editing is active (plan allows it and the socket joined the project room). */
  joined: boolean;
  clientId: string | null;
  peers: Presence[];
  comments: Comment[];
  commentsLoaded: boolean;
  commentsError: string | null;
  activeThread: Id | null;
  composer: CommentComposer | null;
  showResolved: boolean;
  /** Comments are available (cloud project). */
  enabled: boolean;
}

export const useCollab = create<CollabState>(() => ({
  status: 'off',
  joined: false,
  clientId: null,
  peers: [],
  comments: [],
  commentsLoaded: false,
  commentsError: null,
  activeThread: null,
  composer: null,
  showResolved: false,
  enabled: false,
}));

export function resetCollab(): void {
  useCollab.setState({ status: 'off', joined: false, clientId: null, peers: [], comments: [], commentsLoaded: false, commentsError: null, activeThread: null, composer: null, enabled: false });
}

export function upsertComment(c: Comment): void {
  useCollab.setState((s) => {
    const i = s.comments.findIndex((x) => x.id === c.id);
    const comments = s.comments.slice();
    if (i >= 0) comments[i] = c;
    else comments.push(c);
    return { comments };
  });
}

export function removeComment(id: Id): void {
  useCollab.setState((s) => ({ comments: s.comments.filter((c) => c.id !== id && c.parentId !== id), activeThread: s.activeThread === id ? null : s.activeThread }));
}

export function threadsForPage(comments: Comment[], pageId: Id | null, showResolved: boolean): Comment[] {
  return comments
    .filter((c) => !c.parentId && (pageId === null || c.pageId === pageId) && (showResolved || !c.resolved))
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || a.createdAt.localeCompare(b.createdAt));
}

export function repliesOf(comments: Comment[], id: Id): Comment[] {
  return comments.filter((c) => c.parentId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Stable color for a user without presence color. */
export function colorFor(id: string): string {
  const palette = ['#3370ff', '#f54a45', '#00b42a', '#ff7d00', '#d136d1', '#14c9c9', '#7b61ff', '#e8a400'];
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return palette[Math.abs(h) % palette.length]!;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}
