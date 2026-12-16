import { beforeEach, describe, expect, it } from 'vitest';
import { copySelection, copySelectionData, cutSelection, duplicateSelection, insertWidget, pasteClipboardData, pasteFromClipboard } from '../src/commands';
import { addToSelection, clearSelection, getMemoryClipboard, getSelection, history, parseClipboardText, select, serializeClipboard, setMemoryClipboard, toggleSelect } from '../src/store';
import { currentPageDiagram, openTestProject } from './helpers';

describe('selection', () => {
  beforeEach(() => {
    history.clear();
    openTestProject();
    clearSelection();
  });

  it('selects, toggles, adds and clears', () => {
    const a = insertWidget('box', { x: 0, y: 0 })!;
    const b = insertWidget('ellipse', { x: 100, y: 0 })!;
    expect(getSelection()).toEqual([b]);
    select([a]);
    addToSelection([b]);
    expect(getSelection().sort()).toEqual([a, b].sort());
    toggleSelect(a);
    expect(getSelection()).toEqual([b]);
    clearSelection();
    expect(getSelection()).toEqual([]);
  });
});

describe('clipboard', () => {
  beforeEach(() => {
    history.clear();
    openTestProject();
    setMemoryClipboard(null);
  });

  it('serializes to our JSON format and parses it back', () => {
    const id = insertWidget('box', { x: 40, y: 50 }, { text: 'Hello' })!;
    select([id]);
    const data = copySelectionData()!;
    expect(data.format).toBe('prototyle/widgets');
    const text = serializeClipboard(data);
    const parsed = parseClipboardText(text)!;
    expect(parsed.rootIds).toHaveLength(1);
    expect(parsed.widgets[parsed.rootIds[0]!]!.text).toBe('Hello');
  });

  it('ignores foreign text and HTML', () => {
    expect(parseClipboardText('<b>hello</b>')).toBeNull();
    expect(parseClipboardText('{"format":"other","widgets":{}}')).toBeNull();
    expect(parseClipboardText('plain words')).toBeNull();
  });

  it('copy → paste round trip creates new widgets with new ids', async () => {
    const id = insertWidget('box', { x: 40, y: 50 }, { text: 'Copy me' })!;
    select([id]);
    await copySelection();
    expect(getMemoryClipboard()).not.toBeNull();
    const ids = pasteClipboardData(getMemoryClipboard()!);
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe(id);
    const d = currentPageDiagram();
    expect(d.widgets[ids[0]!]!.text).toBe('Copy me');
    expect(d.rootIds).toContain(ids[0]);
  });

  it('cut removes the widget and paste restores a copy', async () => {
    const id = insertWidget('box', { x: 0, y: 0 })!;
    select([id]);
    await cutSelection();
    expect(currentPageDiagram().widgets[id]).toBeUndefined();
    await pasteFromClipboard({ data: getMemoryClipboard(), images: [], text: null } as never);
    expect(Object.values(currentPageDiagram().widgets).some((w) => w.type === 'box')).toBe(true);
  });

  it('duplicate offsets the copy', () => {
    const id = insertWidget('box', { x: 10, y: 10 })!;
    select([id]);
    duplicateSelection();
    const [dup] = getSelection();
    expect(dup).not.toBe(id);
    expect(currentPageDiagram().widgets[dup!]!.x).toBe(20);
  });

  it('pasting plain text creates a text label', async () => {
    await pasteFromClipboard({ data: null, images: [], text: 'Pasted words' } as never);
    const labels = Object.values(currentPageDiagram().widgets).filter((w) => w.type === 'label');
    expect(labels.some((w) => w.text === 'Pasted words')).toBe(true);
  });
});
