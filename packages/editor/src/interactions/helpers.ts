/**
 * Pure helpers for editing interaction lists (events → cases → actions). They mutate the
 * list they are given, so call them inside `apply` on a draft (see `editInteractions`).
 */
import {
  ACTIONS,
  createAction,
  createCase,
  createInteraction,
  eventsForWidget,
  newId,
  PAGE_EVENTS,
  type Action,
  type ActionType,
  type Condition,
  type Diagram,
  type EventName,
  type Id,
  type Interaction,
  type InteractionCase,
  type Master,
  type Project,
  type Widget,
} from '@prototyle/core';
import { applyToDiagram } from '../store/document';
import { t } from '../i18n';

/** Owner of an interaction list: a widget id or the diagram itself ('page'). */
export type InteractionOwner = Id | 'page';

export function findInteraction(list: Interaction[], interactionId: Id): Interaction | undefined {
  return list.find((i) => i.id === interactionId);
}

export function findCase(list: Interaction[], caseId: Id): { interaction: Interaction; kase: InteractionCase; index: number } | undefined {
  for (const interaction of list) {
    const index = interaction.cases.findIndex((c) => c.id === caseId);
    if (index >= 0) return { interaction, kase: interaction.cases[index]!, index };
  }
  return undefined;
}

/** Add an event (or reuse an existing one) with a first case holding `action`. Returns ids. */
export function addInteraction(list: Interaction[], event: EventName, action?: ActionType): { interactionId: Id; caseId: Id } {
  let it = list.find((i) => i.event === event);
  if (!it) {
    it = createInteraction(event, action ? [createAction(action)] : []);
    list.push(it);
    return { interactionId: it.id, caseId: it.cases[0]!.id };
  }
  const c = createCase(`Case ${it.cases.length + 1}`, action ? [createAction(action)] : []);
  it.cases.push(c);
  return { interactionId: it.id, caseId: c.id };
}

export function removeInteraction(list: Interaction[], interactionId: Id): void {
  const i = list.findIndex((x) => x.id === interactionId);
  if (i >= 0) list.splice(i, 1);
}

export function changeEvent(list: Interaction[], interactionId: Id, event: EventName): void {
  const it = findInteraction(list, interactionId);
  if (!it) return;
  const existing = list.find((i) => i.event === event && i.id !== interactionId);
  if (existing) {
    existing.cases.push(...it.cases);
    removeInteraction(list, interactionId);
  } else it.event = event;
}

export function addCase(list: Interaction[], interactionId: Id, condition?: Condition): Id | null {
  const it = findInteraction(list, interactionId);
  if (!it) return null;
  const c = createCase(`Case ${it.cases.length + 1}`, [], condition);
  it.cases.push(c);
  return c.id;
}

export function removeCase(list: Interaction[], caseId: Id): void {
  const f = findCase(list, caseId);
  if (!f) return;
  f.interaction.cases.splice(f.index, 1);
  if (!f.interaction.cases.length) removeInteraction(list, f.interaction.id);
}

export function moveCase(list: Interaction[], caseId: Id, toIndex: number): void {
  const f = findCase(list, caseId);
  if (!f) return;
  const cases = f.interaction.cases;
  const [c] = cases.splice(f.index, 1);
  cases.splice(Math.max(0, Math.min(cases.length, toIndex)), 0, c!);
}

export function renameCase(list: Interaction[], caseId: Id, name: string): void {
  const f = findCase(list, caseId);
  if (f) f.kase.name = name;
}

export function toggleElseIf(list: Interaction[], caseId: Id): void {
  const f = findCase(list, caseId);
  if (f) f.kase.elseIf = !f.kase.elseIf;
}

export function setCondition(list: Interaction[], caseId: Id, condition: Condition | undefined): void {
  const f = findCase(list, caseId);
  if (!f) return;
  if (condition && condition.clauses.length) f.kase.condition = condition;
  else delete f.kase.condition;
}

export function addAction(list: Interaction[], caseId: Id, type: ActionType, index?: number): number {
  const f = findCase(list, caseId);
  if (!f) return -1;
  const a = createAction(type);
  const i = index === undefined ? f.kase.actions.length : index;
  f.kase.actions.splice(i, 0, a);
  return i;
}

export function updateAction(list: Interaction[], caseId: Id, index: number, action: Action): void {
  const f = findCase(list, caseId);
  if (f && f.kase.actions[index]) f.kase.actions[index] = action;
}

export function removeAction(list: Interaction[], caseId: Id, index: number): void {
  const f = findCase(list, caseId);
  if (f) f.kase.actions.splice(index, 1);
}

export function moveAction(list: Interaction[], caseId: Id, from: number, to: number, toCaseId?: Id): void {
  const f = findCase(list, caseId);
  if (!f) return;
  const [a] = f.kase.actions.splice(from, 1);
  if (!a) return;
  const target = toCaseId ? findCase(list, toCaseId)?.kase ?? f.kase : f.kase;
  target.actions.splice(Math.max(0, Math.min(target.actions.length, to)), 0, a);
}

/** Deep copy with new ids (for copy/paste of interactions). */
export function cloneInteractions(list: Interaction[]): Interaction[] {
  const out = JSON.parse(JSON.stringify(list)) as Interaction[];
  for (const it of out) {
    it.id = newId();
    for (const c of it.cases) {
      c.id = newId();
      if (c.condition) for (const cl of c.condition.clauses) cl.id = newId();
    }
  }
  return out;
}

/** Merge pasted interactions into a list (same events get the cases appended). */
export function mergeInteractions(list: Interaction[], incoming: Interaction[]): void {
  for (const it of cloneInteractions(incoming)) {
    const existing = list.find((i) => i.event === it.event);
    if (existing) existing.cases.push(...it.cases);
    else list.push(it);
  }
}

/** Custom events raised inside a master (`Raise Master Event` actions). */
export function masterCustomEvents(master: Master | undefined): string[] {
  if (!master) return [];
  const names = new Set<string>();
  const scan = (list: Interaction[]) => {
    for (const it of list) for (const c of it.cases) for (const a of c.actions) if (a.type === 'raiseEvent' && a.name.trim()) names.add(a.name.trim());
  };
  scan(master.interactions);
  for (const w of Object.values(master.widgets)) scan(w.interactions);
  return [...names];
}

export interface EventOption {
  event: EventName;
  label: string;
  group: string;
}

/** Events available for an owner (page events, widget events, master custom events). */
export function eventOptions(project: Project, owner: Widget | null): EventOption[] {
  if (!owner) return PAGE_EVENTS.map((e) => ({ event: e.event, label: e.label, group: e.group }));
  const base: EventOption[] = eventsForWidget(owner.type).map((e) => ({ event: e.event, label: e.label, group: e.group }));
  if (owner.type === 'masterInstance') {
    const m = owner.props.masterId ? project.masters[owner.props.masterId] : undefined;
    for (const name of masterCustomEvents(m)) base.unshift({ event: `custom:${name}`, label: name, group: 'master' });
  }
  return base;
}

export function eventLabel(event: EventName, options: EventOption[]): string {
  if (event.startsWith('custom:')) return event.slice(7);
  return options.find((o) => o.event === event)?.label ?? event;
}

export const ACTION_GROUPS: Array<{ group: string; label: string }> = [
  { group: 'links', label: 'Link Actions' },
  { group: 'widgets', label: 'Widget Actions' },
  { group: 'repeaters', label: 'Repeater Actions' },
  { group: 'miscellaneous', label: 'Miscellaneous' },
];

export function actionsByGroup(): Array<{ group: string; label: string; actions: typeof ACTIONS }> {
  return ACTION_GROUPS.map((g) => ({ ...g, actions: ACTIONS.filter((a) => a.group === g.group) }));
}

/** Apply an undoable edit to the interactions of a widget or of the current diagram. */
export function editInteractions(owner: InteractionOwner, label: string, fn: (list: Interaction[]) => void, mergeKey?: string): void {
  applyToDiagram(
    label || t('Edit Interaction'),
    (d) => {
      const list = owner === 'page' ? (d as Diagram).interactions : (d as Diagram).widgets[owner]?.interactions;
      if (list) fn(list as Interaction[]);
    },
    { mergeKey },
  );
}
