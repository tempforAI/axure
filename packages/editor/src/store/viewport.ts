import { create } from 'zustand';
import type { ContainerKey, DiagramRef, Id } from '@prototyle/core';
import { setDiagramRefProvider } from './document';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
export const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4];

export interface ViewportState {
  diagram: DiagramRef | null;
  /** Container being edited: root, an entered group, a panel state or a repeater item. */
  container: ContainerKey;
  zoom: number;
  /** Screen position (canvas px) of the diagram origin. */
  panX: number;
  panY: number;
  /** Current adaptive view (null = base). */
  viewId: Id | null;
  canvasWidth: number;
  canvasHeight: number;
  /** Recently opened diagrams for back navigation (e.g. leaving a master). */
  backStack: DiagramRef[];
}

export const RULER = 20;

export const useViewport = create<ViewportState>(() => ({
  diagram: null,
  container: { kind: 'root' },
  zoom: 1,
  panX: 40,
  panY: 40,
  viewId: null,
  canvasWidth: 800,
  canvasHeight: 600,
  backStack: [],
}));

setDiagramRefProvider(() => useViewport.getState().diagram);

export function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(z * 1000) / 1000));
}

/** Set zoom keeping the diagram point under a screen point (canvas coordinates) fixed. */
export function setZoom(z: number, around?: { x: number; y: number }): void {
  const s = useViewport.getState();
  const zoom = clampZoom(z);
  const cx = around?.x ?? s.canvasWidth / 2;
  const cy = around?.y ?? s.canvasHeight / 2;
  const dx = (cx - s.panX) / s.zoom;
  const dy = (cy - s.panY) / s.zoom;
  useViewport.setState({ zoom, panX: Math.round(cx - dx * zoom), panY: Math.round(cy - dy * zoom) });
}

export function zoomStep(dir: 1 | -1): void {
  const z = useViewport.getState().zoom;
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 0.001) ?? MAX_ZOOM : [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001) ?? MIN_ZOOM;
  setZoom(next);
}

export function panBy(dx: number, dy: number): void {
  useViewport.setState((s) => ({ panX: s.panX + dx, panY: s.panY + dy }));
}

/** Fit a diagram-space rectangle into the canvas. */
export function zoomToRect(r: { x: number; y: number; width: number; height: number }, maxZoom = 1): void {
  const s = useViewport.getState();
  const pad = 48;
  const zoom = clampZoom(Math.min(maxZoom, (s.canvasWidth - pad * 2) / Math.max(1, r.width), (s.canvasHeight - pad * 2) / Math.max(1, r.height)));
  useViewport.setState({ zoom, panX: Math.round((s.canvasWidth - r.width * zoom) / 2 - r.x * zoom), panY: Math.round((s.canvasHeight - r.height * zoom) / 2 - r.y * zoom) });
}

export function openDiagramRef(ref: DiagramRef, opts: { keepBack?: boolean } = {}): void {
  const s = useViewport.getState();
  if (s.diagram && s.diagram.kind === ref.kind && s.diagram.id === ref.id) {
    if (s.container.kind !== 'root') useViewport.setState({ container: { kind: 'root' } });
    return;
  }
  const backStack = opts.keepBack && s.diagram ? [...s.backStack.slice(-9), s.diagram] : s.backStack;
  useViewport.setState({ diagram: ref, container: { kind: 'root' }, panX: 40, panY: 40, backStack });
}

export function toScreen(p: { x: number; y: number }): { x: number; y: number } {
  const s = useViewport.getState();
  return { x: p.x * s.zoom + s.panX, y: p.y * s.zoom + s.panY };
}

export function toDiagram(p: { x: number; y: number }): { x: number; y: number } {
  const s = useViewport.getState();
  return { x: (p.x - s.panX) / s.zoom, y: (p.y - s.panY) / s.zoom };
}
