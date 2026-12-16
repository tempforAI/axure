import { describe, expect, it } from 'vitest';
import { createAction, createClause, createInteraction, type Interaction } from '@prototyle/core';
import {
  actionsByGroup,
  addAction,
  addCase,
  addInteraction,
  changeEvent,
  cloneInteractions,
  findCase,
  mergeInteractions,
  moveAction,
  moveCase,
  removeAction,
  removeCase,
  removeInteraction,
  renameCase,
  setCondition,
  toggleElseIf,
} from '../src/interactions/helpers';

describe('interaction helpers', () => {
  it('adds an event with a first case and reuses existing events', () => {
    const list: Interaction[] = [];
    const a = addInteraction(list, 'onClick', 'openLink');
    expect(list).toHaveLength(1);
    expect(list[0]!.cases[0]!.actions[0]!.type).toBe('openLink');
    const b = addInteraction(list, 'onClick', 'showHide');
    expect(list).toHaveLength(1);
    expect(b.interactionId).toBe(a.interactionId);
    expect(list[0]!.cases).toHaveLength(2);
  });

  it('edits cases: add, rename, toggle else-if, condition, move, remove', () => {
    const list: Interaction[] = [createInteraction('onClick', [createAction('openLink')])];
    const it0 = list[0]!;
    const first = it0.cases[0]!.id;
    const second = addCase(list, it0.id)!;
    expect(it0.cases).toHaveLength(2);
    renameCase(list, second, 'Logged in');
    expect(findCase(list, second)!.kase.name).toBe('Logged in');
    const before = findCase(list, second)!.kase.elseIf;
    toggleElseIf(list, second);
    expect(findCase(list, second)!.kase.elseIf).toBe(!before);
    setCondition(list, second, { match: 'all', clauses: [createClause()] });
    expect(findCase(list, second)!.kase.condition).toBeDefined();
    setCondition(list, second, { match: 'all', clauses: [] });
    expect(findCase(list, second)!.kase.condition).toBeUndefined();
    moveCase(list, second, 0);
    expect(it0.cases[0]!.id).toBe(second);
    removeCase(list, first);
    expect(it0.cases.map((c) => c.id)).toEqual([second]);
  });

  it('adds, moves and removes actions across cases', () => {
    const list: Interaction[] = [createInteraction('onClick')];
    const caseId = list[0]!.cases[0]!.id;
    addAction(list, caseId, 'openLink');
    addAction(list, caseId, 'setText');
    addAction(list, caseId, 'wait');
    expect(list[0]!.cases[0]!.actions.map((a) => a.type)).toEqual(['openLink', 'setText', 'wait']);
    moveAction(list, caseId, 2, 0);
    expect(list[0]!.cases[0]!.actions.map((a) => a.type)).toEqual(['wait', 'openLink', 'setText']);
    const other = addCase(list, list[0]!.id)!;
    moveAction(list, caseId, 0, 0, other);
    expect(findCase(list, other)!.kase.actions[0]!.type).toBe('wait');
    removeAction(list, caseId, 0);
    expect(list[0]!.cases[0]!.actions.map((a) => a.type)).toEqual(['setText']);
  });

  it('changes and removes events, clones with fresh ids and merges', () => {
    const list: Interaction[] = [];
    const { interactionId } = addInteraction(list, 'onClick', 'openLink');
    changeEvent(list, interactionId, 'onDoubleClick');
    expect(list[0]!.event).toBe('onDoubleClick');
    const copy = cloneInteractions(list);
    expect(copy[0]!.id).not.toBe(list[0]!.id);
    expect(copy[0]!.cases[0]!.id).not.toBe(list[0]!.cases[0]!.id);
    mergeInteractions(list, copy);
    expect(list.filter((i) => i.event === 'onDoubleClick')).toHaveLength(1);
    expect(list[0]!.cases.length).toBe(2);
    removeInteraction(list, interactionId);
    expect(list).toHaveLength(0);
  });

  it('groups actions', () => {
    const groups = actionsByGroup();
    expect(groups.map((g) => g.group)).toEqual(['links', 'widgets', 'repeaters', 'miscellaneous']);
    expect(groups.every((g) => g.actions.length > 0)).toBe(true);
  });
});
