import type { DesktopApi } from '../shared/desktop-api';

declare global {
  interface Window {
    prototyleDesktop?: DesktopApi;
  }
}

/** The preload API. Missing only when the page is opened outside the desktop shell. */
export function getDesktop(): DesktopApi {
  const api = window.prototyleDesktop;
  if (!api) throw new Error('Prototyle desktop API is unavailable: open this page from the desktop app.');
  return api;
}
