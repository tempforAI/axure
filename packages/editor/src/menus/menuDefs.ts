/** Application menu definitions (File, Edit, View, Project, Arrange, Publish, Account, Help). */
import { FileDown, FilePlus, FolderOpen, Redo2, Save, Undo2 } from 'lucide-react';
import type { MenuEntry } from '../components';
import { getEnv } from '../context';
import { getLocale, setLocale, t } from '../i18n';
import { apply, getSelection, openDialog, useDocStore, useUi } from '../store';
import { alignSelection, convertSelectionToDynamicPanel, convertSelectionToMaster, convertSelectionToRepeater, distributeSelection, newMaster, newPage, openPreview, runCommand, toggleHidden, toggleLock, zoomToSelection } from '../commands';
import { keyLabel } from './keys';
import { shortcutFor } from './shortcuts';

const sc = (id: string) => {
  const k = shortcutFor(id);
  return k ? keyLabel(k) : undefined;
};

export interface TopMenu {
  id: string;
  label: string;
  items(): MenuEntry[];
}

export function menuBarMenus(): TopMenu[] {
  const doc = useDocStore.getState();
  const hasDoc = !!doc.project;
  const ro = doc.readOnly || !hasDoc;
  const sel = getSelection().length;
  const ui = useUi.getState();
  const env = getEnv();
  const settings = doc.project?.settings;
  const setSetting = (k: 'snapToGrid' | 'snapToGuides' | 'snapToWidgets', v: boolean) => apply(t('Snap Settings'), (p) => void (p.settings[k] = v));
  return [
    {
      id: 'file',
      label: 'File',
      items: () => [
        { label: t('New Project'), icon: FilePlus, shortcut: sc('file.new'), onSelect: () => runCommand('file.new') },
        { label: t('Open…'), icon: FolderOpen, shortcut: sc('file.open'), onSelect: () => runCommand('file.open') },
        { label: t('Open Recent…'), onSelect: () => openDialog('open', { tab: 'recent' }) },
        { label: t('Import Project File…'), onSelect: () => runCommand('file.import') },
        'separator',
        { label: t('Save'), icon: Save, shortcut: sc('file.save'), disabled: ro, onSelect: () => runCommand('file.save') },
        { label: env.storage.kind === 'file' ? t('Save As…') : t('Save a Copy…'), shortcut: sc('file.saveAs'), disabled: !hasDoc, onSelect: () => runCommand('file.saveAs') },
        { label: t('Download Project File'), icon: FileDown, disabled: !hasDoc, onSelect: () => void import('../dialogs/fileActions').then((m) => m.downloadProjectFile()) },
        'separator',
        {
          label: t('Export'),
          disabled: !hasDoc,
          submenu: [
            { label: t('HTML Prototype (ZIP)…'), onSelect: () => openDialog('export', { format: 'html' }) },
            { label: t('Single HTML File…'), onSelect: () => openDialog('export', { format: 'single' }) },
            'separator',
            { label: t('Image (PNG)…'), onSelect: () => openDialog('export', { format: 'png' }) },
            { label: t('Image (JPEG)…'), onSelect: () => openDialog('export', { format: 'jpeg' }) },
            { label: t('Vector (SVG)…'), onSelect: () => openDialog('export', { format: 'svg' }) },
            { label: t('PDF…'), onSelect: () => openDialog('export', { format: 'pdf' }) },
            { label: t('Specification (Word/HTML)…'), onSelect: () => openDialog('export', { format: 'spec' }) },
          ],
        },
        { label: t('Version History…'), disabled: !hasDoc || !env.storage.listVersions, onSelect: () => runCommand('publish.versions') },
        'separator',
        { label: t('Close Project'), disabled: !hasDoc, onSelect: () => runCommand('file.close') },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: () => [
        { label: doc.undoLabel ? t('Undo {action}', { action: doc.undoLabel }) : t('Undo'), icon: Undo2, shortcut: sc('edit.undo'), disabled: ro || !doc.canUndo, onSelect: () => runCommand('edit.undo') },
        { label: doc.redoLabel ? t('Redo {action}', { action: doc.redoLabel }) : t('Redo'), icon: Redo2, shortcut: sc('edit.redo'), disabled: ro || !doc.canRedo, onSelect: () => runCommand('edit.redo') },
        'separator',
        { label: t('Cut'), shortcut: keyLabel('Mod+X'), disabled: ro || !sel, onSelect: () => runCommand('edit.cut') },
        { label: t('Copy'), shortcut: keyLabel('Mod+C'), disabled: !sel, onSelect: () => runCommand('edit.copy') },
        { label: t('Paste'), shortcut: keyLabel('Mod+V'), disabled: ro, onSelect: () => runCommand('edit.paste') },
        { label: t('Duplicate'), shortcut: sc('edit.duplicate'), disabled: ro || !sel, onSelect: () => runCommand('edit.duplicate') },
        { label: t('Delete'), shortcut: 'Del', disabled: ro || !sel, onSelect: () => runCommand('edit.delete') },
        'separator',
        { label: t('Select All'), shortcut: sc('edit.selectAll'), disabled: !hasDoc, onSelect: () => runCommand('edit.selectAll') },
        { label: t('Find & Replace…'), shortcut: sc('edit.find'), disabled: !hasDoc, onSelect: () => runCommand('edit.find') },
        'separator',
        { label: t('Lock / Unlock'), shortcut: sc('edit.lock'), disabled: ro || !sel, onSelect: () => toggleLock() },
        { label: t('Hide / Show'), shortcut: sc('edit.hide'), disabled: ro || !sel, onSelect: () => toggleHidden() },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: () => [
        { label: t('Zoom In'), shortcut: sc('view.zoomIn'), onSelect: () => runCommand('view.zoomIn') },
        { label: t('Zoom Out'), shortcut: sc('view.zoomOut'), onSelect: () => runCommand('view.zoomOut') },
        { label: t('Zoom to Fit'), shortcut: sc('view.zoomFit'), onSelect: () => runCommand('view.zoomFit') },
        { label: t('Zoom to 100%'), shortcut: sc('view.zoom100'), onSelect: () => runCommand('view.zoom100') },
        { label: t('Zoom to Selection'), shortcut: sc('view.zoomSel'), disabled: !sel, onSelect: () => zoomToSelection() },
        'separator',
        { label: t('Show Grid'), checked: ui.showGrid, shortcut: sc('view.toggleGrid'), onSelect: () => runCommand('view.toggleGrid') },
        { label: t('Show Rulers'), checked: ui.showRulers, shortcut: sc('view.toggleRulers'), onSelect: () => runCommand('view.toggleRulers') },
        { label: t('Show Interaction Badges'), checked: ui.showInteractionBadges, onSelect: () => useUi.setState({ showInteractionBadges: !ui.showInteractionBadges }) },
        { label: t('Show Note Badges'), checked: ui.showNoteBadges, onSelect: () => useUi.setState({ showNoteBadges: !ui.showNoteBadges }) },
        {
          label: t('Snap'),
          disabled: ro,
          submenu: [
            { label: t('Snap to Grid'), checked: !!settings?.snapToGrid, onSelect: () => setSetting('snapToGrid', !settings?.snapToGrid) },
            { label: t('Snap to Guides'), checked: !!settings?.snapToGuides, onSelect: () => setSetting('snapToGuides', !settings?.snapToGuides) },
            { label: t('Snap to Widgets'), checked: !!settings?.snapToWidgets, onSelect: () => setSetting('snapToWidgets', !settings?.snapToWidgets) },
          ],
        },
        'separator',
        { label: t('Left Panels'), checked: ui.leftOpen, shortcut: sc('view.toggleLeftPanels'), onSelect: () => runCommand('view.toggleLeftPanels') },
        { label: t('Right Panels'), checked: ui.rightOpen, shortcut: sc('view.toggleRightPanels'), onSelect: () => runCommand('view.toggleRightPanels') },
        'separator',
        {
          label: t('Theme'),
          submenu: [
            { label: t('Light'), checked: ui.theme === 'light', onSelect: () => setTheme('light') },
            { label: t('Dark'), checked: ui.theme === 'dark', onSelect: () => setTheme('dark') },
          ],
        },
        {
          label: t('Language'),
          submenu: [
            { label: '简体中文', checked: getLocale() === 'zh-CN', onSelect: () => setLocale('zh-CN') },
            { label: 'English', checked: getLocale() === 'en', onSelect: () => setLocale('en') },
          ],
        },
      ],
    },
    {
      id: 'project',
      label: 'Project',
      items: () => [
        { label: t('Add Page'), disabled: ro, onSelect: () => newPage() },
        { label: t('Add Master'), disabled: ro, onSelect: () => newMaster() },
        'separator',
        { label: t('Adaptive Views…'), disabled: !hasDoc, onSelect: () => runCommand('project.adaptiveViews') },
        { label: t('Global Variables…'), disabled: !hasDoc, onSelect: () => runCommand('project.variables') },
        { label: t('Widget Style Manager…'), disabled: !hasDoc, onSelect: () => runCommand('project.styles') },
        { label: t('Note Fields…'), disabled: !hasDoc, onSelect: () => runCommand('project.noteFields') },
        'separator',
        { label: t('Project Settings…'), disabled: !hasDoc, onSelect: () => runCommand('project.settings') },
      ],
    },
    {
      id: 'arrange',
      label: 'Arrange',
      items: () => [
        { label: t('Group'), shortcut: sc('arrange.group'), disabled: ro || !sel, onSelect: () => runCommand('arrange.group') },
        { label: t('Ungroup'), shortcut: sc('arrange.ungroup'), disabled: ro || !sel, onSelect: () => runCommand('arrange.ungroup') },
        'separator',
        { label: t('Bring to Front'), shortcut: sc('arrange.bringToFront'), disabled: ro || !sel, onSelect: () => runCommand('arrange.bringToFront') },
        { label: t('Bring Forward'), shortcut: sc('arrange.bringForward'), disabled: ro || !sel, onSelect: () => runCommand('arrange.bringForward') },
        { label: t('Send Backward'), shortcut: sc('arrange.sendBackward'), disabled: ro || !sel, onSelect: () => runCommand('arrange.sendBackward') },
        { label: t('Send to Back'), shortcut: sc('arrange.sendToBack'), disabled: ro || !sel, onSelect: () => runCommand('arrange.sendToBack') },
        'separator',
        {
          label: t('Align'),
          disabled: ro || !sel,
          submenu: [
            { label: t('Align Left'), shortcut: sc('align.left'), onSelect: () => alignSelection('left') },
            { label: t('Align Center'), shortcut: sc('align.center'), onSelect: () => alignSelection('center') },
            { label: t('Align Right'), shortcut: sc('align.right'), onSelect: () => alignSelection('right') },
            'separator',
            { label: t('Align Top'), shortcut: sc('align.top'), onSelect: () => alignSelection('top') },
            { label: t('Align Middle'), shortcut: sc('align.middle'), onSelect: () => alignSelection('middle') },
            { label: t('Align Bottom'), shortcut: sc('align.bottom'), onSelect: () => alignSelection('bottom') },
          ],
        },
        {
          label: t('Distribute'),
          disabled: ro || sel < 3,
          submenu: [
            { label: t('Distribute Horizontally'), shortcut: sc('distribute.h'), onSelect: () => distributeSelection('horizontal') },
            { label: t('Distribute Vertically'), shortcut: sc('distribute.v'), onSelect: () => distributeSelection('vertical') },
          ],
        },
        'separator',
        { label: t('Convert to Dynamic Panel'), disabled: ro || !sel, onSelect: convertSelectionToDynamicPanel },
        { label: t('Convert to Repeater'), disabled: ro || !sel, onSelect: convertSelectionToRepeater },
        { label: t('Convert to Master'), disabled: ro || !sel, onSelect: () => convertSelectionToMaster() },
      ],
    },
    {
      id: 'publish',
      label: 'Publish',
      items: () => [
        { label: t('Preview'), shortcut: sc('publish.preview'), disabled: !hasDoc, onSelect: () => openPreview() },
        { label: t('Share / Publish…'), shortcut: sc('publish.share'), disabled: !hasDoc, onSelect: () => runCommand('publish.share') },
        'separator',
        { label: t('Export HTML…'), disabled: !hasDoc, onSelect: () => openDialog('export', { format: 'html' }) },
        { label: t('Export Specification…'), disabled: !hasDoc, onSelect: () => openDialog('export', { format: 'spec' }) },
      ],
    },
    {
      id: 'account',
      label: env.cloud?.workspace.kind === 'team' ? 'Team' : 'Account',
      items: () =>
        env.cloud
          ? [
              { header: `${env.cloud.user.name} · ${env.cloud.workspace.name}` },
              { label: t('Dashboard'), onSelect: () => env.cloud!.navigate('dashboard') },
              { label: t('Account Settings'), onSelect: () => env.cloud!.navigate('settings') },
              { label: t('Plans & Billing'), onSelect: () => env.cloud!.navigate('billing') },
            ]
          : [{ header: t('Not signed in') }, { label: t('Sign in for cloud sharing and collaboration'), onSelect: () => openDialog('share') }],
    },
    {
      id: 'help',
      label: 'Help',
      items: () => [
        { label: t('Keyboard Shortcuts'), shortcut: sc('help.shortcuts'), onSelect: () => runCommand('help.shortcuts') },
        { label: t('Expression Reference'), onSelect: () => openDialog('expression', { value: '', onSave: () => undefined }) },
        'separator',
        { label: t('About Prototyle'), onSelect: () => runCommand('help.about') },
      ],
    },
  ];
}

export function setTheme(theme: 'light' | 'dark'): void {
  useUi.setState({ theme });
  try {
    localStorage.setItem('prototyle.editor.theme', theme);
  } catch {
    /* ignore */
  }
}
