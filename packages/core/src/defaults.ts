import { nanoid } from 'nanoid';
import {
  SCHEMA_VERSION,
  type Id,
  type Master,
  type Page,
  type Project,
  type Style,
  type StyleOverride,
  type Widget,
  type WidgetType,
  type WidgetProps,
} from './model';

export const newId = (size = 10): Id => nanoid(size);

export const DEFAULT_FONT = 'Inter, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", Arial, sans-serif';

export function defaultStyle(): Style {
  return {
    fill: { type: 'solid', color: '#ffffff' },
    border: { width: 1, color: '#7a7f87', style: 'solid' },
    cornerRadius: 0,
    opacity: 1,
    text: {
      fontFamily: DEFAULT_FONT,
      fontSize: 13,
      fontWeight: 400,
      italic: false,
      underline: false,
      strikethrough: false,
      color: '#1f2329',
      align: 'center',
      verticalAlign: 'middle',
    },
    padding: { top: 2, right: 2, bottom: 2, left: 2 },
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Deep merge `override` into a copy of `base`. Arrays and primitives replace. */
export function mergeDeep<T>(base: T, override: unknown): T {
  if (!isPlainObject(override)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(override)) {
    if (v === undefined) continue;
    const cur = out[k];
    out[k] = isPlainObject(cur) && isPlainObject(v) ? mergeDeep(cur, v) : v;
  }
  return out as T;
}

export function styleWith(override: StyleOverride): Style {
  return mergeDeep(defaultStyle(), override);
}

export type LibraryId = 'basic' | 'forms' | 'containers' | 'flow' | 'markup' | 'icons';

export interface WidgetDefinition {
  type: WidgetType;
  library: LibraryId;
  /** English label; the editor translates it. */
  label: string;
  /** Lucide icon name used in the library panel. */
  icon: string;
  width: number;
  height: number;
  text?: string;
  style?: StyleOverride;
  props?: WidgetProps;
  /** Whether the widget shows editable text. */
  hasText: boolean;
  /** Keywords for library search (English and Chinese). */
  keywords?: string[];
}

const noBorder: StyleOverride = { border: { width: 0, color: '#000000', style: 'none' } };
const transparent: StyleOverride = { fill: { type: 'none' }, ...noBorder };
const leftText = (size: number, weight = 400): StyleOverride => ({
  ...transparent,
  text: { fontSize: size, fontWeight: weight, align: 'left', verticalAlign: 'top' },
  padding: { top: 0, right: 0, bottom: 0, left: 0 },
});

export const WIDGET_DEFINITIONS: WidgetDefinition[] = [
  // ---------------------------------------------------------------- basic
  { type: 'box', library: 'basic', label: 'Box', icon: 'Square', width: 200, height: 100, hasText: true, keywords: ['rectangle', '矩形', '方框'] },
  { type: 'ellipse', library: 'basic', label: 'Ellipse', icon: 'Circle', width: 100, height: 100, hasText: true, props: { shape: 'ellipse' }, keywords: ['circle', '圆形', '椭圆'] },
  { type: 'image', library: 'basic', label: 'Image', icon: 'Image', width: 200, height: 150, hasText: false, style: { fill: { type: 'solid', color: '#eef0f3' }, border: { width: 1, color: '#c9cdd4', style: 'solid' } }, keywords: ['picture', '图片'] },
  { type: 'placeholder', library: 'basic', label: 'Placeholder', icon: 'SquareDashed', width: 200, height: 100, hasText: true, style: { fill: { type: 'solid', color: '#ffffff' }, border: { width: 1, color: '#1f2329', style: 'solid' } }, keywords: ['占位符'] },
  { type: 'button', library: 'basic', label: 'Button', icon: 'RectangleHorizontal', width: 100, height: 32, text: 'Button', hasText: true, style: { cornerRadius: 4, border: { width: 1, color: '#c9cdd4', style: 'solid' } }, keywords: ['按钮'] },
  { type: 'primaryButton', library: 'basic', label: 'Primary Button', icon: 'MousePointerClick', width: 100, height: 32, text: 'Submit', hasText: true, style: { cornerRadius: 4, fill: { type: 'solid', color: '#3370ff' }, border: { width: 0, color: '#3370ff', style: 'none' }, text: { color: '#ffffff', fontWeight: 600 } }, keywords: ['主按钮'] },
  { type: 'linkButton', library: 'basic', label: 'Link Button', icon: 'Link2', width: 100, height: 32, text: 'Link Button', hasText: true, style: { ...transparent, text: { color: '#3370ff' } }, keywords: ['链接按钮'] },
  { type: 'heading1', library: 'basic', label: 'Heading 1', icon: 'Heading1', width: 220, height: 40, text: 'Heading 1', hasText: true, style: leftText(32, 700), keywords: ['标题'] },
  { type: 'heading2', library: 'basic', label: 'Heading 2', icon: 'Heading2', width: 180, height: 32, text: 'Heading 2', hasText: true, style: leftText(24, 700), keywords: ['标题'] },
  { type: 'heading3', library: 'basic', label: 'Heading 3', icon: 'Heading3', width: 160, height: 26, text: 'Heading 3', hasText: true, style: leftText(18, 700), keywords: ['标题'] },
  { type: 'label', library: 'basic', label: 'Text Label', icon: 'Type', width: 80, height: 18, text: 'Label', hasText: true, style: leftText(13), keywords: ['text', '文本', '标签'] },
  {
    type: 'paragraph',
    library: 'basic',
    label: 'Text Paragraph',
    icon: 'AlignLeft',
    width: 300,
    height: 72,
    text: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Aenean euismod bibendum laoreet. Proin gravida dolor sit amet lacus accumsan et viverra justo commodo.',
    hasText: true,
    style: { ...leftText(13), text: { fontSize: 13, align: 'left', verticalAlign: 'top', lineHeight: 18 } },
    keywords: ['段落', '文本'],
  },
  { type: 'link', library: 'basic', label: 'Link', icon: 'Link', width: 60, height: 18, text: 'Link', hasText: true, style: { ...leftText(13), text: { color: '#3370ff', underline: true, align: 'left', verticalAlign: 'top' } }, keywords: ['超链接'] },
  { type: 'horizontalLine', library: 'basic', label: 'Horizontal Line', icon: 'Minus', width: 200, height: 1, hasText: false, style: { fill: { type: 'none' }, border: { width: 1, color: '#1f2329', style: 'solid' } }, keywords: ['水平线'] },
  { type: 'verticalLine', library: 'basic', label: 'Vertical Line', icon: 'SeparatorVertical', width: 1, height: 200, hasText: false, style: { fill: { type: 'none' }, border: { width: 1, color: '#1f2329', style: 'solid' } }, keywords: ['垂直线'] },
  { type: 'arrow', library: 'basic', label: 'Arrow', icon: 'ArrowRight', width: 120, height: 20, hasText: false, style: { fill: { type: 'none' }, border: { width: 2, color: '#1f2329', style: 'solid' } }, keywords: ['箭头'] },
  { type: 'hotspot', library: 'basic', label: 'Hot Spot', icon: 'Crosshair', width: 100, height: 100, hasText: false, style: transparent, keywords: ['热区'] },
  { type: 'icon', library: 'basic', label: 'Icon', icon: 'Star', width: 24, height: 24, hasText: false, style: { ...transparent, text: { color: '#1f2329' } }, props: { icon: 'Star' }, keywords: ['图标'] },
  { type: 'shape', library: 'basic', label: 'Shape', icon: 'Triangle', width: 100, height: 100, hasText: true, props: { shape: 'triangle' }, keywords: ['形状'] },
  { type: 'inlineFrame', library: 'basic', label: 'Inline Frame', icon: 'AppWindow', width: 300, height: 200, hasText: false, props: { src: '' }, keywords: ['iframe', '内联框架'] },
  { type: 'video', library: 'basic', label: 'Video', icon: 'Video', width: 320, height: 180, hasText: false, props: { src: '' }, keywords: ['视频'] },
  { type: 'svg', library: 'basic', label: 'SVG', icon: 'PenTool', width: 100, height: 100, hasText: false, style: transparent, props: { svg: '' }, keywords: ['矢量'] },
  // ---------------------------------------------------------------- forms
  { type: 'textField', library: 'forms', label: 'Text Field', icon: 'TextCursorInput', width: 200, height: 32, hasText: true, style: { cornerRadius: 4, border: { width: 1, color: '#c9cdd4', style: 'solid' }, text: { align: 'left' }, padding: { top: 2, right: 8, bottom: 2, left: 8 } }, props: { inputType: 'text', placeholderText: 'Enter text' }, keywords: ['input', '输入框', '文本框'] },
  { type: 'textArea', library: 'forms', label: 'Text Area', icon: 'FileText', width: 200, height: 100, hasText: true, style: { cornerRadius: 4, border: { width: 1, color: '#c9cdd4', style: 'solid' }, text: { align: 'left', verticalAlign: 'top' }, padding: { top: 6, right: 8, bottom: 6, left: 8 } }, props: { placeholderText: 'Enter text' }, keywords: ['多行文本'] },
  { type: 'droplist', library: 'forms', label: 'Droplist', icon: 'ChevronDownSquare', width: 200, height: 32, hasText: false, style: { cornerRadius: 4, border: { width: 1, color: '#c9cdd4', style: 'solid' }, text: { align: 'left' } }, props: { options: ['Option 1', 'Option 2', 'Option 3'], selectedOption: 'Option 1' }, keywords: ['select', 'dropdown', '下拉列表'] },
  { type: 'listBox', library: 'forms', label: 'List Box', icon: 'List', width: 200, height: 100, hasText: false, style: { border: { width: 1, color: '#c9cdd4', style: 'solid' }, text: { align: 'left' } }, props: { options: ['Option 1', 'Option 2', 'Option 3'], multiple: false }, keywords: ['列表框'] },
  { type: 'checkbox', library: 'forms', label: 'Checkbox', icon: 'SquareCheck', width: 100, height: 18, text: 'Checkbox', hasText: true, style: { ...transparent, text: { align: 'left' } }, props: { checked: false }, keywords: ['复选框'] },
  { type: 'radioButton', library: 'forms', label: 'Radio Button', icon: 'CircleDot', width: 100, height: 18, text: 'Radio Button', hasText: true, style: { ...transparent, text: { align: 'left' } }, props: { checked: false, selectionGroup: '' }, keywords: ['单选按钮'] },
  { type: 'toggle', library: 'forms', label: 'Toggle Switch', icon: 'ToggleLeft', width: 44, height: 24, hasText: false, style: { ...transparent }, props: { checked: false }, keywords: ['switch', '开关'] },
  { type: 'slider', library: 'forms', label: 'Slider', icon: 'SlidersHorizontal', width: 200, height: 24, hasText: false, style: { ...transparent }, props: { min: 0, max: 100, value: 50, step: 1 }, keywords: ['range', '滑块'] },
  { type: 'submitButton', library: 'forms', label: 'Submit Button', icon: 'Send', width: 100, height: 32, text: 'Submit', hasText: true, style: { cornerRadius: 4, fill: { type: 'solid', color: '#f2f3f5' } }, keywords: ['提交'] },
  // ---------------------------------------------------------------- containers
  { type: 'dynamicPanel', library: 'containers', label: 'Dynamic Panel', icon: 'Layers', width: 300, height: 200, hasText: false, style: { ...transparent }, props: { fitToContent: false, scrollbars: 'never' }, keywords: ['动态面板', 'panel', 'carousel'] },
  { type: 'repeater', library: 'containers', label: 'Repeater', icon: 'Rows3', width: 300, height: 120, hasText: false, style: { ...transparent }, keywords: ['中继器', 'list', 'grid'] },
  { type: 'table', library: 'containers', label: 'Table', icon: 'Table', width: 300, height: 90, hasText: false, style: { fill: { type: 'solid', color: '#ffffff' }, border: { width: 1, color: '#c9cdd4', style: 'solid' } }, props: { rows: 3, cols: 3 }, keywords: ['表格'] },
  { type: 'treeMenu', library: 'containers', label: 'Tree', icon: 'ListTree', width: 160, height: 120, hasText: false, style: { ...transparent, text: { align: 'left' } }, keywords: ['树', 'tree'] },
  { type: 'classicMenu', library: 'containers', label: 'Menu', icon: 'Menu', width: 400, height: 32, hasText: false, style: { fill: { type: 'solid', color: '#f2f3f5' }, border: { width: 1, color: '#c9cdd4', style: 'solid' } }, props: { menuOrientation: 'horizontal' }, keywords: ['菜单', 'nav'] },
  { type: 'tabs', library: 'containers', label: 'Tabs', icon: 'PanelTop', width: 300, height: 36, hasText: false, style: { ...transparent }, props: { tabs: ['Tab 1', 'Tab 2', 'Tab 3'], activeTab: 0 }, keywords: ['选项卡', '标签页'] },
  { type: 'map', library: 'containers', label: 'Map', icon: 'Map', width: 300, height: 200, hasText: false, props: { src: '' }, keywords: ['地图'] },
  // ---------------------------------------------------------------- flow
  { type: 'flowRect', library: 'flow', label: 'Process', icon: 'Square', width: 120, height: 60, text: 'Process', hasText: true, keywords: ['流程'] },
  { type: 'flowRounded', library: 'flow', label: 'Start / End', icon: 'RectangleHorizontal', width: 120, height: 60, text: 'Start', hasText: true, style: { cornerRadius: 30 }, keywords: ['开始', '结束'] },
  { type: 'flowDiamond', library: 'flow', label: 'Decision', icon: 'Diamond', width: 120, height: 80, text: 'Decision', hasText: true, props: { shape: 'diamond' }, keywords: ['判断'] },
  { type: 'flowEllipse', library: 'flow', label: 'Ellipse', icon: 'Circle', width: 100, height: 60, hasText: true, props: { shape: 'ellipse' } },
  { type: 'flowDocument', library: 'flow', label: 'Document', icon: 'File', width: 120, height: 70, text: 'Document', hasText: true, props: { shape: 'document' }, keywords: ['文档'] },
  { type: 'flowParallelogram', library: 'flow', label: 'Input / Output', icon: 'RectangleHorizontal', width: 120, height: 60, text: 'Data', hasText: true, props: { shape: 'parallelogram' }, keywords: ['数据'] },
  { type: 'flowDatabase', library: 'flow', label: 'Database', icon: 'Database', width: 80, height: 90, text: 'DB', hasText: true, props: { shape: 'database' }, keywords: ['数据库'] },
  { type: 'flowActor', library: 'flow', label: 'Actor', icon: 'User', width: 50, height: 90, text: 'Actor', hasText: true, style: { ...transparent, text: { verticalAlign: 'bottom' } }, props: { shape: 'actor' }, keywords: ['角色'] },
  { type: 'flowNote', library: 'flow', label: 'Page Reference', icon: 'StickyNote', width: 120, height: 80, text: 'Page', hasText: true, style: { fill: { type: 'solid', color: '#f7f8fa' } } },
  {
    type: 'connector',
    library: 'flow',
    label: 'Connector',
    icon: 'Spline',
    width: 120,
    height: 2,
    hasText: true,
    style: { fill: { type: 'none' }, border: { width: 1, color: '#1f2329', style: 'solid' } },
    props: { lineStyle: 'elbow', from: { arrow: 'none', point: { x: 0, y: 0 } }, to: { arrow: 'arrow', point: { x: 120, y: 0 } } },
    keywords: ['连接线'],
  },
  // ---------------------------------------------------------------- markup
  { type: 'sticky', library: 'markup', label: 'Sticky Note', icon: 'StickyNote', width: 150, height: 150, text: 'Note', hasText: true, style: { fill: { type: 'solid', color: '#fff3a8' }, border: { width: 0, color: '#000000', style: 'none' }, text: { align: 'left', verticalAlign: 'top' }, padding: { top: 10, right: 10, bottom: 10, left: 10 }, shadow: { x: 0, y: 2, blur: 6, spread: 0, color: 'rgba(0,0,0,0.15)' } }, keywords: ['便签'] },
  { type: 'callout', library: 'markup', label: 'Callout', icon: 'MessageSquare', width: 28, height: 28, text: '1', hasText: true, style: { cornerRadius: 14, fill: { type: 'solid', color: '#f54a45' }, border: { width: 0, color: '#000', style: 'none' }, text: { color: '#ffffff', fontWeight: 700 } }, keywords: ['标注'] },
  { type: 'redline', library: 'markup', label: 'Redline', icon: 'Ruler', width: 120, height: 20, text: '120', hasText: true, style: { fill: { type: 'none' }, border: { width: 1, color: '#f54a45', style: 'solid' }, text: { color: '#f54a45', fontSize: 11 } }, keywords: ['尺寸标注'] },
];

export const WIDGET_DEFINITION_MAP: Record<string, WidgetDefinition> = Object.fromEntries(WIDGET_DEFINITIONS.map((d) => [d.type, d]));

export function getWidgetDefinition(type: WidgetType): WidgetDefinition {
  return (
    WIDGET_DEFINITION_MAP[type] ?? {
      type,
      library: 'basic',
      label: type,
      icon: 'Square',
      width: 100,
      height: 100,
      hasText: false,
    }
  );
}

export function createWidget(type: WidgetType, init: Partial<Widget> = {}): Widget {
  const def = getWidgetDefinition(type);
  const widget: Widget = {
    id: newId(),
    type,
    name: '',
    x: 0,
    y: 0,
    width: def.width,
    height: def.height,
    rotation: 0,
    hidden: false,
    locked: false,
    disabled: false,
    selected: false,
    text: def.text ?? '',
    style: styleWith(def.style ?? {}),
    props: structuredCloneSafe(def.props ?? {}),
    interactions: [],
    notes: {},
    parentId: null,
    ...init,
  };
  if (type === 'group' && !widget.childIds) widget.childIds = [];
  if (type === 'dynamicPanel' && !widget.props.states) {
    const stateId = newId();
    widget.props.states = [{ id: stateId, name: 'State 1', childIds: [] }];
    widget.props.activeStateId = stateId;
  }
  if (type === 'repeater' && !widget.props.dataset) {
    widget.props.dataset = {
      columns: [{ id: newId(), name: 'Column0' }],
      rows: [{ Column0: '1' }, { Column0: '2' }, { Column0: '3' }],
    };
    widget.props.itemChildIds = [];
    widget.props.layout = { direction: 'vertical', wrap: 0, spacingX: 0, spacingY: 0, itemsPerPage: 0, fitToContent: true };
  }
  if (type === 'table' && !widget.props.cells) {
    const rows = widget.props.rows ?? 3;
    const cols = widget.props.cols ?? 3;
    widget.props.cells = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => ({ text: r === 0 ? `Column ${c + 1}` : '' })),
    );
    widget.props.columnWidths = Array.from({ length: cols }, () => Math.round(widget.width / cols));
    widget.props.rowHeights = Array.from({ length: rows }, () => Math.round(widget.height / rows));
  }
  if (type === 'treeMenu' && !widget.props.treeNodes) {
    widget.props.treeNodes = [
      { id: newId(), text: 'Item 1', expanded: true, children: [{ id: newId(), text: 'Item 1.1', children: [] }, { id: newId(), text: 'Item 1.2', children: [] }] },
      { id: newId(), text: 'Item 2', expanded: false, children: [{ id: newId(), text: 'Item 2.1', children: [] }] },
    ];
  }
  if (type === 'classicMenu' && !widget.props.menuItems) {
    widget.props.menuItems = ['File', 'Edit', 'View', 'Help'].map((t) => ({ id: newId(), text: t, children: [{ id: newId(), text: `${t} item`, children: [] }] }));
  }
  return widget;
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function createPage(name: string, init: Partial<Page> = {}): Page {
  return {
    id: newId(),
    name,
    kind: 'page',
    parentId: null,
    order: 0,
    widgets: {},
    rootIds: [],
    notes: {},
    interactions: [],
    style: { background: { type: 'solid', color: '#ffffff' }, align: 'left' },
    diagramType: 'wireframe',
    ...init,
  };
}

export function createMaster(name: string, init: Partial<Master> = {}): Master {
  return {
    id: newId(),
    name,
    kind: 'master',
    parentId: null,
    order: 0,
    widgets: {},
    rootIds: [],
    notes: {},
    interactions: [],
    behavior: 'anywhere',
    width: 0,
    height: 0,
    ...init,
  };
}

export function createProject(name = 'Untitled'): Project {
  const now = new Date().toISOString();
  const home = createPage('Home', { order: 0 });
  const p1 = createPage('Page 1', { order: 1 });
  const p2 = createPage('Page 2', { order: 2 });
  return {
    id: newId(16),
    schemaVersion: SCHEMA_VERSION,
    name,
    description: '',
    createdAt: now,
    updatedAt: now,
    pages: { [home.id]: home, [p1.id]: p1, [p2.id]: p2 },
    masters: {},
    adaptiveViews: [],
    variables: [{ name: 'OnLoadVariable', defaultValue: '' }],
    styles: [
      { id: newId(), name: 'Heading', style: { text: { fontSize: 24, fontWeight: 700 } } },
      { id: newId(), name: 'Muted', style: { text: { color: '#8f959e' } } },
    ],
    noteFields: [
      { id: 'description', name: 'Description', type: 'text' },
      { id: 'status', name: 'Status', type: 'select', options: ['Draft', 'In review', 'Approved'] },
    ],
    libraries: [],
    assets: {},
    settings: {
      defaultPageWidth: 1440,
      defaultPageHeight: 900,
      gridSize: 10,
      showGrid: false,
      snapToGrid: false,
      snapToGuides: true,
      snapToWidgets: true,
      defaultFont: DEFAULT_FONT,
      language: 'zh-CN',
      globalGuides: [],
    },
    pageGuides: {},
  };
}

/** Preset adaptive view sizes offered in the adaptive views dialog. */
export const ADAPTIVE_VIEW_PRESETS = [
  { name: 'Desktop (1440)', condition: 'width<=' as const, width: 1440 },
  { name: 'Laptop (1280)', condition: 'width<=' as const, width: 1280 },
  { name: 'Tablet (1024)', condition: 'width<=' as const, width: 1024 },
  { name: 'Tablet Portrait (768)', condition: 'width<=' as const, width: 768 },
  { name: 'Phone (414)', condition: 'width<=' as const, width: 414 },
  { name: 'Phone (375)', condition: 'width<=' as const, width: 375 },
  { name: 'Phone (320)', condition: 'width<=' as const, width: 320 },
];
