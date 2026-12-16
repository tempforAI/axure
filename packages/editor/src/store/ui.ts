import { create } from 'zustand';
import type { Id } from '@prototyle/core';
import type { MenuEntry } from '../components/Menu';

export type Tool = 'select' | 'connect' | 'box' | 'ellipse' | 'label' | 'line' | 'image' | 'hotspot' | 'pan' | 'comment';

export type LeftPanel = 'pages' | 'libraries' | 'masters' | 'outline';
export type RightTab = 'style' | 'interactions' | 'notes' | 'comments';

export type DialogKind =
  | 'open'
  | 'adaptiveViews'
  | 'variables'
  | 'styles'
  | 'noteFields'
  | 'settings'
  | 'shortcuts'
  | 'about'
  | 'export'
  | 'find'
  | 'versions'
  | 'share'
  | 'condition'
  | 'expression'
  | 'masterUsage'
  | 'conflict'
  | 'libraryItem'
  | 'csv'
  | 'confirm'
  | 'prompt';

export interface DialogState {
  kind: DialogKind;
  props?: Record<string, unknown>;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'success';
}

export interface UiState {
  tool: Tool;
  leftOpen: boolean;
  rightOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  /** Top and bottom panel of the left sidebar (Axure stacks two panels). */
  leftTop: LeftPanel;
  leftBottom: LeftPanel;
  leftSplit: number;
  rightTab: RightTab;
  showGrid: boolean;
  showRulers: boolean;
  showInteractionBadges: boolean;
  showNoteBadges: boolean;
  showHidden: boolean;
  dialogs: DialogState[];
  contextMenu: { x: number; y: number; items: MenuEntry[] } | null;
  preview: { pageId: Id | null } | null;
  textEdit: { widgetId: Id } | null;
  toasts: Toast[];
  /** Widget whose interactions are being edited from a context-menu shortcut. */
  focusInteractions: number;
  theme: 'light' | 'dark';
}

export const useUi = create<UiState>(() => ({
  tool: 'select',
  leftOpen: true,
  rightOpen: true,
  leftWidth: 248,
  rightWidth: 300,
  leftTop: 'pages',
  leftBottom: 'libraries',
  leftSplit: 0.42,
  rightTab: 'style',
  showGrid: false,
  showRulers: true,
  showInteractionBadges: true,
  showNoteBadges: true,
  showHidden: true,
  dialogs: [],
  contextMenu: null,
  preview: null,
  textEdit: null,
  toasts: [],
  focusInteractions: 0,
  theme: 'light',
}));

export function setTool(tool: Tool): void {
  useUi.setState({ tool });
}

export function openDialog(kind: DialogKind, props?: Record<string, unknown>): void {
  useUi.setState((s) => ({ dialogs: [...s.dialogs.filter((d) => d.kind !== kind), { kind, props }] }));
}

export function closeDialog(kind?: DialogKind): void {
  useUi.setState((s) => ({ dialogs: kind ? s.dialogs.filter((d) => d.kind !== kind) : s.dialogs.slice(0, -1) }));
}

export function showContextMenu(x: number, y: number, items: MenuEntry[]): void {
  useUi.setState({ contextMenu: { x, y, items } });
}

export function hideContextMenu(): void {
  useUi.setState({ contextMenu: null });
}

let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 3200): void {
  const id = ++toastId;
  useUi.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
  setTimeout(() => useUi.setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), ms);
}

/** Promise-based confirm dialog. */
export function confirmDialog(message: string, opts: { title?: string; ok?: string; cancel?: string; danger?: boolean; extra?: Array<{ label: string; value: string }> } = {}): Promise<string | false> {
  return new Promise((resolve) => openDialog('confirm', { message, ...opts, resolve }));
}

/** Promise-based single-line text prompt (window.prompt does not work in Electron). */
export function promptDialog(title: string, value = '', opts: { label?: string; ok?: string } = {}): Promise<string | null> {
  return new Promise((resolve) => openDialog('prompt', { title, value, ...opts, resolve }));
}
