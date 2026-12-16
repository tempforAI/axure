import { createAction, createPage, createProject, createWidget, type Action, type Diagram, type EventName, type InteractionCase, type Project, type Widget, type WidgetType } from '@prototyle/core';

let n = 0;

export function emptyProject(): Project {
  const p = createProject('Test');
  p.pages = {};
  const home = createPage('Home', { order: 0 });
  const other = createPage('Other', { order: 1 });
  p.pages[home.id] = home;
  p.pages[other.id] = other;
  return p;
}

export function pages(p: Project) {
  const list = Object.values(p.pages).sort((a, b) => a.order - b.order);
  return { home: list[0]!, other: list[1]! };
}

export function add(d: Diagram, type: WidgetType, init: Partial<Widget> = {}): Widget {
  const w = createWidget(type, { name: `${type}${++n}`, ...init });
  d.widgets[w.id] = w;
  if (!w.parentId) d.rootIds.push(w.id);
  return w;
}

export function onEvent(w: Widget | Diagram, event: EventName, actions: Action[], extraCases: InteractionCase[] = []): void {
  w.interactions.push({ id: `i${++n}`, event, cases: [{ id: `c${++n}`, name: 'Case 1', elseIf: true, actions }, ...extraCases] });
}

export function action<T extends Action['type']>(type: T, patch: Partial<Extract<Action, { type: T }>>): Action {
  return { ...createAction(type), ...patch } as Action;
}

export const flush = async (times = 5) => {
  for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0));
};

export function click(el: Element): void {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}
