import { create } from 'zustand';

export type ThemePref = 'light' | 'dark' | 'system';
export type ToastKind = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  action?: { label: string; run: () => void };
}

interface UiState {
  theme: ThemePref;
  toasts: Toast[];
  setTheme(t: ThemePref): void;
  toast(message: string, kind?: ToastKind, action?: Toast['action']): void;
  dismiss(id: number): void;
}

const THEME_KEY = 'prototyle.theme';
let seq = 0;

function readTheme(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(pref: ThemePref): void {
  const dark = pref === 'dark' || (pref === 'system' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

export const useUi = create<UiState>((set, get) => ({
  theme: readTheme(),
  toasts: [],
  setTheme(theme) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
    applyTheme(theme);
    set({ theme });
  },
  toast(message, kind = 'info', action) {
    const id = ++seq;
    set({ toasts: [...get().toasts, { id, kind, message, action }].slice(-5) });
    setTimeout(() => get().dismiss(id), kind === 'error' ? 7000 : 4000);
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));

export const toast = (message: string, kind?: ToastKind, action?: Toast['action']) => useUi.getState().toast(message, kind, action);

export function watchSystemTheme(): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const fn = () => useUi.getState().theme === 'system' && applyTheme('system');
  mq.addEventListener?.('change', fn);
  return () => mq.removeEventListener?.('change', fn);
}
