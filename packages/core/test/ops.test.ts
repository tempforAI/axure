import { describe, expect, it } from 'vitest';
import {
  addWidgets, alignWidgets, change, convertToDynamicPanel, convertToMaster, copyWidgets, createPage, createProject, createWidget,
  deleteWidgets, distributeWidgets, duplicateWidgets, groupWidgets, History, moveWidgetsBy, pasteWidgets, reorderWidgets, ungroup,
  absoluteRect, addPanelState, computeSnap, resizeRect, setWidgetRect, parseProject, serializeProject, validateProject, matchAdaptiveView,
  resolveWidgetForView, evaluateCondition, createInteraction, createAction, describeAction,
} from '../src';

function page() {
  const p = createPage('Test');
  const a = createWidget('box', { name: 'A', x: 0, y: 0, width: 100, height: 50 });
  const b = createWidget('box', { name: 'B', x: 200, y: 100, width: 100, height: 50 });
  const c = createWidget('box', { name: 'C', x: 50, y: 300, width: 20, height: 20 });
  addWidgets(p, [a, b, c]);
  return { p, a, b, c };
}

describe('widget ops', () => {
  it('groups and ungroups', () => {
    const { p, a, b } = page();
    const g = groupWidgets(p, [a.id, b.id])!;
    expect(p.widgets[g]).toMatchObject({ x: 0, y: 0, width: 300, height: 150 });
    expect(p.rootIds).toHaveLength(2);
    moveWidgetsBy(p, [g], 10, 10);
    expect(p.widgets[a.id]!.x).toBe(10);
    expect(p.widgets[b.id]!.y).toBe(110);
    setWidgetRect(p, g, { width: 600 });
    expect(p.widgets[b.id]!.x).toBe(410);
    ungroup(p, g);
    expect(p.rootIds).toContain(a.id);
    expect(p.widgets[g]).toBeUndefined();
  });
  it('deletes descendants and empty groups', () => {
    const { p, a, b } = page();
    const g = groupWidgets(p, [a.id, b.id])!;
    deleteWidgets(p, [a.id, b.id]);
    expect(p.widgets[g]).toBeUndefined();
    expect(Object.keys(p.widgets)).toHaveLength(1);
  });
  it('reorders z-order', () => {
    const { p, a, b, c } = page();
    reorderWidgets(p, [a.id], 'front');
    expect(p.rootIds).toEqual([b.id, c.id, a.id]);
    reorderWidgets(p, [a.id], 'backward');
    expect(p.rootIds).toEqual([b.id, a.id, c.id]);
    reorderWidgets(p, [c.id], 'back');
    expect(p.rootIds[0]).toBe(c.id);
  });
  it('aligns and distributes', () => {
    const { p, a, b, c } = page();
    alignWidgets(p, [a.id, b.id, c.id], 'left');
    expect([p.widgets[a.id]!.x, p.widgets[b.id]!.x, p.widgets[c.id]!.x]).toEqual([0, 0, 0]);
    distributeWidgets(p, [a.id, b.id, c.id], 'vertical');
    expect(p.widgets[b.id]!.y).toBeGreaterThan(50);
  });
  it('copies, pastes and duplicates with new ids', () => {
    const { p, a } = page();
    a.interactions = [createInteraction('onClick', [{ type: 'showHide', targets: [{ widgetId: a.id, visibility: 'hide', animation: { type: 'none', duration: 0 } }] }])];
    const data = copyWidgets(p, [a.id]);
    const ids = pasteWidgets(p, data, { x: 500, y: 500 });
    const copy = p.widgets[ids[0]!]!;
    expect(copy.id).not.toBe(a.id);
    expect(copy.x).toBe(500);
    const act = copy.interactions[0]!.cases[0]!.actions[0] as { targets: Array<{ widgetId: string }> };
    expect(act.targets[0]!.widgetId).toBe(copy.id);
    const dup = duplicateWidgets(p, [a.id]);
    expect(p.widgets[dup[0]!]!.x).toBe(10);
  });
  it('makes dynamic panels with relative children', () => {
    const { p, a, b } = page();
    const panelId = convertToDynamicPanel(p, [a.id, b.id])!;
    const panel = p.widgets[panelId]!;
    expect(panel.props.states![0]!.childIds).toHaveLength(2);
    expect(p.widgets[b.id]!.x).toBe(200); // panel at 0,0
    moveWidgetsBy(p, [panelId], 50, 0);
    expect(absoluteRect(p, b.id).x).toBe(250);
    const s2 = addPanelState(p, panelId, 'Two', panel.props.states![0]!.id)!;
    expect(s2.childIds).toHaveLength(2);
    expect(absoluteRect(p, s2.childIds[1]!).x).toBe(250);
  });
  it('converts to master', () => {
    const project = createProject();
    const pg = Object.values(project.pages)[0]!;
    const w = createWidget('box', { x: 100, y: 100 });
    addWidgets(pg, [w]);
    const r = convertToMaster(project, pg, [w.id], 'Header')!;
    expect(project.masters[r.master.id]!.rootIds).toHaveLength(1);
    expect(pg.widgets[r.instanceId]).toMatchObject({ type: 'masterInstance', x: 100, y: 100 });
  });
});

describe('history', () => {
  it('undoes and redoes', () => {
    const project = createProject();
    const pid = Object.keys(project.pages)[0]!;
    const h = new History();
    const { next, patches, inverse } = change(project, (d) => {
      addWidgets(d.pages[pid]!, [createWidget('box')]);
    });
    h.push({ patches, inverse, label: 'add', timestamp: Date.now() });
    expect(next.pages[pid]!.rootIds).toHaveLength(1);
    const u = h.undo(next)!;
    expect(u.project.pages[pid]!.rootIds).toHaveLength(0);
    const r = h.redo(u.project)!;
    expect(r.project.pages[pid]!.rootIds).toHaveLength(1);
  });
});

describe('geometry', () => {
  it('snaps to widget edges', () => {
    const s = computeSnap({ moving: { x: 103, y: 0, width: 50, height: 50 }, targets: [{ x: 0, y: 200, width: 100, height: 10 }], threshold: 5 });
    expect(s.dx).toBe(-3);
    expect(s.lines.length).toBeGreaterThan(0);
  });
  it('resizes with handles', () => {
    expect(resizeRect({ x: 0, y: 0, width: 100, height: 50 }, 'se', 10, 10)).toEqual({ x: 0, y: 0, width: 110, height: 60 });
    expect(resizeRect({ x: 0, y: 0, width: 100, height: 50 }, 'nw', 10, 10)).toEqual({ x: 10, y: 10, width: 90, height: 40 });
    expect(resizeRect({ x: 0, y: 0, width: 100, height: 50 }, 'e', 100, 0, { keepRatio: true })).toEqual({ x: 0, y: 0, width: 200, height: 100 });
  });
});

describe('serialization & adaptive', () => {
  it('round-trips', () => {
    const p = createProject('X');
    const back = parseProject(serializeProject(p));
    expect(back.name).toBe('X');
    expect(validateProject(back)).toEqual([]);
    expect(() => parseProject('nope')).toThrow();
  });
  it('matches adaptive views and resolves overrides', () => {
    const views = [
      { id: 'tab', name: 'Tablet', condition: 'width<=' as const, width: 1024, inheritsFrom: null },
      { id: 'ph', name: 'Phone', condition: 'width<=' as const, width: 414, inheritsFrom: 'tab' },
    ];
    expect(matchAdaptiveView(views, 375)?.id).toBe('ph');
    expect(matchAdaptiveView(views, 800)?.id).toBe('tab');
    expect(matchAdaptiveView(views, 1400)).toBeNull();
    const w = createWidget('box', { x: 10, viewOverrides: { tab: { x: 20, width: 300 }, ph: { x: 5 } } });
    const r = resolveWidgetForView(w, views, 'ph');
    expect([r.x, r.width]).toEqual([5, 300]);
  });
});

describe('interactions', () => {
  it('evaluates conditions', () => {
    const cond = { match: 'all' as const, clauses: [{ id: '1', left: { kind: 'value' as const, value: '5' }, operator: 'greaterThan' as const, right: { kind: 'value' as const, value: '3' } }] };
    expect(evaluateCondition(cond, (s) => (s.kind === 'value' ? s.value : ''))).toBe(true);
    expect(evaluateCondition(undefined, () => '')).toBe(true);
  });
  it('describes actions', () => {
    expect(describeAction(createAction('wait'), (id) => id)).toBe('Wait 1000 ms');
  });
});
