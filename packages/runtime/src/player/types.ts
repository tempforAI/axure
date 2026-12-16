import type { Diagram, InteractionStyleKind, Widget } from '@prototyle/core';
import type { RepeaterRow, RepeaterState } from '../render/repeater';

/** Lookup scope for widget ids: a diagram (page or master instance) or a repeater item. */
export interface Scope {
  byId: Map<string, RtWidget>;
  parent: Scope | null;
  /** Master instance that owns this scope, if any. */
  instance: RtWidget | null;
  item: ItemRef | null;
  diagram: Diagram;
}

export interface ItemRef {
  repeater: RtWidget;
  row: RepeaterRow;
  /** 0-based index among the rendered items. */
  index: number;
  total: number;
}

export type ParentKind = 'root' | 'group' | 'state' | 'item' | 'master';

export interface RepeaterRuntime {
  state: RepeaterState;
  host: HTMLElement;
  items: Array<{ el: HTMLElement; scope: Scope; rts: RtWidget[] }>;
  /** Rows after filtering and sorting (all pages). */
  filtered: RepeaterRow[];
}

/** A live widget in the player. */
export interface RtWidget {
  key: string;
  /** Widget as stored in the diagram. */
  src: Widget;
  /** Live state (deep copy of the widget resolved for the active adaptive view). */
  w: Widget;
  diagram: Diagram;
  scope: Scope;
  parent: RtWidget | null;
  parentKind: ParentKind;
  children: RtWidget[];
  el: HTMLElement;
  content: HTMLElement | null;
  item: ItemRef | null;
  instance: RtWidget | null;
  hover: boolean;
  down: boolean;
  focused: boolean;
  error: boolean;
  /** Properties changed at runtime (kept when the adaptive view changes). */
  mods: Set<string>;
  // dynamic panel
  stateEls?: Map<string, HTMLElement>;
  activeState?: string;
  panelTimer?: ReturnType<typeof setInterval>;
  lastScrollTop?: number;
  // repeater
  rep?: RepeaterRuntime;
  // master instance
  instanceScope?: Scope;
  pinned?: boolean;
  removed?: boolean;
}

export const STYLE_STATE_ORDER: InteractionStyleKind[] = ['mouseOver', 'mouseDown', 'selected', 'focused', 'error', 'disabled'];

export interface DragInfo {
  dragX: number;
  dragY: number;
  totalX: number;
  totalY: number;
  time: number;
}

/** Execution context of an event's actions. */
export interface Exec {
  thisRt: RtWidget | null;
  scope: Scope;
  item: ItemRef | null;
  target?: RtWidget | null;
  event?: Event;
  drag?: DragInfo;
  token: number;
  /** Explicit Item object (repeater rule evaluation). */
  itemOverride?: import('@prototyle/core').ExprObject;
  repeaterOverride?: RtWidget;
  depth: number;
}
