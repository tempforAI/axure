/** High-frequency canvas state during drags (kept out of the document until commit). */
import { create } from 'zustand';
import type { Id, SnapGuideLine } from '@prototyle/core';
import type { Rect } from './helpers';

export interface TransientState {
  /** Widgets being moved and the current offset (diagram units). */
  moveIds: ReadonlySet<Id>;
  dx: number;
  dy: number;
  /** Live rects/rotations of widgets being resized or rotated. */
  rects: Record<Id, Rect & { rotation?: number }>;
  snapLines: SnapGuideLine[];
  /** Marquee in diagram coordinates. */
  marquee: Rect | null;
  /** Rectangle drawn with an insert tool. */
  drawRect: Rect | null;
  /** Guide being dragged out of a ruler. */
  guide: { axis: 'x' | 'y'; position: number; global: boolean } | null;
  /** Spacing measurements (distance labels while moving). */
  measures: Array<{ x1: number; y1: number; x2: number; y2: number; label: string }>;
  /** Connector being drawn: start and current point in diagram coordinates. */
  connector: { from: { x: number; y: number }; to: { x: number; y: number }; targetId: Id | null } | null;
}

const EMPTY = new Set<Id>();

export const useTransient = create<TransientState>(() => ({
  moveIds: EMPTY,
  dx: 0,
  dy: 0,
  rects: {},
  snapLines: [],
  marquee: null,
  drawRect: null,
  guide: null,
  measures: [],
  connector: null,
}));

export function resetTransient(): void {
  useTransient.setState({ moveIds: EMPTY, dx: 0, dy: 0, rects: {}, snapLines: [], marquee: null, drawRect: null, guide: null, measures: [], connector: null });
}
