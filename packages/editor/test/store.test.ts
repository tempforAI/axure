import { beforeEach, describe, expect, it } from 'vitest';
import { apply, applyRemote, applyToDiagram, history, onDocChange, redo, replaceProject, undo, useDocStore } from '../src/store';
import { insertWidget } from '../src/commands';
import { currentPageDiagram, openTestProject } from './helpers';

describe('document store', () => {
  beforeEach(() => {
    history.clear();
    openTestProject();
  });

  it('applies a change, marks dirty and records history', () => {
    expect(useDocStore.getState().dirty).toBe(false);
    apply('Rename', (p) => {
      p.name = 'Renamed';
    });
    const s = useDocStore.getState();
    expect(s.project!.name).toBe('Renamed');
    expect(s.dirty).toBe(true);
    expect(s.canUndo).toBe(true);
    expect(s.undoLabel).toBe('Rename');
  });

  it('undoes and redoes', () => {
    const id = insertWidget('box', { x: 10, y: 20 });
    expect(id).toBeTruthy();
    expect(currentPageDiagram().widgets[id!]).toBeDefined();
    expect(undo()).toBe(true);
    expect(currentPageDiagram().widgets[id!]).toBeUndefined();
    expect(useDocStore.getState().canRedo).toBe(true);
    expect(redo()).toBe(true);
    expect(currentPageDiagram().widgets[id!]?.x).toBe(10);
  });

  it('merges consecutive edits with the same merge key into one undo step', () => {
    const id = insertWidget('box', { x: 0, y: 0 })!;
    for (let i = 1; i <= 5; i++) {
      applyToDiagram('Move', (d) => {
        d.widgets[id]!.x = i * 10;
      }, { mergeKey: `move:${id}` });
    }
    expect(currentPageDiagram().widgets[id]!.x).toBe(50);
    undo();
    expect(currentPageDiagram().widgets[id]!.x).toBe(0);
    undo();
    expect(currentPageDiagram().widgets[id]).toBeUndefined();
  });

  it('does not merge different keys', () => {
    const id = insertWidget('box', { x: 0, y: 0 })!;
    applyToDiagram('A', (d) => void (d.widgets[id]!.x = 5), { mergeKey: 'a' });
    applyToDiagram('B', (d) => void (d.widgets[id]!.y = 7), { mergeKey: 'b' });
    undo();
    const w = currentPageDiagram().widgets[id]!;
    expect(w.x).toBe(5);
    expect(w.y).toBe(0);
  });

  it('emits change events with patches', () => {
    const events: string[] = [];
    const off = onDocChange((e) => events.push(`${e.source}:${e.patches.length > 0}`));
    apply('X', (p) => void (p.name = 'X'));
    undo();
    redo();
    off();
    expect(events).toEqual(['local:true', 'undo:true', 'redo:true']);
  });

  it('applies remote patches without touching the undo stack', () => {
    const before = useDocStore.getState().canUndo;
    applyRemote([{ op: 'replace', path: ['name'], value: 'From peer' }]);
    expect(useDocStore.getState().project!.name).toBe('From peer');
    expect(useDocStore.getState().canUndo).toBe(before);
  });

  it('replaceProject clears history', () => {
    apply('X', (p) => void (p.name = 'X'));
    const p = useDocStore.getState().project!;
    replaceProject({ ...p, name: 'Loaded' }, { revision: 3 });
    expect(useDocStore.getState().canUndo).toBe(false);
    expect(useDocStore.getState().revision).toBe(3);
    expect(useDocStore.getState().dirty).toBe(false);
  });
});
