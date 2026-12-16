import type { Diagram, Project, Style, Widget } from '@prototyle/core';

export type RenderMode = 'editor' | 'player' | 'export';

export interface RenderContext {
  project: Project;
  diagram: Diagram;
  mode: RenderMode;
  /** Resolved text of a widget (defaults to `w.text`). */
  text?: (w: Widget) => string;
  /** Maps an image/media source to a URL (asset ids are resolved from `project.assets` otherwise). */
  assetUrl?: (src: string) => string;
  viewId?: string | null;
  /** Final style of a widget (defaults to the style library + widget style). The player passes interaction-state styles here. */
  style?: (w: Widget) => Style;
  /**
   * Absolute rectangle of a widget in diagram coordinates. Used by connectors to follow attached
   * widgets; defaults to core `absoluteRect` on `diagram`.
   */
  rectOf?: (id: string) => { x: number; y: number; width: number; height: number } | null;
}

/** Detail of the `pty-change` CustomEvent dispatched by interactive widget content in player mode. */
export type ContentChange =
  | { kind: 'tab'; index: number }
  | { kind: 'option'; value: string; selected: boolean }
  | { kind: 'tree'; nodeId: string }
  | { kind: 'treeSelect'; nodeId: string }
  | { kind: 'menu'; itemId: string; text: string }
  | { kind: 'slider'; value: number };

export const CHANGE_EVENT = 'pty-change';
