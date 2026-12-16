import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ApiClient, memoryTokenStore } from '@prototyle/api';
import { config } from '../src/config';
import { useAuth } from '../src/store/auth';

export const API = 'http://api.test';

export interface Rendered {
  container: HTMLElement;
  root: Root;
  unmount(): void;
}

export async function render(ui: ReactElement): Promise<Rendered> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(ui);
  });
  return {
    container,
    root,
    unmount: () => act(() => root.unmount()),
  };
}

/** Let pending promises and effects settle. */
export async function flush(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** Wait until `check` stops throwing (or time out). */
export async function waitFor<T>(check: () => T, timeout = 2000): Promise<T> {
  const start = Date.now();
  let last: unknown;
  while (Date.now() - start < timeout) {
    try {
      return check();
    } catch (e) {
      last = e;
      await flush(1);
    }
  }
  throw last;
}

/** Set an input's value the way React expects (through the native setter) and fire input. */
export async function typeInto(el: Element | null, value: string): Promise<void> {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Error('not an input');
  const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

export async function click(el: Element | null): Promise<void> {
  if (!el) throw new Error('element not found');
  await act(async () => {
    (el as HTMLElement).click();
  });
}

export async function submit(form: Element | null): Promise<void> {
  if (!(form instanceof HTMLFormElement)) throw new Error('form not found');
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

export function byText(root: ParentNode, text: string, selector = '*'): HTMLElement | null {
  const all = Array.from(root.querySelectorAll<HTMLElement>(selector));
  return all.reverse().find((e) => e.textContent?.trim() === text) ?? null;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export interface FetchCall {
  method: string;
  url: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

type Handler = (call: FetchCall) => Response | Promise<Response> | undefined;

/** Stub global fetch with a router; every call is recorded. Unhandled calls answer 404. */
export function mockFetch(handler: Handler): FetchCall[] {
  const calls: FetchCall[] = [];
  const fn = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(url);
    const call: FetchCall = {
      method: (init.method ?? 'GET').toUpperCase(),
      url,
      path: u.pathname.replace(/^\/api\/v1/, '') + u.search,
      headers: Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return (await handler(call)) ?? json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).fetch = fn;
  return calls;
}

/** Point the app at a fake server: a real ApiClient that uses the (mocked) global fetch. */
export function useCloud(status: 'signedOut' | 'signedIn' = 'signedOut'): ApiClient {
  config.apiUrl = API;
  const api = new ApiClient({ baseUrl: API, tokens: memoryTokenStore() });
  useAuth.setState({ api, status, user: null, workspaces: [], workspaceId: null });
  return api;
}

export function useOffline(): void {
  config.apiUrl = '';
  useAuth.setState({ api: null, status: 'offline', user: null, workspaces: [], workspaceId: null });
}

export const testUser = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada',
  avatarUrl: null,
  emailVerified: true,
  locale: 'en',
  createdAt: '2026-01-01T00:00:00.000Z',
  providers: ['password'],
};

export const authResponse = { accessToken: 'at', refreshToken: 'rt', expiresIn: 900, user: testUser };

export const testWorkspace = {
  id: 'w1',
  name: 'Ada',
  slug: 'ada',
  kind: 'personal',
  plan: 'free',
  role: 'owner',
  seats: 1,
  seatsUsed: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  avatarUrl: null,
};

export const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true } as const;
