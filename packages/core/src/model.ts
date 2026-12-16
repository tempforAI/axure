/**
 * Prototyle document model.
 *
 * The model is normalized: every diagram (a page or a master) keeps its widgets in a
 * record keyed by id plus ordered id lists. Editing a widget therefore produces patches
 * whose paths name ids rather than array indices, which keeps undo/redo and real-time
 * collaboration patches stable under concurrent edits.
 */

export const SCHEMA_VERSION = 1;

export type Id = string;

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

export type FillType = 'solid' | 'linear' | 'radial' | 'none';

export interface GradientStop {
  offset: number; // 0..1
  color: string;
}

export interface Fill {
  type: FillType;
  color?: string;
  stops?: GradientStop[];
  angle?: number; // degrees for linear gradients
  image?: string; // data URL or asset id
  imageFit?: 'fill' | 'fit' | 'stretch' | 'tile' | 'none';
}

export interface Border {
  width: number;
  color: string;
  style: 'solid' | 'dashed' | 'dotted' | 'none';
  /** Which sides show the border. Defaults to all four. */
  sides?: { top: boolean; right: boolean; bottom: boolean; left: boolean };
}

export interface Shadow {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
  inset?: boolean;
}

export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  lineHeight?: number; // px; undefined = auto
  letterSpacing?: number;
  align: 'left' | 'center' | 'right' | 'justify';
  verticalAlign: 'top' | 'middle' | 'bottom';
  textShadow?: Shadow;
  bulleted?: boolean;
}

export interface Style {
  fill: Fill;
  border: Border;
  cornerRadius: number;
  /** Per-corner radius override [tl, tr, br, bl]. */
  corners?: [number, number, number, number];
  opacity: number; // 0..1
  shadow?: Shadow;
  innerShadow?: Shadow;
  text: TextStyle;
  padding: Padding;
  cursor?: string;
}

/** A partial style used for overrides (interaction styles, adaptive views, style library). */
export type StyleOverride = DeepPartial<Style>;

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? (T[K] extends Array<unknown> ? T[K] : DeepPartial<T[K]>) : T[K];
};

/** Named style in the project's style library (like a CSS class). */
export interface WidgetStyleDef {
  id: Id;
  name: string;
  style: StyleOverride;
}

/** Visual states a widget can take on at runtime. */
export type InteractionStyleKind = 'mouseOver' | 'mouseDown' | 'selected' | 'disabled' | 'focused' | 'error' | 'hint';

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

export type WidgetType =
  // Basic
  | 'box'
  | 'ellipse'
  | 'image'
  | 'placeholder'
  | 'button'
  | 'primaryButton'
  | 'linkButton'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'label'
  | 'paragraph'
  | 'link'
  | 'horizontalLine'
  | 'verticalLine'
  | 'arrow'
  | 'hotspot'
  | 'icon'
  | 'shape'
  | 'svg'
  // Form
  | 'textField'
  | 'textArea'
  | 'droplist'
  | 'listBox'
  | 'checkbox'
  | 'radioButton'
  | 'toggle'
  | 'slider'
  | 'submitButton'
  // Containers / advanced
  | 'group'
  | 'dynamicPanel'
  | 'repeater'
  | 'inlineFrame'
  | 'masterInstance'
  | 'table'
  | 'treeMenu'
  | 'classicMenu'
  | 'tabs'
  | 'video'
  | 'map'
  // Flow
  | 'flowRect'
  | 'flowRounded'
  | 'flowDiamond'
  | 'flowEllipse'
  | 'flowDocument'
  | 'flowParallelogram'
  | 'flowDatabase'
  | 'flowActor'
  | 'flowNote'
  | 'connector'
  // Markup
  | 'sticky'
  | 'callout'
  | 'redline';

export type ShapeKind =
  | 'rectangle'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'hexagon'
  | 'star'
  | 'heart'
  | 'parallelogram'
  | 'trapezoid'
  | 'arrowRight'
  | 'arrowLeft'
  | 'cross'
  | 'speechBubble'
  | 'document'
  | 'database'
  | 'actor';

export interface PanelState {
  id: Id;
  name: string;
  childIds: Id[];
  /** Background of this state. */
  fill?: Fill;
}

export interface RepeaterColumn {
  id: Id;
  name: string;
}

export interface RepeaterDataset {
  columns: RepeaterColumn[];
  /** Each row maps column name to value. */
  rows: Record<string, string>[];
}

export interface RepeaterLayout {
  direction: 'vertical' | 'horizontal';
  wrap: number; // items per row/column when wrapping, 0 = no wrap
  spacingX: number;
  spacingY: number;
  itemsPerPage: number; // 0 = all
  backgroundAlternate?: string;
  fitToContent: boolean;
}

export interface ConnectorEnd {
  widgetId?: Id;
  /** Normalized anchor on the target widget (0..1). */
  anchor?: { x: number; y: number };
  /** Absolute point used when not attached. */
  point?: { x: number; y: number };
  arrow: 'none' | 'arrow' | 'triangle' | 'circle' | 'diamond';
}

export interface TableCell {
  text: string;
  style?: StyleOverride;
}

export interface TreeNode {
  id: Id;
  text: string;
  expanded?: boolean;
  children: TreeNode[];
}

export interface MenuItem {
  id: Id;
  text: string;
  children: MenuItem[];
}

/** Type-specific widget properties. Only the relevant subset is set for each type. */
export interface WidgetProps {
  shape?: ShapeKind;
  imageSrc?: string;
  imageAlt?: string;
  svg?: string;
  icon?: string;
  href?: string;
  placeholderText?: string;
  inputType?: 'text' | 'password' | 'email' | 'number' | 'tel' | 'url' | 'date' | 'time' | 'search' | 'color';
  maxLength?: number;
  readOnly?: boolean;
  options?: string[];
  selectedOption?: string;
  multiple?: boolean;
  checked?: boolean;
  /** Radio buttons / selection group. Only one widget in a group can be selected. */
  selectionGroup?: string;
  min?: number;
  max?: number;
  value?: number;
  step?: number;
  // dynamic panel
  states?: PanelState[];
  activeStateId?: Id;
  fitToContent?: boolean;
  scrollbars?: 'never' | 'auto' | 'vertical' | 'horizontal' | 'always';
  pinToBrowser?: { horizontal: 'left' | 'center' | 'right'; vertical: 'top' | 'middle' | 'bottom' } | null;
  // repeater
  dataset?: RepeaterDataset;
  itemChildIds?: Id[];
  layout?: RepeaterLayout;
  // master instance
  masterId?: Id;
  /** Overrides of widget text inside a master instance, keyed by inner widget id. */
  masterOverrides?: Record<Id, { text?: string }>;
  // iframe / video / map
  src?: string;
  autoplay?: boolean;
  // connector
  from?: ConnectorEnd;
  to?: ConnectorEnd;
  lineStyle?: 'straight' | 'elbow' | 'curved';
  // table
  rows?: number;
  cols?: number;
  cells?: TableCell[][];
  columnWidths?: number[];
  rowHeights?: number[];
  // tree & menu
  treeNodes?: TreeNode[];
  menuItems?: MenuItem[];
  menuOrientation?: 'horizontal' | 'vertical';
  // tabs
  tabs?: string[];
  activeTab?: number;
  // misc
  tooltip?: string;
  /** Visual style overrides applied when the widget is in a given interaction state. */
  interactionStyles?: Partial<Record<InteractionStyleKind, StyleOverride>>;
  [key: string]: unknown;
}

export interface Widget {
  id: Id;
  type: WidgetType;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  hidden: boolean;
  locked: boolean;
  disabled: boolean;
  selected: boolean;
  text: string;
  style: Style;
  /** Id of a style in the project's style library this widget inherits from. */
  styleRef?: Id;
  props: WidgetProps;
  /** Children of groups. Dynamic panels keep children inside each state; repeaters in props.itemChildIds. */
  childIds?: Id[];
  /** Container this widget belongs to: a group, a dynamic panel state (`panelId:stateId`) or a repeater. */
  parentId?: Id | null;
  interactions: Interaction[];
  notes: Record<string, string>;
  /** Per adaptive-view overrides keyed by view id. */
  viewOverrides?: Record<Id, WidgetViewOverride>;
}

export interface WidgetViewOverride {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  hidden?: boolean;
  text?: string;
  rotation?: number;
  style?: StyleOverride;
  props?: Partial<WidgetProps>;
}

// ---------------------------------------------------------------------------
// Interactions
// ---------------------------------------------------------------------------

export type WidgetEvent =
  | 'onClick'
  | 'onDoubleClick'
  | 'onContextMenu'
  | 'onMouseDown'
  | 'onMouseUp'
  | 'onMouseEnter'
  | 'onMouseLeave'
  | 'onMouseMove'
  | 'onLongPress'
  | 'onFocus'
  | 'onBlur'
  | 'onKeyDown'
  | 'onKeyUp'
  | 'onTextChange'
  | 'onSelectionChange'
  | 'onSelected'
  | 'onUnselected'
  | 'onToggle'
  | 'onLoad'
  | 'onShow'
  | 'onHide'
  | 'onMove'
  | 'onResize'
  | 'onRotate'
  | 'onBringToFront'
  | 'onPanelStateChange'
  | 'onDragStart'
  | 'onDrag'
  | 'onDragDrop'
  | 'onSwipeLeft'
  | 'onSwipeRight'
  | 'onSwipeUp'
  | 'onSwipeDown'
  | 'onScroll'
  | 'onScrollUp'
  | 'onScrollDown'
  | 'onItemLoad'
  | 'onItemResize'
  | 'onEnabled'
  | 'onDisabled';

export type PageEvent = 'onPageLoad' | 'onWindowResize' | 'onWindowScroll' | 'onAdaptiveViewChange' | 'onPageClick' | 'onPageDoubleClick' | 'onPageKeyDown' | 'onPageKeyUp' | 'onPageContextMenu';

export type EventName = WidgetEvent | PageEvent | `custom:${string}`;

export interface Interaction {
  id: Id;
  event: EventName;
  cases: InteractionCase[];
}

export interface InteractionCase {
  id: Id;
  name: string;
  /** No condition means the case always runs. */
  condition?: Condition;
  /** "else if" chains: when true the case only runs if no earlier case in the event ran. */
  elseIf: boolean;
  actions: Action[];
}

export type ConditionOperator =
  | 'equals'
  | 'notEquals'
  | 'lessThan'
  | 'lessOrEqual'
  | 'greaterThan'
  | 'greaterOrEqual'
  | 'contains'
  | 'notContains'
  | 'isOneOf'
  | 'isNotOneOf'
  | 'isEmpty'
  | 'isNotEmpty'
  | 'isTrue'
  | 'isFalse'
  | 'matches';

export type ValueSource =
  | { kind: 'value'; value: string }
  | { kind: 'variable'; name: string }
  | { kind: 'widgetText'; widgetId: Id }
  | { kind: 'selectedOption'; widgetId: Id }
  | { kind: 'isSelected'; widgetId: Id }
  | { kind: 'isVisible'; widgetId: Id }
  | { kind: 'isEnabled'; widgetId: Id }
  | { kind: 'panelState'; widgetId: Id }
  | { kind: 'widgetValue'; widgetId: Id; property: 'x' | 'y' | 'width' | 'height' | 'opacity' | 'rotation' | 'scrollX' | 'scrollY' }
  | { kind: 'adaptiveView' }
  | { kind: 'keyPressed' }
  | { kind: 'cursorOver'; widgetId: Id }
  | { kind: 'areaOf'; widgetId: Id; targetId: Id }
  | { kind: 'expression'; expression: string };

export interface ConditionClause {
  id: Id;
  left: ValueSource;
  operator: ConditionOperator;
  right: ValueSource;
}

export interface Condition {
  match: 'all' | 'any';
  clauses: ConditionClause[];
}

export type Animation = {
  type:
    | 'none'
    | 'fade'
    | 'slideLeft'
    | 'slideRight'
    | 'slideUp'
    | 'slideDown'
    | 'flipLeft'
    | 'flipRight'
    | 'flipUp'
    | 'flipDown'
    | 'grow'
    | 'shrink'
    | 'swing'
    | 'linear'
    | 'easeIn'
    | 'easeOut'
    | 'easeInOut'
    | 'bounce'
    | 'elastic';
  duration: number; // ms
};

export type LinkTarget = 'currentWindow' | 'newWindow' | 'popup' | 'parentFrame' | 'frame';

export type Action =
  | { type: 'openLink'; target: LinkTarget; destination: { kind: 'page'; pageId: Id } | { kind: 'url'; url: string } | { kind: 'back' } | { kind: 'reload' }; frameId?: Id; popup?: { width: number; height: number } }
  | { type: 'closeWindow' }
  | { type: 'scrollTo'; widgetId: Id; axis: 'both' | 'horizontal' | 'vertical'; animation: Animation }
  | { type: 'setAdaptiveView'; viewId: Id | 'auto' }
  | {
      type: 'showHide';
      targets: Array<{
        widgetId: Id;
        visibility: 'show' | 'hide' | 'toggle';
        animation: Animation;
        bringToFront?: boolean;
        treatAsLightbox?: boolean;
        lightboxColor?: string;
        pushWidgets?: boolean;
        flyout?: boolean;
      }>;
    }
  | {
      type: 'setPanelState';
      targets: Array<{
        widgetId: Id;
        state: { kind: 'state'; stateId: Id } | { kind: 'next' } | { kind: 'previous' } | { kind: 'value'; expression: string };
        wrap: boolean;
        repeatEvery?: number; // ms; loops automatically
        animationIn: Animation;
        animationOut: Animation;
        showIfHidden: boolean;
        pushWidgets?: boolean;
      }>;
    }
  | { type: 'setText'; targets: Array<{ widgetId: Id; value: string; rich?: boolean }> }
  | { type: 'setImage'; targets: Array<{ widgetId: Id; src: string }> }
  | { type: 'setSelected'; targets: Array<{ widgetId: Id; value: 'true' | 'false' | 'toggle' }> }
  | { type: 'setSelectedOption'; targets: Array<{ widgetId: Id; value: string }> }
  | { type: 'setEnabled'; targets: Array<{ widgetId: Id; value: 'true' | 'false' | 'toggle' }> }
  | { type: 'setError'; targets: Array<{ widgetId: Id; value: 'true' | 'false' | 'toggle' }> }
  | { type: 'setOpacity'; targets: Array<{ widgetId: Id; opacity: number; animation: Animation }> }
  | { type: 'move'; targets: Array<{ widgetId: Id; mode: 'to' | 'by'; x: string; y: string; animation: Animation; bounds?: { top?: number; left?: number; bottom?: number; right?: number } }> }
  | { type: 'rotate'; targets: Array<{ widgetId: Id; mode: 'to' | 'by'; degrees: string; animation: Animation; anchor?: 'center' | 'topLeft' }> }
  | { type: 'resize'; targets: Array<{ widgetId: Id; width: string; height: string; anchor: 'topLeft' | 'center' | 'top' | 'left'; animation: Animation }> }
  | { type: 'bringToFront' | 'sendToBack'; targets: Array<{ widgetId: Id }> }
  | { type: 'focus'; widgetId: Id; selectText?: boolean }
  | { type: 'expandCollapse'; targets: Array<{ widgetId: Id; nodeId?: Id; mode: 'expand' | 'collapse' | 'toggle' }> }
  | { type: 'setListOptions'; widgetId: Id; options: string }
  | { type: 'setVariable'; targets: Array<{ name: string; value: string }> }
  | { type: 'wait'; duration: number }
  | { type: 'fireEvent'; targets: Array<{ widgetId: Id | 'page'; event: EventName }> }
  | { type: 'raiseEvent'; name: string }
  | { type: 'addRows'; widgetId: Id; rows: Record<string, string>[] }
  | { type: 'markRows'; widgetId: Id; mode: 'this' | 'all' | 'rule'; rule?: string; unmark?: boolean }
  | { type: 'deleteRows'; widgetId: Id; mode: 'this' | 'marked' | 'rule'; rule?: string }
  | { type: 'updateRows'; widgetId: Id; mode: 'this' | 'marked' | 'rule'; rule?: string; values: Record<string, string> }
  | { type: 'addFilter'; widgetId: Id; name: string; rule: string; removeOthers: boolean }
  | { type: 'removeFilter'; widgetId: Id; name?: string }
  | { type: 'addSort'; widgetId: Id; name: string; column: string; sortAs: 'text' | 'number' | 'date' | 'textCaseSensitive'; order: 'ascending' | 'descending' | 'toggle' }
  | { type: 'removeSort'; widgetId: Id; name?: string }
  | { type: 'setItemsPerPage'; widgetId: Id; count: number }
  | { type: 'setCurrentPage'; widgetId: Id; page: string }
  | { type: 'comment'; text: string };

export type ActionType = Action['type'];

// ---------------------------------------------------------------------------
// Diagrams, pages, masters, project
// ---------------------------------------------------------------------------

export interface Diagram {
  id: Id;
  name: string;
  widgets: Record<Id, Widget>;
  /** Top-level widgets in z-order (first = bottom). */
  rootIds: Id[];
  notes: Record<string, string>;
  interactions: Interaction[];
}

export interface PageStyle {
  background: Fill;
  /** Center page content horizontally in the browser. */
  align: 'left' | 'center';
  width?: number;
  height?: number;
  sketchiness?: number;
}

export interface Page extends Diagram {
  kind: 'page' | 'folder';
  parentId: Id | null;
  /** Ordering among siblings. */
  order: number;
  style: PageStyle;
  /** Adaptive views enabled for this page; empty = inherit the project set. */
  adaptiveViewIds?: Id[];
  /** Diagram type (wireframe pages vs. flowcharts). */
  diagramType: 'wireframe' | 'flowchart';
}

export type MasterBehavior = 'anywhere' | 'lockToLocation' | 'breakAway';

export interface Master extends Diagram {
  parentId: Id | null;
  order: number;
  kind: 'master' | 'folder';
  behavior: MasterBehavior;
  width: number;
  height: number;
}

export interface AdaptiveView {
  id: Id;
  name: string;
  condition: 'width<=' | 'width>=';
  width: number;
  height?: number;
  /** View this view inherits from; null inherits the base view. */
  inheritsFrom: Id | null;
}

export interface GlobalVariable {
  name: string;
  defaultValue: string;
}

export interface NoteField {
  id: Id;
  name: string;
  type: 'text' | 'select' | 'number' | 'date';
  options?: string[];
}

export interface WidgetLibraryItem {
  id: Id;
  name: string;
  /** Snapshot of widgets making up the library item (same shape as a diagram). */
  widgets: Record<Id, Widget>;
  rootIds: Id[];
  width: number;
  height: number;
  thumbnail?: string;
}

export interface WidgetLibrary {
  id: Id;
  name: string;
  items: WidgetLibraryItem[];
  /** Built-in libraries are not stored in the project. */
  source: 'project' | 'team' | 'imported';
}

export interface Asset {
  id: Id;
  name: string;
  mime: string;
  dataUrl: string;
  size: number;
}

export interface ProjectSettings {
  defaultPageWidth: number;
  defaultPageHeight: number;
  gridSize: number;
  showGrid: boolean;
  snapToGrid: boolean;
  snapToGuides: boolean;
  snapToWidgets: boolean;
  defaultFont: string;
  language: string;
  /** Guides shared by all pages. */
  globalGuides: Guide[];
}

export interface Guide {
  id: Id;
  axis: 'x' | 'y';
  position: number;
}

export interface Project {
  id: Id;
  schemaVersion: number;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  pages: Record<Id, Page>;
  masters: Record<Id, Master>;
  adaptiveViews: AdaptiveView[];
  variables: GlobalVariable[];
  styles: WidgetStyleDef[];
  noteFields: NoteField[];
  libraries: WidgetLibrary[];
  assets: Record<Id, Asset>;
  settings: ProjectSettings;
  /** Page guides keyed by page id. */
  pageGuides: Record<Id, Guide[]>;
}

/** Address of a diagram inside a project. */
export type DiagramRef = { kind: 'page'; id: Id } | { kind: 'master'; id: Id };
