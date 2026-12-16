import type { MenuCommand } from './editor-contract';
import type { DesktopCommand } from './ipc';

export type AppCommand = MenuCommand | DesktopCommand;

/**
 * Keyboard shortcuts of the native menus. They mirror the editor's own shortcuts. The page always
 * sees the key first; the renderer drops the menu's copy of a shortcut the page already handled
 * (see `shouldDropMenuCommand`), so a command never runs twice whatever the platform does.
 */
export const ACCELERATORS: Partial<Record<AppCommand, string>> = {
  'file.new': 'CmdOrCtrl+N',
  'file.open': 'CmdOrCtrl+O',
  'file.save': 'CmdOrCtrl+S',
  'file.saveAs': 'CmdOrCtrl+Shift+S',
  'file.import': 'CmdOrCtrl+I',
  'file.exportHtml': 'CmdOrCtrl+Shift+E',
  'file.close': 'CmdOrCtrl+W',
  'edit.undo': 'CmdOrCtrl+Z',
  'edit.redo': 'CmdOrCtrl+Shift+Z',
  'edit.cut': 'CmdOrCtrl+X',
  'edit.copy': 'CmdOrCtrl+C',
  'edit.paste': 'CmdOrCtrl+V',
  'edit.duplicate': 'CmdOrCtrl+D',
  'edit.selectAll': 'CmdOrCtrl+A',
  'edit.find': 'CmdOrCtrl+F',
  'view.zoomIn': 'CmdOrCtrl+=',
  'view.zoomOut': 'CmdOrCtrl+-',
  'view.zoom100': 'CmdOrCtrl+0',
  'view.zoomFit': 'CmdOrCtrl+Shift+0',
  'view.toggleGrid': "CmdOrCtrl+'",
  'view.toggleRulers': 'CmdOrCtrl+Shift+R',
  'view.toggleLeftPanels': 'CmdOrCtrl+Alt+[',
  'view.toggleRightPanels': 'CmdOrCtrl+Alt+]',
  'arrange.group': 'CmdOrCtrl+G',
  'arrange.ungroup': 'CmdOrCtrl+Shift+G',
  'arrange.bringToFront': 'CmdOrCtrl+Shift+]',
  'arrange.sendToBack': 'CmdOrCtrl+Shift+[',
  'arrange.bringForward': 'CmdOrCtrl+]',
  'arrange.sendBackward': 'CmdOrCtrl+[',
  'publish.preview': 'F5',
  'publish.share': 'F6',
  'help.shortcuts': 'CmdOrCtrl+/',
  'app.settings': 'CmdOrCtrl+,',
};

/** Commands that have a native text-editing equivalent inside inputs. */
export const NATIVE_EDIT: Partial<Record<AppCommand, 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll'>> = {
  'edit.undo': 'undo',
  'edit.redo': 'redo',
  'edit.cut': 'cut',
  'edit.copy': 'copy',
  'edit.paste': 'paste',
  'edit.selectAll': 'selectAll',
};

export interface KeyLike {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const CODE_FOR: Record<string, string> = {
  '=': 'Equal',
  '+': 'Equal',
  '-': 'Minus',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  "'": 'Quote',
  '/': 'Slash',
  ',': 'Comma',
  '.': 'Period',
  ';': 'Semicolon',
  '`': 'Backquote',
  '\\': 'Backslash',
};

function keyCode(key: string): string {
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return key;
  return CODE_FOR[key] ?? key;
}

/** Does a keyboard event match an Electron accelerator string? */
export function matchesAccelerator(accelerator: string, e: KeyLike, mac: boolean): boolean {
  // Split on '+' but keep a literal '+' key ("CmdOrCtrl+Plus" style is not used here).
  const parts = accelerator.split('+');
  const key = parts.pop() ?? '';
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  const wantPrimary = mods.has('cmdorctrl') || mods.has('commandorcontrol');
  const wantCtrl = mods.has('ctrl') || mods.has('control') || (wantPrimary && !mac);
  const wantMeta = mods.has('cmd') || mods.has('command') || mods.has('super') || (wantPrimary && mac);
  if (e.ctrlKey !== wantCtrl || e.metaKey !== wantMeta) return false;
  if (e.shiftKey !== mods.has('shift')) return false;
  if (e.altKey !== (mods.has('alt') || mods.has('option'))) return false;
  return e.code === keyCode(key);
}

/** Which command (if any) a key press corresponds to. */
export function commandForKey(e: KeyLike, mac: boolean): AppCommand | null {
  for (const [cmd, acc] of Object.entries(ACCELERATORS) as Array<[AppCommand, string]>) {
    if (matchesAccelerator(acc, e, mac)) return cmd;
  }
  if (!mac && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.code === 'KeyY') return 'edit.redo';
  return null;
}

export interface RecentKey {
  command: AppCommand;
  at: number;
  defaultPrevented: boolean;
  editableTarget: boolean;
}

/**
 * A menu command that arrives right after the page saw the same shortcut is a duplicate when the page
 * already acted on it: the editor called preventDefault, or (outside macOS, where text fields handle
 * edit keys themselves) the key went to a text field.
 */
export function shouldDropMenuCommand(cmd: AppCommand, recent: RecentKey | null, now: number, mac: boolean, windowMs = 400): boolean {
  if (!recent || recent.command !== cmd || now - recent.at > windowMs) return false;
  if (recent.defaultPrevented) return true;
  return !mac && recent.editableTarget && cmd in NATIVE_EDIT;
}
