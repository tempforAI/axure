import type { MenuItemConstructorOptions } from 'electron';
import type { RecentFile } from '../shared/ipc';
import { ACCELERATORS, type AppCommand } from '../shared/accelerators';

export type MenuLocale = 'zh-CN' | 'en';

const EN = {
  file: 'File',
  new: 'New',
  open: 'Open…',
  openRecent: 'Open Recent',
  noRecent: 'No Recent Files',
  clearRecent: 'Clear Recent',
  save: 'Save',
  saveAs: 'Save As…',
  import: 'Import…',
  export: 'Export',
  exportHtml: 'HTML…',
  exportImage: 'Image…',
  exportPdf: 'PDF…',
  exportSpec: 'Specification…',
  close: 'Close Project',
  settings: 'Settings…',
  preferences: 'Preferences…',
  quit: 'Quit',
  edit: 'Edit',
  undo: 'Undo',
  redo: 'Redo',
  cut: 'Cut',
  copy: 'Copy',
  paste: 'Paste',
  duplicate: 'Duplicate',
  delete: 'Delete',
  selectAll: 'Select All',
  find: 'Find…',
  view: 'View',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  zoomFit: 'Zoom to Fit',
  zoom100: 'Actual Size',
  grid: 'Show Grid',
  rulers: 'Show Rulers',
  leftPanels: 'Toggle Left Panels',
  rightPanels: 'Toggle Right Panels',
  fullscreen: 'Toggle Full Screen',
  reload: 'Reload',
  devTools: 'Developer Tools',
  arrange: 'Arrange',
  group: 'Group',
  ungroup: 'Ungroup',
  bringToFront: 'Bring to Front',
  bringForward: 'Bring Forward',
  sendBackward: 'Send Backward',
  sendToBack: 'Send to Back',
  project: 'Project',
  adaptiveViews: 'Adaptive Views…',
  variables: 'Global Variables…',
  styles: 'Widget Styles…',
  noteFields: 'Note Fields…',
  projectSettings: 'Project Settings…',
  publish: 'Publish',
  preview: 'Preview',
  share: 'Share…',
  versions: 'Version History…',
  account: 'Account',
  signIn: 'Sign In…',
  signOut: 'Sign Out',
  window: 'Window',
  help: 'Help',
  shortcuts: 'Keyboard Shortcuts',
  website: 'Prototyle Website',
  about: 'About Prototyle',
  services: 'Services',
  hide: 'Hide Prototyle',
  hideOthers: 'Hide Others',
  unhide: 'Show All',
};

const ZH: typeof EN = {
  file: '文件',
  new: '新建',
  open: '打开…',
  openRecent: '最近打开',
  noRecent: '没有最近文件',
  clearRecent: '清除最近记录',
  save: '保存',
  saveAs: '另存为…',
  import: '导入…',
  export: '导出',
  exportHtml: 'HTML…',
  exportImage: '图片…',
  exportPdf: 'PDF…',
  exportSpec: '说明文档…',
  close: '关闭项目',
  settings: '设置…',
  preferences: '偏好设置…',
  quit: '退出',
  edit: '编辑',
  undo: '撤销',
  redo: '重做',
  cut: '剪切',
  copy: '复制',
  paste: '粘贴',
  duplicate: '创建副本',
  delete: '删除',
  selectAll: '全选',
  find: '查找…',
  view: '视图',
  zoomIn: '放大',
  zoomOut: '缩小',
  zoomFit: '适合窗口',
  zoom100: '实际大小',
  grid: '显示网格',
  rulers: '显示标尺',
  leftPanels: '切换左侧面板',
  rightPanels: '切换右侧面板',
  fullscreen: '切换全屏',
  reload: '重新加载',
  devTools: '开发者工具',
  arrange: '排列',
  group: '组合',
  ungroup: '取消组合',
  bringToFront: '置于顶层',
  bringForward: '上移一层',
  sendBackward: '下移一层',
  sendToBack: '置于底层',
  project: '项目',
  adaptiveViews: '自适应视图…',
  variables: '全局变量…',
  styles: '元件样式…',
  noteFields: '注释字段…',
  projectSettings: '项目设置…',
  publish: '发布',
  preview: '预览',
  share: '分享…',
  versions: '版本历史…',
  account: '账户',
  signIn: '登录…',
  signOut: '退出登录',
  window: '窗口',
  help: '帮助',
  shortcuts: '键盘快捷键',
  website: 'Prototyle 官网',
  about: '关于 Prototyle',
  services: '服务',
  hide: '隐藏 Prototyle',
  hideOthers: '隐藏其他',
  unhide: '全部显示',
};

export type MenuLabels = typeof EN;
export const MENU_LABELS: Record<MenuLocale, MenuLabels> = { en: EN, 'zh-CN': ZH };

export const WEBSITE_URL = 'https://prototyle.com';

export interface MenuState {
  platform: NodeJS.Platform;
  isDev: boolean;
  locale: MenuLocale;
  recent: RecentFile[];
  signedIn: boolean;
  /** True while a project is open in the focused window; enables document commands. */
  hasDocument: boolean;
}

export interface MenuActions {
  command(cmd: AppCommand): void;
  openRecent(path: string): void;
  clearRecent(): void;
  openWebsite(): void;
}

/** Build the native menu template for the platform. Pure: no Electron runtime calls. */
export function buildMenuTemplate(state: MenuState, actions: MenuActions): MenuItemConstructorOptions[] {
  const L = MENU_LABELS[state.locale] ?? EN;
  const mac = state.platform === 'darwin';
  const doc = state.hasDocument;

  const cmd = (label: string, command: AppCommand, opts: Partial<MenuItemConstructorOptions> = {}): MenuItemConstructorOptions => {
    const accelerator = ACCELERATORS[command];
    return {
      id: command,
      label,
      ...(accelerator ? { accelerator } : {}),
      click: () => actions.command(command),
      ...opts,
    };
  };
  const sep: MenuItemConstructorOptions = { type: 'separator' };

  const recentItems: MenuItemConstructorOptions[] = state.recent.length
    ? [
        ...state.recent.map((r) => ({ id: `recent:${r.path}`, label: r.name, sublabel: r.path, click: () => actions.openRecent(r.path) })),
        sep,
        { id: 'recent.clear', label: L.clearRecent, click: () => actions.clearRecent() },
      ]
    : [{ id: 'recent.none', label: L.noRecent, enabled: false }];

  const fileMenu: MenuItemConstructorOptions = {
    id: 'menu.file',
    label: L.file,
    submenu: [
      cmd(L.new, 'file.new'),
      cmd(L.open, 'file.open'),
      { id: 'file.openRecent', label: L.openRecent, submenu: recentItems },
      sep,
      cmd(L.save, 'file.save', { enabled: doc }),
      cmd(L.saveAs, 'file.saveAs', { enabled: doc }),
      sep,
      cmd(L.import, 'file.import'),
      {
        id: 'file.export',
        label: L.export,
        enabled: doc,
        submenu: [cmd(L.exportHtml, 'file.exportHtml'), cmd(L.exportImage, 'file.exportImage'), cmd(L.exportPdf, 'file.exportPdf'), cmd(L.exportSpec, 'file.exportSpec')],
      },
      sep,
      cmd(L.close, 'file.close', { enabled: doc }),
      ...(mac ? [] : [sep, cmd(L.settings, 'app.settings'), sep, { id: 'app.quit', label: L.quit, role: 'quit' as const, accelerator: 'Ctrl+Q' }]),
    ],
  };

  const editMenu: MenuItemConstructorOptions = {
    id: 'menu.edit',
    label: L.edit,
    submenu: [
      cmd(L.undo, 'edit.undo'),
      cmd(L.redo, 'edit.redo', mac ? {} : { accelerator: 'Ctrl+Y' }),
      sep,
      cmd(L.cut, 'edit.cut'),
      cmd(L.copy, 'edit.copy'),
      cmd(L.paste, 'edit.paste'),
      cmd(L.duplicate, 'edit.duplicate', { enabled: doc }),
      // No accelerator: a bare Delete/Backspace shortcut would compete with text fields.
      cmd(L.delete, 'edit.delete', { enabled: doc }),
      sep,
      cmd(L.selectAll, 'edit.selectAll'),
      cmd(L.find, 'edit.find', { enabled: doc }),
    ],
  };

  const viewMenu: MenuItemConstructorOptions = {
    id: 'menu.view',
    label: L.view,
    submenu: [
      cmd(L.zoomIn, 'view.zoomIn', { enabled: doc }),
      cmd(L.zoomOut, 'view.zoomOut', { enabled: doc }),
      cmd(L.zoom100, 'view.zoom100', { enabled: doc }),
      cmd(L.zoomFit, 'view.zoomFit', { enabled: doc }),
      sep,
      cmd(L.grid, 'view.toggleGrid', { enabled: doc }),
      cmd(L.rulers, 'view.toggleRulers', { enabled: doc }),
      sep,
      cmd(L.leftPanels, 'view.toggleLeftPanels', { enabled: doc }),
      cmd(L.rightPanels, 'view.toggleRightPanels', { enabled: doc }),
      sep,
      { id: 'view.fullscreen', label: L.fullscreen, role: 'togglefullscreen' },
      ...(state.isDev
        ? [sep, { id: 'dev.reload', label: L.reload, role: 'reload' as const }, { id: 'dev.tools', label: L.devTools, role: 'toggleDevTools' as const }]
        : []),
    ],
  };

  const arrangeMenu: MenuItemConstructorOptions = {
    id: 'menu.arrange',
    label: L.arrange,
    enabled: doc,
    submenu: [
      cmd(L.group, 'arrange.group', { enabled: doc }),
      cmd(L.ungroup, 'arrange.ungroup', { enabled: doc }),
      sep,
      cmd(L.bringToFront, 'arrange.bringToFront', { enabled: doc }),
      cmd(L.bringForward, 'arrange.bringForward', { enabled: doc }),
      cmd(L.sendBackward, 'arrange.sendBackward', { enabled: doc }),
      cmd(L.sendToBack, 'arrange.sendToBack', { enabled: doc }),
    ],
  };

  const projectMenu: MenuItemConstructorOptions = {
    id: 'menu.project',
    label: L.project,
    submenu: [
      cmd(L.adaptiveViews, 'project.adaptiveViews', { enabled: doc }),
      cmd(L.variables, 'project.variables', { enabled: doc }),
      cmd(L.styles, 'project.styles', { enabled: doc }),
      cmd(L.noteFields, 'project.noteFields', { enabled: doc }),
      sep,
      cmd(L.projectSettings, 'project.settings', { enabled: doc }),
    ],
  };

  const publishMenu: MenuItemConstructorOptions = {
    id: 'menu.publish',
    label: L.publish,
    submenu: [cmd(L.preview, 'publish.preview', { enabled: doc }), cmd(L.share, 'publish.share', { enabled: doc }), sep, cmd(L.versions, 'publish.versions', { enabled: doc })],
  };

  const accountMenu: MenuItemConstructorOptions = {
    id: 'menu.account',
    label: L.account,
    submenu: [state.signedIn ? cmd(L.signOut, 'account.signOut') : cmd(L.signIn, 'account.signIn')],
  };

  const helpMenu: MenuItemConstructorOptions = {
    id: 'menu.help',
    label: L.help,
    role: 'help',
    submenu: [
      cmd(L.shortcuts, 'help.shortcuts'),
      { id: 'help.website', label: L.website, click: () => actions.openWebsite() },
      ...(mac ? [] : [sep, cmd(L.about, 'help.about')]),
    ],
  };

  const template: MenuItemConstructorOptions[] = [];
  if (mac) {
    template.push({
      id: 'menu.app',
      label: 'Prototyle',
      submenu: [
        cmd(L.about, 'help.about'),
        sep,
        cmd(L.preferences, 'app.settings'),
        sep,
        { label: L.services, role: 'services' },
        sep,
        { label: L.hide, role: 'hide' },
        { label: L.hideOthers, role: 'hideOthers' },
        { label: L.unhide, role: 'unhide' },
        sep,
        { id: 'app.quit', label: `${L.quit} Prototyle`, role: 'quit' },
      ],
    });
  }
  template.push(fileMenu, editMenu, viewMenu, arrangeMenu, projectMenu, publishMenu, accountMenu);
  if (mac) template.push({ id: 'menu.window', label: L.window, role: 'windowMenu' });
  template.push(helpMenu);
  return template;
}

/** Collect every command id reachable from a template (used by tests). */
export function commandIds(template: MenuItemConstructorOptions[]): string[] {
  const out: string[] = [];
  const walk = (items: MenuItemConstructorOptions[]) => {
    for (const it of items) {
      if (it.id && it.click && !it.id.startsWith('recent') && !it.id.startsWith('help.website')) out.push(it.id);
      if (Array.isArray(it.submenu)) walk(it.submenu);
    }
  };
  walk(template);
  return out;
}
