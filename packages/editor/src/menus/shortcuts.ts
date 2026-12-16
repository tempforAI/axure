/** Keyboard shortcuts: one table used by the key handler, menus and the shortcuts dialog. */
import { isTyping } from '../canvas/Canvas';
import { alignSelection, distributeSelection, moveSelectionBy, openPreview, runCommand, toggleHidden, toggleLock, zoomToSelection } from '../commands';
import { getSelection, serializeClipboard, setMemoryClipboard, readPasteEvent, setTool, useDocStore, useUi, type Tool } from '../store';
import { copySelectionData, deleteSelection, pasteFromClipboard } from '../commands';
import { matches } from './keys';

export interface Shortcut {
  id: string;
  keys: string[];
  label: string;
  group: 'File' | 'Edit' | 'View' | 'Arrange' | 'Tools' | 'Publish' | 'Help';
  run(e: KeyboardEvent): void;
  /** Also fires while typing in a text field. */
  global?: boolean;
  /** Needs the document to be editable. */
  edit?: boolean;
  /** Listed in the shortcuts dialog only (handled elsewhere). */
  displayOnly?: boolean;
}

const tool = (t: Tool) => () => setTool(t);

export const SHORTCUTS: Shortcut[] = [
  { id: 'file.new', keys: ['Mod+Alt+N'], label: 'New Project', group: 'File', run: () => runCommand('file.new') },
  { id: 'file.open', keys: ['Mod+O'], label: 'Open…', group: 'File', run: () => runCommand('file.open'), global: true },
  { id: 'file.save', keys: ['Mod+S'], label: 'Save', group: 'File', run: () => runCommand('file.save'), global: true },
  { id: 'file.saveAs', keys: ['Mod+Shift+S'], label: 'Save As…', group: 'File', run: () => runCommand('file.saveAs'), global: true },
  { id: 'file.export', keys: ['Mod+Shift+E'], label: 'Export…', group: 'File', run: () => runCommand('file.exportHtml') },

  { id: 'edit.undo', keys: ['Mod+Z'], label: 'Undo', group: 'Edit', run: () => runCommand('edit.undo'), edit: true },
  { id: 'edit.redo', keys: ['Mod+Shift+Z', 'Mod+Y'], label: 'Redo', group: 'Edit', run: () => runCommand('edit.redo'), edit: true },
  { id: 'edit.cut', keys: ['Mod+X'], label: 'Cut', group: 'Edit', run: () => undefined, displayOnly: true },
  { id: 'edit.copy', keys: ['Mod+C'], label: 'Copy', group: 'Edit', run: () => undefined, displayOnly: true },
  { id: 'edit.paste', keys: ['Mod+V'], label: 'Paste', group: 'Edit', run: () => undefined, displayOnly: true },
  { id: 'edit.duplicate', keys: ['Mod+D'], label: 'Duplicate', group: 'Edit', run: () => runCommand('edit.duplicate'), edit: true },
  { id: 'edit.delete', keys: ['Delete', 'Backspace'], label: 'Delete', group: 'Edit', run: () => deleteSelection(), edit: true },
  { id: 'edit.selectAll', keys: ['Mod+A'], label: 'Select All', group: 'Edit', run: () => runCommand('edit.selectAll') },
  { id: 'edit.find', keys: ['Mod+F'], label: 'Find & Replace', group: 'Edit', run: () => runCommand('edit.find') },
  { id: 'edit.nudge', keys: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'], label: 'Nudge 1px', group: 'Edit', run: (e) => nudge(e, 1), edit: true },
  { id: 'edit.nudge10', keys: ['Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowUp', 'Shift+ArrowDown'], label: 'Nudge 10px', group: 'Edit', run: (e) => nudge(e, 10), edit: true },
  { id: 'edit.lock', keys: ['Mod+K'], label: 'Lock / Unlock', group: 'Edit', run: () => toggleLock(), edit: true },
  { id: 'edit.hide', keys: ['Mod+Alt+H'], label: 'Hide / Show', group: 'Edit', run: () => toggleHidden(), edit: true },
  { id: 'escape', keys: ['Escape'], label: 'Deselect / exit container', group: 'Edit', run: () => runCommand('escape') },

  { id: 'view.zoomIn', keys: ['Mod+=', 'Mod++'], label: 'Zoom In', group: 'View', run: () => runCommand('view.zoomIn'), global: true },
  { id: 'view.zoomOut', keys: ['Mod+-'], label: 'Zoom Out', group: 'View', run: () => runCommand('view.zoomOut'), global: true },
  { id: 'view.zoomFit', keys: ['Mod+0', 'Shift+1'], label: 'Zoom to Fit', group: 'View', run: () => runCommand('view.zoomFit') },
  { id: 'view.zoom100', keys: ['Mod+1'], label: 'Zoom to 100%', group: 'View', run: () => runCommand('view.zoom100') },
  { id: 'view.zoomSel', keys: ['Shift+2'], label: 'Zoom to Selection', group: 'View', run: () => zoomToSelection() },
  { id: 'view.toggleGrid', keys: ["Mod+'"], label: 'Show Grid', group: 'View', run: () => runCommand('view.toggleGrid') },
  { id: 'view.toggleRulers', keys: ['Mod+Alt+Shift+R'], label: 'Show Rulers', group: 'View', run: () => runCommand('view.toggleRulers') },
  { id: 'view.toggleLeftPanels', keys: ['Mod+Alt+['], label: 'Toggle Left Panels', group: 'View', run: () => runCommand('view.toggleLeftPanels') },
  { id: 'view.toggleRightPanels', keys: ['Mod+Alt+]'], label: 'Toggle Right Panels', group: 'View', run: () => runCommand('view.toggleRightPanels') },
  { id: 'view.pan', keys: ['Space'], label: 'Pan (hold and drag)', group: 'View', run: () => undefined, displayOnly: true },

  { id: 'arrange.group', keys: ['Mod+G'], label: 'Group', group: 'Arrange', run: () => runCommand('arrange.group'), edit: true },
  { id: 'arrange.ungroup', keys: ['Mod+Shift+G'], label: 'Ungroup', group: 'Arrange', run: () => runCommand('arrange.ungroup'), edit: true },
  { id: 'arrange.bringToFront', keys: ['Mod+Shift+]'], label: 'Bring to Front', group: 'Arrange', run: () => runCommand('arrange.bringToFront'), edit: true },
  { id: 'arrange.sendToBack', keys: ['Mod+Shift+['], label: 'Send to Back', group: 'Arrange', run: () => runCommand('arrange.sendToBack'), edit: true },
  { id: 'arrange.bringForward', keys: ['Mod+]'], label: 'Bring Forward', group: 'Arrange', run: () => runCommand('arrange.bringForward'), edit: true },
  { id: 'arrange.sendBackward', keys: ['Mod+['], label: 'Send Backward', group: 'Arrange', run: () => runCommand('arrange.sendBackward'), edit: true },
  { id: 'align.left', keys: ['Mod+Alt+L'], label: 'Align Left', group: 'Arrange', run: () => alignSelection('left'), edit: true },
  { id: 'align.center', keys: ['Mod+Alt+C'], label: 'Align Center', group: 'Arrange', run: () => alignSelection('center'), edit: true },
  { id: 'align.right', keys: ['Mod+Alt+R'], label: 'Align Right', group: 'Arrange', run: () => alignSelection('right'), edit: true },
  { id: 'align.top', keys: ['Mod+Alt+T'], label: 'Align Top', group: 'Arrange', run: () => alignSelection('top'), edit: true },
  { id: 'align.middle', keys: ['Mod+Alt+M'], label: 'Align Middle', group: 'Arrange', run: () => alignSelection('middle'), edit: true },
  { id: 'align.bottom', keys: ['Mod+Alt+B'], label: 'Align Bottom', group: 'Arrange', run: () => alignSelection('bottom'), edit: true },
  { id: 'distribute.h', keys: ['Mod+Shift+H'], label: 'Distribute Horizontally', group: 'Arrange', run: () => distributeSelection('horizontal'), edit: true },
  { id: 'distribute.v', keys: ['Mod+Shift+U'], label: 'Distribute Vertically', group: 'Arrange', run: () => distributeSelection('vertical'), edit: true },

  { id: 'tool.select', keys: ['V'], label: 'Select Tool', group: 'Tools', run: tool('select') },
  { id: 'tool.connect', keys: ['E', 'Mod+E'], label: 'Connector Tool', group: 'Tools', run: tool('connect'), edit: true },
  { id: 'tool.box', keys: ['R'], label: 'Rectangle', group: 'Tools', run: tool('box'), edit: true },
  { id: 'tool.ellipse', keys: ['O'], label: 'Ellipse', group: 'Tools', run: tool('ellipse'), edit: true },
  { id: 'tool.label', keys: ['T'], label: 'Text', group: 'Tools', run: tool('label'), edit: true },
  { id: 'tool.line', keys: ['L'], label: 'Line', group: 'Tools', run: tool('line'), edit: true },
  { id: 'tool.image', keys: ['I'], label: 'Image', group: 'Tools', run: tool('image'), edit: true },
  { id: 'tool.hotspot', keys: ['Shift+H'], label: 'Hotspot', group: 'Tools', run: tool('hotspot'), edit: true },
  { id: 'tool.pan', keys: ['H'], label: 'Hand (pan)', group: 'Tools', run: tool('pan') },
  { id: 'tool.comment', keys: ['C'], label: 'Comment', group: 'Tools', run: tool('comment') },

  { id: 'publish.preview', keys: ['F5', 'Mod+.'], label: 'Preview', group: 'Publish', run: () => openPreview(), global: true },
  { id: 'publish.share', keys: ['Mod+Shift+P'], label: 'Share / Publish', group: 'Publish', run: () => runCommand('publish.share') },
  { id: 'help.shortcuts', keys: ['Mod+/', 'F1'], label: 'Keyboard Shortcuts', group: 'Help', run: () => runCommand('help.shortcuts'), global: true },
];

export function shortcutFor(id: string): string | undefined {
  return SHORTCUTS.find((s) => s.id === id)?.keys[0];
}

function nudge(e: KeyboardEvent, step: number) {
  const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
  const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
  if (getSelection().length) moveSelectionBy(dx, dy, undefined, 'nudge');
}

function keyMatches(e: KeyboardEvent, combo: string): boolean {
  if (combo === 'Space') return e.code === 'Space';
  if (combo === 'Mod++') return (e.ctrlKey || e.metaKey) && e.key === '+';
  if (combo === 'Mod+=') return (e.ctrlKey || e.metaKey) && !e.altKey && (e.key === '=' || e.code === 'Equal');
  if (combo === 'Mod+-') return (e.ctrlKey || e.metaKey) && !e.altKey && (e.key === '-' || e.code === 'Minus');
  if (combo.endsWith('+[') || combo.endsWith('+]') || combo.endsWith("+'") || combo.endsWith('+.') || combo.endsWith('+/')) {
    const ch = combo.slice(-1);
    const codes: Record<string, string> = { '[': 'BracketLeft', ']': 'BracketRight', "'": 'Quote', '.': 'Period', '/': 'Slash' };
    const mods = combo.slice(0, -2);
    const want = { mod: mods.includes('Mod'), shift: mods.includes('Shift'), alt: mods.includes('Alt') };
    return e.code === codes[ch] && want.mod === (e.ctrlKey || e.metaKey) && want.shift === e.shiftKey && want.alt === e.altKey;
  }
  if (combo === 'Shift+1' || combo === 'Shift+2') return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === `Digit${combo.slice(-1)}`;
  return matches(e, combo);
}

/** Find the shortcut for an event (exported for tests). */
export function findShortcut(e: KeyboardEvent): Shortcut | undefined {
  for (const s of SHORTCUTS) if (!s.displayOnly && s.keys.some((k) => keyMatches(e, k))) return s;
  return undefined;
}

/** Install global keyboard and clipboard handlers. Returns an uninstall function. */
export function installKeyboard(root: () => HTMLElement | null): () => void {
  const owns = (target: EventTarget | null) => {
    const r = root();
    if (!r) return false;
    // Ignore events from other apps' UI (e.g. host dialogs) but accept body focus.
    return target === document.body || target === document.documentElement || (target instanceof Node && r.contains(target)) || target === null;
  };
  const down = (e: KeyboardEvent) => {
    if (!owns(e.target)) return;
    if (useUi.getState().dialogs.length && e.key !== 'F5') return;
    const s = findShortcut(e);
    if (!s) return;
    const typing = isTyping(e.target);
    if (typing && !s.global) return;
    if (useUi.getState().textEdit && !s.global) return;
    if (s.edit && useDocStore.getState().readOnly) return;
    if (!useDocStore.getState().project && s.group !== 'File' && s.group !== 'Help') return;
    e.preventDefault();
    s.run(e);
  };
  const copy = (e: ClipboardEvent) => {
    if (!owns(e.target) || isTyping(e.target) || useUi.getState().dialogs.length) return;
    const data = copySelectionData();
    if (!data) return;
    setMemoryClipboard(data);
    e.clipboardData?.setData('text/plain', serializeClipboard(data));
    e.preventDefault();
    if (e.type === 'cut' && !useDocStore.getState().readOnly) deleteSelection();
  };
  const paste = (e: ClipboardEvent) => {
    if (!owns(e.target) || isTyping(e.target) || useUi.getState().dialogs.length) return;
    if (useDocStore.getState().readOnly || !useDocStore.getState().project) return;
    e.preventDefault();
    void pasteFromClipboard(readPasteEvent(e));
  };
  window.addEventListener('keydown', down);
  document.addEventListener('copy', copy);
  document.addEventListener('cut', copy);
  document.addEventListener('paste', paste);
  return () => {
    window.removeEventListener('keydown', down);
    document.removeEventListener('copy', copy);
    document.removeEventListener('cut', copy);
    document.removeEventListener('paste', paste);
  };
}
