import type { Id, Project } from '@prototyle/core';
import type { Plan, PlanId } from './plans';
import type {
  AppNotification,
  AuditLogEntry,
  AuthResponse,
  AuthTokens,
  BillingOverview,
  CheckoutRequest,
  CheckoutResponse,
  ClientMessage,
  Comment,
  Connector,
  ConnectorDelivery,
  CreateCommentRequest,
  CreateShareRequest,
  EnterpriseLeadRequest,
  Invitation,
  LoginRequest,
  Member,
  NotificationPreferences,
  OAuthProvider,
  OrderStatus,
  Page,
  ProjectDocument,
  ProjectSummary,
  ProjectVersion,
  ProvidersResponse,
  PublicShareInfo,
  PublishedPrototype,
  RegisterRequest,
  Role,
  SaveProjectRequest,
  SaveProjectResponse,
  ServerMessage,
  Session,
  Share,
  SsoConfig,
  UpdateShareRequest,
  UpsertConnectorRequest,
  User,
  Workspace,
} from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface TokenStore {
  get(): AuthTokens | null;
  set(tokens: AuthTokens | null): void;
}

export function memoryTokenStore(initial: AuthTokens | null = null): TokenStore {
  let t = initial;
  return { get: () => t, set: (v) => (t = v) };
}

export function localStorageTokenStore(key = 'prototyle.auth'): TokenStore {
  return {
    get() {
      try {
        const raw = globalThis.localStorage?.getItem(key);
        return raw ? (JSON.parse(raw) as AuthTokens) : null;
      } catch {
        return null;
      }
    },
    set(v) {
      try {
        if (v) globalThis.localStorage?.setItem(key, JSON.stringify(v));
        else globalThis.localStorage?.removeItem(key);
      } catch {
        /* storage unavailable */
      }
    },
  };
}

export interface ApiClientOptions {
  /** Server origin, e.g. https://api.prototyle.com (no trailing slash). */
  baseUrl: string;
  tokens?: TokenStore;
  fetch?: typeof fetch;
  /** Called when refreshing fails and the user must sign in again. */
  onSignedOut?: () => void;
}

type Query = Record<string, string | number | boolean | undefined | null>;

export class ApiClient {
  readonly baseUrl: string;
  readonly tokens: TokenStore;
  private fetchImpl: typeof fetch;
  private refreshing: Promise<boolean> | null = null;

  constructor(private opts: ApiClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.tokens = opts.tokens ?? memoryTokenStore();
    this.fetchImpl = opts.fetch ?? ((...a) => globalThis.fetch(...a));
  }

  get signedIn(): boolean {
    return !!this.tokens.get();
  }

  url(path: string, query?: Query): string {
    const q = query
      ? Object.entries(query)
          .filter(([, v]) => v !== undefined && v !== null)
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return `${this.baseUrl}/api/v1${path}${q ? `?${q}` : ''}`;
  }

  async request<T>(method: string, path: string, body?: unknown, opts: { query?: Query; auth?: boolean; headers?: Record<string, string> } = {}): Promise<T> {
    const send = async () => {
      const headers: Record<string, string> = { ...(opts.headers ?? {}) };
      if (body !== undefined) headers['content-type'] = 'application/json';
      const tokens = this.tokens.get();
      if (opts.auth !== false && tokens) headers.authorization = `Bearer ${tokens.accessToken}`;
      return this.fetchImpl(this.url(path, opts.query), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    };
    let res = await send();
    if (res.status === 401 && opts.auth !== false && this.tokens.get()) {
      if (await this.refresh()) res = await send();
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const data = text ? (JSON.parse(text) as unknown) : undefined;
    if (!res.ok) {
      const err = (data as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
      throw new ApiError(res.status, err?.code ?? 'http_error', err?.message ?? res.statusText, err?.details);
    }
    return data as T;
  }

  /** Exchange the refresh token for new tokens. Concurrent callers share one request. */
  async refresh(): Promise<boolean> {
    if (this.refreshing) return this.refreshing;
    const current = this.tokens.get();
    if (!current) return false;
    this.refreshing = (async () => {
      try {
        const res = await this.fetchImpl(this.url('/auth/refresh'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refreshToken: current.refreshToken }),
        });
        if (!res.ok) throw new Error('refresh failed');
        const tokens = (await res.json()) as AuthTokens;
        this.tokens.set(tokens);
        return true;
      } catch {
        this.tokens.set(null);
        this.opts.onSignedOut?.();
        return false;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  private get = <T>(path: string, query?: Query) => this.request<T>('GET', path, undefined, { query });
  private post = <T>(path: string, body?: unknown) => this.request<T>('POST', path, body ?? {});
  private put = <T>(path: string, body?: unknown) => this.request<T>('PUT', path, body ?? {});
  private patch = <T>(path: string, body?: unknown) => this.request<T>('PATCH', path, body ?? {});
  private del = <T = void>(path: string) => this.request<T>('DELETE', path);

  // -------------------------------------------------------------- auth
  providers = () => this.request<ProvidersResponse>('GET', '/auth/providers', undefined, { auth: false });
  async register(req: RegisterRequest): Promise<AuthResponse> {
    const r = await this.request<AuthResponse>('POST', '/auth/register', req, { auth: false });
    this.tokens.set(r);
    return r;
  }
  async login(req: LoginRequest): Promise<AuthResponse> {
    const r = await this.request<AuthResponse>('POST', '/auth/login', req, { auth: false });
    this.tokens.set(r);
    return r;
  }
  /** Exchange the one-time code returned to the app after an OAuth or SSO redirect. */
  async exchangeCode(code: string): Promise<AuthResponse> {
    const r = await this.request<AuthResponse>('POST', '/auth/exchange', { code }, { auth: false });
    this.tokens.set(r);
    return r;
  }
  /** From a signed-in session, create a one-time code that hands this account to the desktop app. */
  async createDesktopHandoff(): Promise<{ code: string; redirect: string }> {
    return this.request<{ code: string; redirect: string }>('POST', '/auth/handoff', {});
  }
  async logout(): Promise<void> {
    const t = this.tokens.get();
    try {
      if (t) await this.request('POST', '/auth/logout', { refreshToken: t.refreshToken });
    } finally {
      this.tokens.set(null);
    }
  }
  /** URL to send the browser to for OAuth sign-in. `redirect` is where the app receives `?code=`. */
  oauthStartUrl = (provider: OAuthProvider, redirect: string, link = false) => this.url(`/auth/oauth/${provider}/start`, { redirect, link: link ? this.tokens.get()?.accessToken : undefined });
  ssoStartUrl = (emailOrSlug: string, redirect: string) => this.url('/auth/sso/start', { q: emailOrSlug, redirect });
  ssoLookup = (email: string) => this.request<{ sso: boolean; workspaceSlug?: string }>('GET', '/auth/sso/lookup', undefined, { query: { email }, auth: false });
  verifyEmail = (token: string) => this.request<{ ok: true }>('POST', '/auth/verify-email', { token }, { auth: false });
  resendVerification = () => this.post<{ ok: true }>('/auth/resend-verification');
  forgotPassword = (email: string) => this.request<{ ok: true }>('POST', '/auth/forgot-password', { email }, { auth: false });
  resetPassword = (token: string, password: string) => this.request<{ ok: true }>('POST', '/auth/reset-password', { token, password }, { auth: false });

  // -------------------------------------------------------------- me
  me = () => this.get<User>('/me');
  updateMe = (patch: Partial<Pick<User, 'name' | 'avatarUrl' | 'locale'>>) => this.patch<User>('/me', patch);
  changePassword = (currentPassword: string | null, newPassword: string) => this.post<{ ok: true }>('/me/password', { currentPassword, newPassword });
  unlinkProvider = (provider: string) => this.del(`/me/providers/${provider}`);
  sessions = () => this.get<Session[]>('/me/sessions');
  revokeSession = (id: Id) => this.del(`/me/sessions/${id}`);
  deleteAccount = (password?: string) => this.request<void>('DELETE', '/me', { password });

  // -------------------------------------------------------------- workspaces
  workspaces = () => this.get<Workspace[]>('/workspaces');
  createWorkspace = (name: string) => this.post<Workspace>('/workspaces', { name });
  workspace = (id: Id) => this.get<Workspace>(`/workspaces/${id}`);
  updateWorkspace = (id: Id, patch: Partial<Pick<Workspace, 'name' | 'slug' | 'avatarUrl'>>) => this.patch<Workspace>(`/workspaces/${id}`, patch);
  deleteWorkspace = (id: Id) => this.del(`/workspaces/${id}`);
  members = (id: Id) => this.get<Member[]>(`/workspaces/${id}/members`);
  updateMember = (id: Id, userId: Id, role: Role) => this.patch<Member>(`/workspaces/${id}/members/${userId}`, { role });
  removeMember = (id: Id, userId: Id) => this.del(`/workspaces/${id}/members/${userId}`);
  invitations = (id: Id) => this.get<Invitation[]>(`/workspaces/${id}/invitations`);
  invite = (id: Id, emails: string[], role: Role) => this.post<Invitation[]>(`/workspaces/${id}/invitations`, { emails, role });
  revokeInvitation = (id: Id, invitationId: Id) => this.del(`/workspaces/${id}/invitations/${invitationId}`);
  acceptInvitation = (token: string) => this.post<Workspace>(`/invitations/${encodeURIComponent(token)}/accept`);

  // -------------------------------------------------------------- projects
  projects = (workspaceId: Id, query?: { q?: string; cursor?: string }) => this.get<Page<ProjectSummary>>(`/workspaces/${workspaceId}/projects`, query);
  createProject = (workspaceId: Id, project: Project) => this.post<ProjectDocument>(`/workspaces/${workspaceId}/projects`, { project });
  project = (id: Id) => this.get<ProjectDocument>(`/projects/${id}`);
  saveProject = (id: Id, req: SaveProjectRequest) => this.put<SaveProjectResponse>(`/projects/${id}`, req);
  updateProjectMeta = (id: Id, patch: { name?: string; description?: string; workspaceId?: Id }) => this.patch<ProjectSummary>(`/projects/${id}`, patch);
  deleteProject = (id: Id) => this.del(`/projects/${id}`);
  duplicateProject = (id: Id) => this.post<ProjectSummary>(`/projects/${id}/duplicate`);
  versions = (id: Id) => this.get<ProjectVersion[]>(`/projects/${id}/versions`);
  createVersion = (id: Id, label: string) => this.post<ProjectVersion>(`/projects/${id}/versions`, { label });
  version = (id: Id, versionId: Id) => this.get<{ version: ProjectVersion; project: Project }>(`/projects/${id}/versions/${versionId}`);
  restoreVersion = (id: Id, versionId: Id) => this.post<SaveProjectResponse>(`/projects/${id}/versions/${versionId}/restore`);

  // -------------------------------------------------------------- shares
  shares = (projectId: Id) => this.get<Share[]>(`/projects/${projectId}/shares`);
  createShare = (projectId: Id, req: CreateShareRequest) => this.post<Share>(`/projects/${projectId}/shares`, req);
  updateShare = (shareId: Id, req: UpdateShareRequest) => this.patch<Share>(`/shares/${shareId}`, req);
  deleteShare = (shareId: Id) => this.del(`/shares/${shareId}`);
  publicShare = (slug: string) => this.request<PublicShareInfo>('GET', `/public/shares/${slug}`, undefined, { auth: true });
  unlockShare = (slug: string, password: string) => this.request<{ shareToken: string }>('POST', `/public/shares/${slug}/unlock`, { password }, { auth: false });
  publishedPrototype = (slug: string, shareToken?: string) =>
    this.request<PublishedPrototype>('GET', `/public/shares/${slug}/prototype`, undefined, { headers: shareToken ? { 'x-share-token': shareToken } : {} });

  // -------------------------------------------------------------- comments
  comments = (projectId: Id, query?: { pageId?: Id; resolved?: boolean }) => this.get<Comment[]>(`/projects/${projectId}/comments`, query);
  addComment = (projectId: Id, req: CreateCommentRequest) => this.post<Comment>(`/projects/${projectId}/comments`, req);
  shareComments = (slug: string, shareToken?: string) => this.request<Comment[]>('GET', `/public/shares/${slug}/comments`, undefined, { headers: shareToken ? { 'x-share-token': shareToken } : {} });
  addShareComment = (slug: string, req: CreateCommentRequest, shareToken?: string) =>
    this.request<Comment>('POST', `/public/shares/${slug}/comments`, req, { headers: shareToken ? { 'x-share-token': shareToken } : {} });
  updateComment = (id: Id, body: string) => this.patch<Comment>(`/comments/${id}`, { body });
  deleteComment = (id: Id) => this.del(`/comments/${id}`);
  resolveComment = (id: Id, resolved: boolean) => this.post<Comment>(`/comments/${id}/resolve`, { resolved });
  reactComment = (id: Id, emoji: string) => this.post<Comment>(`/comments/${id}/reactions`, { emoji });
  mentionable = (projectId: Id, q: string) => this.get<Array<Pick<Member, 'userId' | 'name' | 'email' | 'avatarUrl'>>>(`/projects/${projectId}/mentionable`, { q });

  // -------------------------------------------------------------- notifications
  notifications = (query?: { unread?: boolean; cursor?: string }) => this.get<Page<AppNotification> & { unread: number }>('/notifications', query);
  markRead = (ids: Id[] | 'all') => this.post<{ ok: true }>('/notifications/read', ids === 'all' ? { all: true } : { ids });
  notificationPreferences = () => this.get<NotificationPreferences>('/notifications/preferences');
  updateNotificationPreferences = (p: NotificationPreferences) => this.put<NotificationPreferences>('/notifications/preferences', p);

  // -------------------------------------------------------------- connectors
  connectors = (workspaceId: Id) => this.get<Connector[]>(`/workspaces/${workspaceId}/connectors`);
  createConnector = (workspaceId: Id, req: UpsertConnectorRequest) => this.post<Connector>(`/workspaces/${workspaceId}/connectors`, req);
  updateConnector = (id: Id, req: Partial<UpsertConnectorRequest>) => this.patch<Connector>(`/connectors/${id}`, req);
  deleteConnector = (id: Id) => this.del(`/connectors/${id}`);
  testConnector = (id: Id) => this.post<ConnectorDelivery>(`/connectors/${id}/test`);
  connectorDeliveries = (id: Id) => this.get<ConnectorDelivery[]>(`/connectors/${id}/deliveries`);
  slackInstallUrl = (workspaceId: Id, redirect: string) => this.url('/connectors/slack/oauth/start', { workspaceId, redirect, token: this.tokens.get()?.accessToken });

  // -------------------------------------------------------------- billing
  plans = () => this.request<Plan[]>('GET', '/billing/plans', undefined, { auth: false });
  billing = (workspaceId: Id) => this.get<BillingOverview>(`/workspaces/${workspaceId}/billing`);
  checkout = (workspaceId: Id, req: CheckoutRequest) => this.post<CheckoutResponse>(`/workspaces/${workspaceId}/billing/checkout`, req);
  orderStatus = (orderId: Id) => this.get<OrderStatus>(`/billing/orders/${orderId}`);
  billingPortal = (workspaceId: Id, returnUrl: string) => this.post<{ url: string }>(`/workspaces/${workspaceId}/billing/portal`, { returnUrl });
  cancelSubscription = (workspaceId: Id, atPeriodEnd = true) => this.post<BillingOverview>(`/workspaces/${workspaceId}/billing/cancel`, { atPeriodEnd });
  resumeSubscription = (workspaceId: Id) => this.post<BillingOverview>(`/workspaces/${workspaceId}/billing/resume`);
  changeSeats = (workspaceId: Id, seats: number) => this.post<BillingOverview>(`/workspaces/${workspaceId}/billing/seats`, { seats });
  changePlan = (workspaceId: Id, plan: PlanId) => this.post<BillingOverview>(`/workspaces/${workspaceId}/billing/plan`, { plan });
  contactSales = (req: EnterpriseLeadRequest) => this.request<{ ok: true }>('POST', '/enterprise/leads', req, { auth: false });

  // -------------------------------------------------------------- enterprise
  ssoConfig = (workspaceId: Id) => this.get<SsoConfig>(`/workspaces/${workspaceId}/sso`);
  updateSsoConfig = (workspaceId: Id, cfg: SsoConfig) => this.put<SsoConfig>(`/workspaces/${workspaceId}/sso`, cfg);
  auditLogs = (workspaceId: Id, query?: { cursor?: string; action?: string; actorId?: Id }) => this.get<Page<AuditLogEntry>>(`/workspaces/${workspaceId}/audit-logs`, query);
  auditLogExportUrl = (workspaceId: Id) => this.url(`/workspaces/${workspaceId}/audit-logs/export`, { token: this.tokens.get()?.accessToken });

  // -------------------------------------------------------------- realtime
  realtimeUrl(): string {
    const u = new URL(this.url('/realtime'));
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    const t = this.tokens.get();
    if (t) u.searchParams.set('token', t.accessToken);
    return u.toString();
  }
}

/**
 * WebSocket client with automatic reconnect. Messages are queued while disconnected.
 */
export class RealtimeClient {
  private ws: WebSocket | null = null;
  private queue: ClientMessage[] = [];
  private listeners = new Set<(m: ServerMessage) => void>();
  private statusListeners = new Set<(s: 'connecting' | 'open' | 'closed') => void>();
  private retry = 0;
  private closedByUser = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private api: ApiClient,
    private WS: typeof WebSocket = globalThis.WebSocket,
  ) {}

  connect(): void {
    this.closedByUser = false;
    this.open();
  }

  private open() {
    this.emitStatus('connecting');
    const ws = new this.WS(this.api.realtimeUrl());
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.emitStatus('open');
      for (const m of this.queue.splice(0)) ws.send(JSON.stringify(m));
      this.pingTimer = setInterval(() => this.send({ type: 'ping' }), 25_000);
    };
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data)) as ServerMessage;
        for (const l of this.listeners) l(m);
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.emitStatus('closed');
      this.ws = null;
      if (!this.closedByUser) {
        const delay = Math.min(30_000, 500 * 2 ** this.retry++);
        setTimeout(() => {
          if (!this.closedByUser) {
            void this.api.refresh().finally(() => this.open());
          }
        }, delay);
      }
    };
  }

  send(m: ClientMessage): void {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
    else if (m.type !== 'ping' && m.type !== 'presence') this.queue.push(m);
  }

  on(fn: (m: ServerMessage) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onStatus(fn: (s: 'connecting' | 'open' | 'closed') => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private emitStatus(s: 'connecting' | 'open' | 'closed') {
    for (const l of this.statusListeners) l(s);
  }

  close(): void {
    this.closedByUser = true;
    this.ws?.close();
  }
}
