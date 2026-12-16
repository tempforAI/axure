import { newId } from './defaults';
import { isNumeric, toBool, toNumber, toText, type Value } from './expression';
import type { Action, ActionType, Animation, Condition, ConditionClause, ConditionOperator, EventName, Interaction, InteractionCase, PageEvent, ValueSource, WidgetEvent, WidgetType } from './model';

export const NO_ANIMATION: Animation = { type: 'none', duration: 500 };

export interface EventInfo {
  event: EventName;
  label: string;
  group: 'mouse' | 'keyboard' | 'form' | 'widget' | 'drag' | 'swipe' | 'scroll' | 'page' | 'repeater' | 'panel';
}

export const WIDGET_EVENTS: EventInfo[] = [
  { event: 'onClick', label: 'Click or Tap', group: 'mouse' },
  { event: 'onDoubleClick', label: 'Double Click', group: 'mouse' },
  { event: 'onContextMenu', label: 'Right Click', group: 'mouse' },
  { event: 'onMouseDown', label: 'Mouse Down', group: 'mouse' },
  { event: 'onMouseUp', label: 'Mouse Up', group: 'mouse' },
  { event: 'onMouseEnter', label: 'Mouse Enter', group: 'mouse' },
  { event: 'onMouseLeave', label: 'Mouse Exit', group: 'mouse' },
  { event: 'onMouseMove', label: 'Mouse Move', group: 'mouse' },
  { event: 'onLongPress', label: 'Long Press', group: 'mouse' },
  { event: 'onKeyDown', label: 'Key Down', group: 'keyboard' },
  { event: 'onKeyUp', label: 'Key Up', group: 'keyboard' },
  { event: 'onFocus', label: 'Got Focus', group: 'form' },
  { event: 'onBlur', label: 'Lost Focus', group: 'form' },
  { event: 'onTextChange', label: 'Text Changed', group: 'form' },
  { event: 'onSelectionChange', label: 'Selection Changed', group: 'form' },
  { event: 'onSelected', label: 'Selected', group: 'form' },
  { event: 'onUnselected', label: 'Unselected', group: 'form' },
  { event: 'onToggle', label: 'Selected Toggle', group: 'form' },
  { event: 'onEnabled', label: 'Enabled', group: 'widget' },
  { event: 'onDisabled', label: 'Disabled', group: 'widget' },
  { event: 'onLoad', label: 'Loaded', group: 'widget' },
  { event: 'onShow', label: 'Shown', group: 'widget' },
  { event: 'onHide', label: 'Hidden', group: 'widget' },
  { event: 'onMove', label: 'Moved', group: 'widget' },
  { event: 'onResize', label: 'Resized', group: 'widget' },
  { event: 'onRotate', label: 'Rotated', group: 'widget' },
  { event: 'onBringToFront', label: 'Brought to Front', group: 'widget' },
  { event: 'onPanelStateChange', label: 'Panel State Changed', group: 'panel' },
  { event: 'onDragStart', label: 'Drag Started', group: 'drag' },
  { event: 'onDrag', label: 'Dragged', group: 'drag' },
  { event: 'onDragDrop', label: 'Drag Dropped', group: 'drag' },
  { event: 'onSwipeLeft', label: 'Swipe Left', group: 'swipe' },
  { event: 'onSwipeRight', label: 'Swipe Right', group: 'swipe' },
  { event: 'onSwipeUp', label: 'Swipe Up', group: 'swipe' },
  { event: 'onSwipeDown', label: 'Swipe Down', group: 'swipe' },
  { event: 'onScroll', label: 'Scrolled', group: 'scroll' },
  { event: 'onScrollUp', label: 'Scrolled Up', group: 'scroll' },
  { event: 'onScrollDown', label: 'Scrolled Down', group: 'scroll' },
  { event: 'onItemLoad', label: 'Item Loaded', group: 'repeater' },
  { event: 'onItemResize', label: 'Item Resized', group: 'repeater' },
];

export const PAGE_EVENTS: EventInfo[] = [
  { event: 'onPageLoad', label: 'Page Loaded', group: 'page' },
  { event: 'onWindowResize', label: 'Window Resized', group: 'page' },
  { event: 'onWindowScroll', label: 'Window Scrolled', group: 'page' },
  { event: 'onAdaptiveViewChange', label: 'Adaptive View Changed', group: 'page' },
  { event: 'onPageClick', label: 'Page Clicked', group: 'page' },
  { event: 'onPageDoubleClick', label: 'Page Double Clicked', group: 'page' },
  { event: 'onPageContextMenu', label: 'Page Right Clicked', group: 'page' },
  { event: 'onPageKeyDown', label: 'Page Key Down', group: 'page' },
  { event: 'onPageKeyUp', label: 'Page Key Up', group: 'page' },
];

/** Events relevant to a widget type, most common first. */
export function eventsForWidget(type: WidgetType): EventInfo[] {
  const formTypes: WidgetType[] = ['textField', 'textArea', 'droplist', 'listBox', 'checkbox', 'radioButton', 'toggle', 'slider'];
  return WIDGET_EVENTS.filter((e) => {
    if (e.group === 'panel') return type === 'dynamicPanel';
    if (e.group === 'repeater') return type === 'repeater';
    if (e.event === 'onTextChange') return type === 'textField' || type === 'textArea';
    if (e.event === 'onSelectionChange') return type === 'droplist' || type === 'listBox';
    if (e.group === 'scroll') return type === 'dynamicPanel' || type === 'inlineFrame';
    if (e.group === 'form' && e.event !== 'onSelected' && e.event !== 'onUnselected' && e.event !== 'onToggle') return formTypes.includes(type) || type === 'button';
    return true;
  });
}

export interface ActionInfo {
  type: ActionType;
  label: string;
  group: 'links' | 'widgets' | 'repeaters' | 'miscellaneous';
}

export const ACTIONS: ActionInfo[] = [
  { type: 'openLink', label: 'Open Link', group: 'links' },
  { type: 'closeWindow', label: 'Close Window', group: 'links' },
  { type: 'scrollTo', label: 'Scroll to Widget', group: 'links' },
  { type: 'setAdaptiveView', label: 'Set Adaptive View', group: 'links' },
  { type: 'showHide', label: 'Show / Hide', group: 'widgets' },
  { type: 'setPanelState', label: 'Set Panel State', group: 'widgets' },
  { type: 'setText', label: 'Set Text', group: 'widgets' },
  { type: 'setImage', label: 'Set Image', group: 'widgets' },
  { type: 'setSelected', label: 'Set Selected / Checked', group: 'widgets' },
  { type: 'setSelectedOption', label: 'Set Selected List Option', group: 'widgets' },
  { type: 'setEnabled', label: 'Enable / Disable', group: 'widgets' },
  { type: 'setError', label: 'Set Error State', group: 'widgets' },
  { type: 'setOpacity', label: 'Set Opacity', group: 'widgets' },
  { type: 'move', label: 'Move', group: 'widgets' },
  { type: 'rotate', label: 'Rotate', group: 'widgets' },
  { type: 'resize', label: 'Set Size', group: 'widgets' },
  { type: 'bringToFront', label: 'Bring to Front', group: 'widgets' },
  { type: 'sendToBack', label: 'Send to Back', group: 'widgets' },
  { type: 'focus', label: 'Focus', group: 'widgets' },
  { type: 'expandCollapse', label: 'Expand / Collapse Tree Node', group: 'widgets' },
  { type: 'setListOptions', label: 'Set List Options', group: 'widgets' },
  { type: 'addRows', label: 'Add Rows', group: 'repeaters' },
  { type: 'markRows', label: 'Mark Rows', group: 'repeaters' },
  { type: 'deleteRows', label: 'Delete Rows', group: 'repeaters' },
  { type: 'updateRows', label: 'Update Rows', group: 'repeaters' },
  { type: 'addFilter', label: 'Add Filter', group: 'repeaters' },
  { type: 'removeFilter', label: 'Remove Filter', group: 'repeaters' },
  { type: 'addSort', label: 'Add Sort', group: 'repeaters' },
  { type: 'removeSort', label: 'Remove Sort', group: 'repeaters' },
  { type: 'setItemsPerPage', label: 'Set Items per Page', group: 'repeaters' },
  { type: 'setCurrentPage', label: 'Set Current Page', group: 'repeaters' },
  { type: 'setVariable', label: 'Set Variable Value', group: 'miscellaneous' },
  { type: 'wait', label: 'Wait', group: 'miscellaneous' },
  { type: 'fireEvent', label: 'Fire Event', group: 'miscellaneous' },
  { type: 'raiseEvent', label: 'Raise Master Event', group: 'miscellaneous' },
  { type: 'comment', label: 'Comment', group: 'miscellaneous' },
];

export const ACTION_LABELS: Record<ActionType, string> = Object.fromEntries(ACTIONS.map((a) => [a.type, a.label])) as Record<ActionType, string>;

/** A fresh action of a given type with sensible defaults. */
export function createAction(type: ActionType): Action {
  switch (type) {
    case 'openLink':
      return { type, target: 'currentWindow', destination: { kind: 'url', url: '' } };
    case 'closeWindow':
      return { type };
    case 'scrollTo':
      return { type, widgetId: '', axis: 'both', animation: { type: 'easeInOut', duration: 500 } };
    case 'setAdaptiveView':
      return { type, viewId: 'auto' };
    case 'showHide':
      return { type, targets: [] };
    case 'setPanelState':
      return { type, targets: [] };
    case 'setText':
    case 'setImage':
    case 'setSelected':
    case 'setSelectedOption':
    case 'setEnabled':
    case 'setError':
    case 'setOpacity':
    case 'move':
    case 'rotate':
    case 'resize':
    case 'bringToFront':
    case 'sendToBack':
    case 'expandCollapse':
      return { type, targets: [] } as Action;
    case 'focus':
      return { type, widgetId: '', selectText: false };
    case 'setListOptions':
      return { type, widgetId: '', options: '' };
    case 'setVariable':
      return { type, targets: [] };
    case 'wait':
      return { type, duration: 1000 };
    case 'fireEvent':
      return { type, targets: [] };
    case 'raiseEvent':
      return { type, name: '' };
    case 'addRows':
      return { type, widgetId: '', rows: [] };
    case 'markRows':
      return { type, widgetId: '', mode: 'this' };
    case 'deleteRows':
      return { type, widgetId: '', mode: 'this' };
    case 'updateRows':
      return { type, widgetId: '', mode: 'this', values: {} };
    case 'addFilter':
      return { type, widgetId: '', name: 'Filter1', rule: '', removeOthers: true };
    case 'removeFilter':
      return { type, widgetId: '' };
    case 'addSort':
      return { type, widgetId: '', name: 'Sort1', column: '', sortAs: 'text', order: 'ascending' };
    case 'removeSort':
      return { type, widgetId: '' };
    case 'setItemsPerPage':
      return { type, widgetId: '', count: 10 };
    case 'setCurrentPage':
      return { type, widgetId: '', page: '1' };
    case 'comment':
      return { type, text: '' };
  }
}

export function createInteraction(event: EventName, actions: Action[] = []): Interaction {
  return { id: newId(), event, cases: [createCase('Case 1', actions)] };
}

export function createCase(name: string, actions: Action[] = [], condition?: Condition): InteractionCase {
  return { id: newId(), name, elseIf: true, actions, condition };
}

export function createClause(): ConditionClause {
  return { id: newId(), left: { kind: 'value', value: '' }, operator: 'equals', right: { kind: 'value', value: '' } };
}

export const OPERATOR_LABELS: Record<ConditionOperator, string> = {
  equals: 'equals',
  notEquals: 'does not equal',
  lessThan: 'is less than',
  lessOrEqual: 'is less than or equals',
  greaterThan: 'is greater than',
  greaterOrEqual: 'is greater than or equals',
  contains: 'contains',
  notContains: 'does not contain',
  isOneOf: 'is one of',
  isNotOneOf: 'is not one of',
  isEmpty: 'is empty',
  isNotEmpty: 'is not empty',
  isTrue: 'is true',
  isFalse: 'is false',
  matches: 'matches pattern',
};

export const UNARY_OPERATORS: ConditionOperator[] = ['isEmpty', 'isNotEmpty', 'isTrue', 'isFalse'];

export function compareValues(left: Value, op: ConditionOperator, right: Value): boolean {
  const num = isNumeric(left) && isNumeric(right);
  const l = toText(left);
  const r = toText(right);
  switch (op) {
    case 'equals':
      return num ? toNumber(left) === toNumber(right) : l === r;
    case 'notEquals':
      return num ? toNumber(left) !== toNumber(right) : l !== r;
    case 'lessThan':
      return num ? toNumber(left) < toNumber(right) : l.localeCompare(r) < 0;
    case 'lessOrEqual':
      return num ? toNumber(left) <= toNumber(right) : l.localeCompare(r) <= 0;
    case 'greaterThan':
      return num ? toNumber(left) > toNumber(right) : l.localeCompare(r) > 0;
    case 'greaterOrEqual':
      return num ? toNumber(left) >= toNumber(right) : l.localeCompare(r) >= 0;
    case 'contains':
      return l.includes(r);
    case 'notContains':
      return !l.includes(r);
    case 'isOneOf':
      return r.split(',').map((s) => s.trim()).includes(l.trim());
    case 'isNotOneOf':
      return !r.split(',').map((s) => s.trim()).includes(l.trim());
    case 'isEmpty':
      return l.trim() === '';
    case 'isNotEmpty':
      return l.trim() !== '';
    case 'isTrue':
      return toBool(left);
    case 'isFalse':
      return !toBool(left);
    case 'matches':
      try {
        if (r.length > 500) return false;
        return new RegExp(r).test(l);
      } catch {
        return false;
      }
  }
}

/** Evaluate a condition given a resolver for value sources. */
export function evaluateCondition(condition: Condition | undefined, resolve: (src: ValueSource) => Value): boolean {
  if (!condition || condition.clauses.length === 0) return true;
  const results = condition.clauses.map((c) => compareValues(resolve(c.left), c.operator, UNARY_OPERATORS.includes(c.operator) ? '' : resolve(c.right)));
  return condition.match === 'all' ? results.every(Boolean) : results.some(Boolean);
}

/** Plain-language description of a condition, using a widget name lookup. */
export function describeCondition(condition: Condition | undefined, nameOf: (id: string) => string): string {
  if (!condition || !condition.clauses.length) return '';
  const src = (s: ValueSource): string => {
    switch (s.kind) {
      case 'value':
        return `"${s.value}"`;
      case 'variable':
        return `value of variable ${s.name}`;
      case 'widgetText':
        return `text on ${nameOf(s.widgetId)}`;
      case 'selectedOption':
        return `selected option of ${nameOf(s.widgetId)}`;
      case 'isSelected':
        return `is selected of ${nameOf(s.widgetId)}`;
      case 'isVisible':
        return `is visible of ${nameOf(s.widgetId)}`;
      case 'isEnabled':
        return `is enabled of ${nameOf(s.widgetId)}`;
      case 'panelState':
        return `state of ${nameOf(s.widgetId)}`;
      case 'widgetValue':
        return `${s.property} of ${nameOf(s.widgetId)}`;
      case 'adaptiveView':
        return 'adaptive view';
      case 'keyPressed':
        return 'key pressed';
      case 'cursorOver':
        return `cursor is over ${nameOf(s.widgetId)}`;
      case 'areaOf':
        return `area of ${nameOf(s.widgetId)} touches ${nameOf(s.targetId)}`;
      case 'expression':
        return s.expression;
    }
  };
  return condition.clauses
    .map((c) => `${src(c.left)} ${OPERATOR_LABELS[c.operator]}${UNARY_OPERATORS.includes(c.operator) ? '' : ' ' + src(c.right)}`)
    .join(condition.match === 'all' ? ' and ' : ' or ');
}

/** Short one-line summary of an action for the interactions panel. */
export function describeAction(action: Action, nameOf: (id: string) => string, pageName: (id: string) => string = (id) => id): string {
  const targets = (t: Array<{ widgetId: string }>) => (t.length ? t.map((x) => nameOf(x.widgetId)).join(', ') : '(none)');
  switch (action.type) {
    case 'openLink': {
      const d = action.destination;
      const dest = d.kind === 'page' ? pageName(d.pageId) : d.kind === 'url' ? d.url || '(url)' : d.kind === 'back' ? 'Back' : 'Reload';
      return `Open ${dest}${action.target === 'currentWindow' ? '' : ` in ${action.target}`}`;
    }
    case 'showHide':
      return action.targets.map((t) => `${t.visibility === 'show' ? 'Show' : t.visibility === 'hide' ? 'Hide' : 'Toggle'} ${nameOf(t.widgetId)}`).join(', ') || 'Show / Hide';
    case 'setPanelState':
      return `Set ${targets(action.targets)} state`;
    case 'setText':
      return action.targets.map((t) => `Set text of ${nameOf(t.widgetId)} to "${t.value}"`).join(', ') || 'Set Text';
    case 'setVariable':
      return action.targets.map((t) => `${t.name} = "${t.value}"`).join(', ') || 'Set Variable';
    case 'wait':
      return `Wait ${action.duration} ms`;
    case 'comment':
      return `// ${action.text}`;
    case 'focus':
      return `Focus ${nameOf(action.widgetId)}`;
    case 'scrollTo':
      return `Scroll to ${nameOf(action.widgetId)}`;
    case 'raiseEvent':
      return `Raise ${action.name}`;
    case 'closeWindow':
      return 'Close window';
    case 'setAdaptiveView':
      return `Set adaptive view ${action.viewId}`;
    case 'fireEvent':
      return `Fire ${action.targets.map((t) => `${t.event} on ${t.widgetId === 'page' ? 'page' : nameOf(t.widgetId)}`).join(', ')}`;
    default:
      if ('targets' in action && Array.isArray(action.targets)) return `${ACTION_LABELS[action.type]} ${targets(action.targets as Array<{ widgetId: string }>)}`;
      if ('widgetId' in action) return `${ACTION_LABELS[action.type]} ${nameOf(action.widgetId)}`;
      return ACTION_LABELS[action.type];
  }
}

export const PAGE_EVENT_NAMES = PAGE_EVENTS.map((e) => e.event) as PageEvent[];
export const WIDGET_EVENT_NAMES = WIDGET_EVENTS.map((e) => e.event) as WidgetEvent[];

export const ANIMATION_TYPES: Animation['type'][] = ['none', 'fade', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'flipLeft', 'flipRight', 'flipUp', 'flipDown', 'grow', 'shrink', 'swing', 'linear', 'easeIn', 'easeOut', 'easeInOut', 'bounce', 'elastic'];
