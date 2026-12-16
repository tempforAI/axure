import { create } from 'zustand';
import { ApiClient, localStorageTokenStore, type AuthResponse, type User, type Workspace } from '@prototyle/api';
import { config } from '../config';
import { loginPath } from '../lib/redirect';

const WS_KEY = 'prototyle.workspace';

export type AuthStatus = 'offline' | 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  api: ApiClient | null;
  status: AuthStatus;
  user: User | null;
  workspaces: Workspace[];
  workspaceId: string | null;
  /** Create the API client from config and load the signed-in user. */
  init(): Promise<void>;
  /** Called after a successful login / register / code exchange. */
  signedIn(r: AuthResponse): Promise<void>;
  reloadUser(): Promise<void>;
  reloadWorkspaces(): Promise<Workspace[]>;
  setWorkspace(id: string): void;
  logout(): Promise<void>;
  /** Local reset after the server rejected our refresh token. */
  clear(): void;
}

function savedWorkspace(): string | null {
  try {
    return localStorage.getItem(WS_KEY);
  } catch {
    return null;
  }
}

function pickWorkspace(list: Workspace[], preferred: string | null): string | null {
  if (preferred && list.some((w) => w.id === preferred)) return preferred;
  return (list.find((w) => w.kind === 'personal') ?? list[0])?.id ?? null;
}

export function createApi(): ApiClient | null {
  if (!config.apiUrl) return null;
  return new ApiClient({
    baseUrl: config.apiUrl,
    tokens: localStorageTokenStore(),
    onSignedOut: () => {
      const was = useAuth.getState().status === 'signedIn';
      useAuth.getState().clear();
      if (was) {
        const here = window.location.hash.replace(/^#/, '') || '/app';
        window.location.hash = loginPath(here);
      }
    },
  });
}

export const useAuth = create<AuthState>((set, get) => ({
  api: null,
  status: 'loading',
  user: null,
  workspaces: [],
  workspaceId: savedWorkspace(),

  async init() {
    const api = get().api ?? createApi();
    if (!api) {
      set({ api: null, status: 'offline', user: null, workspaces: [] });
      return;
    }
    set({ api });
    if (!api.signedIn) {
      set({ status: 'signedOut', user: null, workspaces: [] });
      return;
    }
    set({ status: 'loading' });
    try {
      const [user, workspaces] = await Promise.all([api.me(), api.workspaces()]);
      set({ user, workspaces, workspaceId: pickWorkspace(workspaces, get().workspaceId), status: 'signedIn' });
    } catch (e) {
      // Network failure while signed in: keep the tokens, let the user retry; auth failures clear them.
      const status = (e as { status?: number }).status;
      if (status === 401 || status === 403) api.tokens.set(null);
      set({ status: 'signedOut', user: null, workspaces: [] });
    }
  },

  async signedIn(r) {
    const api = get().api;
    set({ user: r.user, status: 'signedIn' });
    if (api) await get().reloadWorkspaces().catch(() => []);
  },

  async reloadUser() {
    const api = get().api;
    if (!api) return;
    set({ user: await api.me() });
  },

  async reloadWorkspaces() {
    const api = get().api;
    if (!api) return [];
    const workspaces = await api.workspaces();
    set({ workspaces, workspaceId: pickWorkspace(workspaces, get().workspaceId) });
    return workspaces;
  },

  setWorkspace(id) {
    try {
      localStorage.setItem(WS_KEY, id);
    } catch {
      /* ignore */
    }
    set({ workspaceId: id });
  },

  async logout() {
    const api = get().api;
    try {
      await api?.logout();
    } catch {
      /* tokens are cleared regardless */
    }
    get().clear();
  },

  clear() {
    get().api?.tokens.set(null);
    set({ status: get().api ? 'signedOut' : 'offline', user: null, workspaces: [] });
  },
}));

export function currentWorkspace(s: Pick<AuthState, 'workspaces' | 'workspaceId'>): Workspace | null {
  return s.workspaces.find((w) => w.id === s.workspaceId) ?? null;
}

export function useWorkspace(): Workspace | null {
  return useAuth((s) => currentWorkspace(s));
}

/** The API client; throws in offline mode (callers render CloudNotConfigured first). */
export function useApi(): ApiClient {
  const api = useAuth((s) => s.api);
  if (!api) throw new Error('Cloud is not configured');
  return api;
}
