import {
  AlignCenterHorizontal,
  ArrowDownToLine,
  ArrowUpToLine,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Eye,
  Group,
  Layers,
  Lock,
  Scissors,
  StickyNote,
  Trash2,
  Ungroup,
  Zap,
} from 'lucide-react';
import type { MenuEntry } from '../components/Menu';
import { t } from '../i18n';
import { keyLabel } from '../menus/keys';
import { apply, currentDiagram, getSelection, useDocStore, useUi, useViewport, openDialog } from '../store';
import {
  alignSelection,
  breakAwaySelection,
  convertSelectionToDynamicPanel,
  convertSelectionToMaster,
  convertSelectionToRepeater,
  copySelection,
  cutSelection,
  deleteSelection,
  distributeSelection,
  duplicateSelection,
  editPanelState,
  enterContainer,
  groupSelection,
  openMaster,
  pasteFromClipboard,
  reorderSelection,
  selectAll,
  toggleHidden,
  toggleLock,
  ungroupSelection,
  zoomToFit,
} from '../commands';
import { copyInteractions, pasteInteractions, hasCopiedInteractions } from '../interactions/clipboard';

export function orderMenu(): MenuEntry[] {
  return [
    { label: t('Bring to Front'), shortcut: keyLabel('Mod+Shift+]'), icon: ArrowUpToLine, onSelect: () => reorderSelection('front') },
    { label: t('Bring Forward'), shortcut: keyLabel('Mod+]'), onSelect: () => reorderSelection('forward') },
    { label: t('Send Backward'), shortcut: keyLabel('Mod+['), onSelect: () => reorderSelection('backward') },
    { label: t('Send to Back'), shortcut: keyLabel('Mod+Shift+['), icon: ArrowDownToLine, onSelect: () => reorderSelection('back') },
  ];
}

export function alignMenu(): MenuEntry[] {
  const n = getSelection().length;
  return [
    { label: t('Align Left'), shortcut: keyLabel('Mod+Alt+L'), onSelect: () => alignSelection('left') },
    { label: t('Align Center'), shortcut: keyLabel('Mod+Alt+C'), onSelect: () => alignSelection('center') },
    { label: t('Align Right'), shortcut: keyLabel('Mod+Alt+R'), onSelect: () => alignSelection('right') },
    'separator',
    { label: t('Align Top'), shortcut: keyLabel('Mod+Alt+T'), onSelect: () => alignSelection('top') },
    { label: t('Align Middle'), shortcut: keyLabel('Mod+Alt+M'), onSelect: () => alignSelection('middle') },
    { label: t('Align Bottom'), shortcut: keyLabel('Mod+Alt+B'), onSelect: () => alignSelection('bottom') },
    'separator',
    { label: t('Distribute Horizontally'), shortcut: keyLabel('Mod+Shift+H'), disabled: n < 3, onSelect: () => distributeSelection('horizontal') },
    { label: t('Distribute Vertically'), shortcut: keyLabel('Mod+Shift+U'), disabled: n < 3, onSelect: () => distributeSelection('vertical') },
  ];
}

export function widgetMenu(): MenuEntry[] {
  const d = currentDiagram();
  const ids = getSelection();
  const ws = ids.map((id) => d?.widgets[id]).filter(Boolean);
  const one = ws.length === 1 ? ws[0]! : null;
  const readOnly = useDocStore.getState().readOnly;
  const locked = ws.length > 0 && ws.every((w) => w!.locked);
  const hidden = ws.length > 0 && ws.every((w) => w!.hidden);
  const items: MenuEntry[] = [
    { label: t('Cut'), shortcut: keyLabel('Mod+X'), icon: Scissors, disabled: readOnly, onSelect: () => void cutSelection() },
    { label: t('Copy'), shortcut: keyLabel('Mod+C'), icon: Copy, onSelect: () => void copySelection() },
    { label: t('Paste'), shortcut: keyLabel('Mod+V'), icon: ClipboardPaste, disabled: readOnly, onSelect: () => void pasteFromClipboard() },
    { label: t('Duplicate'), shortcut: keyLabel('Mod+D'), icon: CopyPlus, disabled: readOnly, onSelect: duplicateSelection },
    { label: t('Delete'), shortcut: 'Del', icon: Trash2, danger: true, disabled: readOnly, onSelect: deleteSelection },
    'separator',
  ];
  if (readOnly) return items;
  if (one?.type === 'dynamicPanel') items.push({ label: t('Edit Panel States'), icon: Layers, onSelect: () => editPanelState(one.id) }, 'separator');
  if (one?.type === 'repeater') items.push({ label: t('Edit Item Template'), onSelect: () => enterContainer({ kind: 'repeater', repeaterId: one.id }) }, 'separator');
  if (one?.type === 'masterInstance')
    items.push(
      { label: t('Open Master'), onSelect: () => one.props.masterId && openMaster(one.props.masterId) },
      { label: t('Break Away from Master'), onSelect: breakAwaySelection },
      'separator',
    );
  items.push(
    { label: t('Group'), shortcut: keyLabel('Mod+G'), icon: Group, onSelect: groupSelection },
    { label: t('Ungroup'), shortcut: keyLabel('Mod+Shift+G'), icon: Ungroup, disabled: !ws.some((w) => w!.type === 'group'), onSelect: ungroupSelection },
    { label: t('Order'), submenu: orderMenu() },
    { label: t('Align'), icon: AlignCenterHorizontal, submenu: alignMenu() },
    'separator',
    { label: t('Convert to Dynamic Panel'), onSelect: convertSelectionToDynamicPanel },
    { label: t('Convert to Repeater'), onSelect: convertSelectionToRepeater },
    { label: t('Convert to Master'), onSelect: () => convertSelectionToMaster() },
    { label: t('Create Library Item…'), onSelect: () => openDialog('libraryItem') },
    'separator',
    { label: locked ? t('Unlock') : t('Lock'), shortcut: keyLabel('Mod+K'), icon: Lock, onSelect: () => toggleLock() },
    { label: hidden ? t('Show') : t('Hide'), shortcut: keyLabel('Mod+Alt+H'), icon: Eye, onSelect: () => toggleHidden() },
    'separator',
    { label: t('Edit Interactions'), icon: Zap, onSelect: () => useUi.setState((s) => ({ rightOpen: true, rightTab: 'interactions', focusInteractions: s.focusInteractions + 1 })) },
    { label: t('Copy Interactions'), disabled: !one || !one.interactions.length, onSelect: () => one && copyInteractions(one.interactions) },
    { label: t('Paste Interactions'), disabled: !hasCopiedInteractions(), onSelect: () => pasteInteractions(ids) },
    { label: t('Add Note'), icon: StickyNote, onSelect: () => useUi.setState({ rightOpen: true, rightTab: 'notes' }) },
  );
  return items;
}

export function canvasMenu(_p: { x: number; y: number }): MenuEntry[] {
  const ui = useUi.getState();
  const ref = useViewport.getState().diagram;
  const readOnly = useDocStore.getState().readOnly;
  return [
    { label: t('Paste'), shortcut: keyLabel('Mod+V'), icon: ClipboardPaste, disabled: readOnly, onSelect: () => void pasteFromClipboard() },
    { label: t('Select All'), shortcut: keyLabel('Mod+A'), onSelect: selectAll },
    'separator',
    { label: t('Show Grid'), checked: ui.showGrid, shortcut: keyLabel("Mod+'"), onSelect: () => useUi.setState({ showGrid: !ui.showGrid }) },
    { label: t('Show Rulers'), checked: ui.showRulers, onSelect: () => useUi.setState({ showRulers: !ui.showRulers }) },
    { label: t('Show Interaction Badges'), checked: ui.showInteractionBadges, onSelect: () => useUi.setState({ showInteractionBadges: !ui.showInteractionBadges }) },
    {
      label: t('Delete All Guides on Page'),
      disabled: readOnly,
      onSelect: () =>
        apply(t('Delete Guides'), (p) => {
          if (ref) p.pageGuides[ref.id] = [];
        }),
    },
    'separator',
    { label: t('Zoom to Fit'), shortcut: keyLabel('Mod+0'), onSelect: zoomToFit },
    { label: t('Page Style'), onSelect: () => useUi.setState({ rightOpen: true, rightTab: 'style' }) },
  ];
}
