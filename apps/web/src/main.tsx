import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@prototyle/editor/styles.css';
import './styles/app.css';
import { App } from './App';
import { applyLocale, initI18n } from './i18n';
import { useAuth } from './store/auth';
import { applyTheme, useUi, watchSystemTheme } from './store/ui';

initI18n();
applyTheme(useUi.getState().theme);
watchSystemTheme();
void useAuth.getState().init();

// Apply the signed-in user's saved language once, unless the user picked one on this device.
const unsub = useAuth.subscribe((s) => {
  if (s.status !== 'signedIn' || !s.user) return;
  unsub();
  let chosen: string | null = null;
  try {
    chosen = localStorage.getItem('prototyle.locale');
  } catch {
    /* ignore */
  }
  const l = s.user.locale;
  if (!chosen && (l === 'zh-CN' || l === 'en')) applyLocale(l, false);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch((e) => console.warn('Service worker registration failed', e));
  });
}
