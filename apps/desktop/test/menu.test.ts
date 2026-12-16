import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { buildMenuTemplate, commandIds, MENU_LABELS, type MenuState } from '../src/main/menu-template';
import { ACCELERATORS, commandForKey, matchesAccelerator, shouldDropMenuCommand } from '../src/shared/accelerators';

const base: MenuState = { platform: 'linux', isDev: false, locale: 'en', recent: [], signedIn: false, hasDocument: true };
const actions = () => ({ command: vi.fn(), openRecent: vi.fn(), clearRecent: vi.fn(), openWebsite: vi.fn() });

function find(items: MenuItemConstructorOptions[], id: string): MenuItemConstructorOptions | undefined {
  for (const it of items) {
    if (it.id === id) return it;
    if (Array.isArray(it.submenu)) {
      const hit = find(it.submenu, id);
      if (hit) return hit;
    }
  }
  return undefined;
}

describe('menu template', () => {
  it('has the expected top-level menus on Windows/Linux', () => {
    const tpl = buildMenuTemplate(base, actions());
    expect(tpl.map((m) => m.label)).toEqual(['File', 'Edit', 'View', 'Arrange', 'Project', 'Publish', 'Account', 'Help']);
  });

  it('adds the app and window menus on macOS', () => {
    const tpl = buildMenuTemplate({ ...base, platform: 'darwin' }, actions());
    expect(tpl[0].label).toBe('Prototyle');
    expect(tpl.map((m) => m.id)).toContain('menu.window');
    expect(find(tpl, 'app.settings')).toBeDefined();
    // About lives in the app menu on macOS, not in Help.
    expect(find(tpl.slice(1), 'help.about')).toBeUndefined();
  });

  it('covers every editor command', () => {
    const ids = commandIds(buildMenuTemplate(base, actions()));
    for (const cmd of [
      'file.new', 'file.open', 'file.save', 'file.saveAs', 'file.import', 'file.exportHtml', 'file.exportImage', 'file.exportPdf', 'file.exportSpec', 'file.close',
      'edit.undo', 'edit.redo', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.duplicate', 'edit.delete', 'edit.selectAll', 'edit.find',
      'view.zoomIn', 'view.zoomOut', 'view.zoomFit', 'view.zoom100', 'view.toggleGrid', 'view.toggleRulers', 'view.toggleLeftPanels', 'view.toggleRightPanels',
      'arrange.group', 'arrange.ungroup', 'arrange.bringToFront', 'arrange.sendToBack', 'arrange.bringForward', 'arrange.sendBackward',
      'project.adaptiveViews', 'project.variables', 'project.styles', 'project.noteFields', 'project.settings',
      'publish.preview', 'publish.share', 'publish.versions', 'help.shortcuts', 'help.about', 'account.signIn', 'app.settings',
    ]) {
      expect(ids).toContain(cmd);
    }
  });

  it('sends the command when an item is clicked', () => {
    const a = actions();
    const tpl = buildMenuTemplate(base, a);
    (find(tpl, 'file.save')!.click as () => void)();
    expect(a.command).toHaveBeenCalledWith('file.save');
    expect(find(tpl, 'file.save')!.accelerator).toBe('CmdOrCtrl+S');
  });

  it('lists recent files and clears them', () => {
    const a = actions();
    const tpl = buildMenuTemplate({ ...base, recent: [{ path: '/x/a.prototyle', name: 'a', openedAt: '' }] }, a);
    (find(tpl, 'recent:/x/a.prototyle')!.click as () => void)();
    expect(a.openRecent).toHaveBeenCalledWith('/x/a.prototyle');
    (find(tpl, 'recent.clear')!.click as () => void)();
    expect(a.clearRecent).toHaveBeenCalled();
    expect(find(buildMenuTemplate(base, a), 'recent.none')?.enabled).toBe(false);
  });

  it('shows dev tools only in development', () => {
    expect(find(buildMenuTemplate(base, actions()), 'dev.tools')).toBeUndefined();
    expect(find(buildMenuTemplate({ ...base, isDev: true }, actions()), 'dev.tools')?.role).toBe('toggleDevTools');
  });

  it('disables document commands without an open project and switches account item', () => {
    const tpl = buildMenuTemplate({ ...base, hasDocument: false, signedIn: true }, actions());
    expect(find(tpl, 'file.save')?.enabled).toBe(false);
    expect(find(tpl, 'file.new')?.enabled).toBeUndefined();
    expect(find(tpl, 'account.signOut')).toBeDefined();
    expect(find(tpl, 'account.signIn')).toBeUndefined();
  });

  it('is localised', () => {
    const tpl = buildMenuTemplate({ ...base, locale: 'zh-CN' }, actions());
    expect(tpl[0].label).toBe('文件');
    expect(Object.keys(MENU_LABELS['zh-CN'])).toEqual(Object.keys(MENU_LABELS.en));
  });
});

describe('accelerators', () => {
  const key = (code: string, mods: Partial<{ ctrl: boolean; meta: boolean; shift: boolean; alt: boolean }> = {}) => ({
    code,
    ctrlKey: !!mods.ctrl,
    metaKey: !!mods.meta,
    shiftKey: !!mods.shift,
    altKey: !!mods.alt,
  });

  it('matches CmdOrCtrl per platform', () => {
    expect(matchesAccelerator('CmdOrCtrl+S', key('KeyS', { ctrl: true }), false)).toBe(true);
    expect(matchesAccelerator('CmdOrCtrl+S', key('KeyS', { meta: true }), true)).toBe(true);
    expect(matchesAccelerator('CmdOrCtrl+S', key('KeyS', { ctrl: true }), true)).toBe(false);
    expect(matchesAccelerator('CmdOrCtrl+Shift+]', key('BracketRight', { ctrl: true, shift: true }), false)).toBe(true);
    expect(matchesAccelerator('F5', key('F5'), false)).toBe(true);
  });

  it('maps keys to commands', () => {
    expect(commandForKey(key('KeyZ', { ctrl: true, shift: true }), false)).toBe('edit.redo');
    expect(commandForKey(key('KeyY', { ctrl: true }), false)).toBe('edit.redo');
    expect(commandForKey(key('Equal', { meta: true }), true)).toBe('view.zoomIn');
    expect(commandForKey(key('KeyQ'), false)).toBeNull();
    // Every accelerator resolves back to its own command (no two commands share a shortcut).
    const seen = new Set(Object.values(ACCELERATORS));
    expect(seen.size).toBe(Object.keys(ACCELERATORS).length);
  });

  it('drops a menu command the page already handled', () => {
    const now = 1000;
    const recent = (o: Partial<{ defaultPrevented: boolean; editableTarget: boolean; at: number }>) => ({
      command: 'edit.paste' as const,
      at: o.at ?? 990,
      defaultPrevented: !!o.defaultPrevented,
      editableTarget: !!o.editableTarget,
    });
    expect(shouldDropMenuCommand('edit.paste', recent({ defaultPrevented: true }), now, false)).toBe(true);
    expect(shouldDropMenuCommand('edit.paste', recent({ editableTarget: true }), now, false)).toBe(true);
    // macOS text fields rely on the menu for editing commands.
    expect(shouldDropMenuCommand('edit.paste', recent({ editableTarget: true }), now, true)).toBe(false);
    expect(shouldDropMenuCommand('edit.paste', recent({}), now, false)).toBe(false);
    expect(shouldDropMenuCommand('edit.paste', recent({ defaultPrevented: true, at: 100 }), now, false)).toBe(false);
    expect(shouldDropMenuCommand('edit.copy', recent({ defaultPrevented: true }), now, false)).toBe(false);
    expect(shouldDropMenuCommand('edit.paste', null, now, false)).toBe(false);
  });
});
