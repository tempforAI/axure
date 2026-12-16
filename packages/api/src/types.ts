import type { Id, Project } from '@prototyle/core';
import type { BillingInterval, Currency, PlanId } from './plans';

export type ISODate = string;

// ---------------------------------------------------------------------------
// Users & auth
// ---------------------------------------------------------------------------

export type OAuthProvider = 'google' | 'apple' | 'wechat' | 'alipay' | 'facebook' | 'github' | 'microsoft';
export const OAUTH_PROVIDERS: OAuthProvider[] = ['google', 'apple', 'wechat', 'alipay', 'facebook', 'github', 'microsoft'];

export interface User {
  id: Id;
  email: string | null;
  name: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  locale: string;
  createdAt: ISODate;
  /** Linked sign-in methods ('password' plus OAuth providers / 'sso'). */
  providers: string[];
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}

export interface AuthResponse extends AuthTokens {
  user: User;
}

export interface RegisterRequest {
  email: string;
  password: string;
  name: string;
  locale?: string;
  inviteToken?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface ProvidersResponse {
  /** Providers configured on this server (keys present). */
  oauth: OAuthProvider[];
  emailPassword: boolean;
}

export interface Session {
  id: Id;
  userAgent: string;
  ip: string;
  createdAt: ISODate;
  lastUsedAt: ISODate;
  current: boolean;
}

// ---------------------------------------------------------------------------
// Workspaces & members
// ---------------------------------------------------------------------------

export type Role = 'owner' | 'admin' | 'editor' | 'commenter' | 'viewer';
export const ROLES: Role[] = ['owner', 'admin', 'editor', 'commenter', 'viewer'];

export function roleAtLeast(role: Role | null | undefined, min: Role): boolean {
  if (!role) return false;
  const order: Role[] = ['viewer', 'commenter', 'editor', 'admin', 'owner'];
  return order.indexOf(role) >= order.indexOf(min);
}

export interface Workspace {
  id: Id;
  name: string;
  slug: string;
  kind: 'personal' | 'team';
  plan: PlanId;
  /** Caller's role. */
  role: Role;
  seats: number;
  seatsUsed: number;
  createdAt: ISODate;
  avatarUrl: string | null;
}

export interface Member {
  userId: Id;
  email: string | null;
  name: string;
  avatarUrl: string | null;
  role: Role;
  joinedAt: ISODate;
}

export interface Invitation {
  id: Id;
  workspaceId: Id;
  email: string;
  role: Role;
  invitedBy: Id;
  createdAt: ISODate;
  expiresAt: ISODate;
  accepted: boolean;
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export interface ProjectSummary {
  id: Id;
  workspaceId: Id;
  name: string;
  description: string;
  thumbnail: string | null;
  ownerId: Id;
  revision: number;
  createdAt: ISODate;
  updatedAt: ISODate;
  updatedBy: Id | null;
  /** Caller's effective role on the project. */
  role: Role;
}

export interface ProjectDocument {
  summary: ProjectSummary;
  project: Project;
}

export interface SaveProjectRequest {
  project: Project;
  /** Revision the client started from; server returns 409 if it moved on. */
  baseRevision: number;
  thumbnail?: string | null;
}

export interface SaveProjectResponse {
  revision: number;
  updatedAt: ISODate;
}

export interface ProjectVersion {
  id: Id;
  projectId: Id;
  revision: number;
  label: string;
  auto: boolean;
  createdAt: ISODate;
  authorId: Id | null;
  authorName: string | null;
  size: number;
}

// ---------------------------------------------------------------------------
// Sharing / publishing
// ---------------------------------------------------------------------------

export type ShareAccess = 'public' | 'workspace' | 'invited';

export interface Share {
  id: Id;
  projectId: Id;
  slug: string;
  name: string;
  access: ShareAccess;
  /** Emails allowed when access = invited. */
  invitedEmails: string[];
  hasPassword: boolean;
  expiresAt: ISODate | null;
  allowComments: boolean;
  allowDownload: boolean;
  showNotes: boolean;
  showSitemap: boolean;
  startPageId: Id | null;
  publishedRevision: number;
  publishedAt: ISODate;
  createdAt: ISODate;
  views: number;
  url: string;
}

export interface CreateShareRequest {
  name?: string;
  access: ShareAccess;
  invitedEmails?: string[];
  password?: string | null;
  expiresAt?: ISODate | null;
  allowComments?: boolean;
  allowDownload?: boolean;
  showNotes?: boolean;
  showSitemap?: boolean;
  startPageId?: Id | null;
}

export type UpdateShareRequest = Partial<CreateShareRequest> & { republish?: boolean };

export interface PublicShareInfo {
  slug: string;
  name: string;
  projectName: string;
  needsPassword: boolean;
  needsLogin: boolean;
  expired: boolean;
  allowComments: boolean;
  allowDownload: boolean;
  showNotes: boolean;
  showSitemap: boolean;
  watermark: boolean;
}

export interface PublishedPrototype {
  info: PublicShareInfo;
  project: Project;
  startPageId: Id | null;
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

export interface Comment {
  id: Id;
  projectId: Id;
  shareId: Id | null;
  pageId: Id;
  widgetId: Id | null;
  /** Pin position in page coordinates. Replies have no pin. */
  x: number | null;
  y: number | null;
  parentId: Id | null;
  body: string;
  mentions: Id[];
  authorId: Id | null;
  authorName: string;
  authorAvatar: string | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  resolved: boolean;
  resolvedBy: Id | null;
  resolvedAt: ISODate | null;
  reactions: Record<string, Id[]>;
  /** Sequential number of the pin on the page (threads only). */
  number: number | null;
}

export interface CreateCommentRequest {
  pageId: Id;
  widgetId?: Id | null;
  x?: number | null;
  y?: number | null;
  parentId?: Id | null;
  body: string;
  /** Guest name when commenting on a public share without an account. */
  guestName?: string;
}

// ---------------------------------------------------------------------------
// Notifications & connectors
// ---------------------------------------------------------------------------

export type NotificationEvent =
  | 'comment.created'
  | 'comment.replied'
  | 'comment.mentioned'
  | 'comment.resolved'
  | 'project.published'
  | 'project.updated'
  | 'member.invited'
  | 'member.joined'
  | 'billing.paid'
  | 'billing.failed'
  | 'billing.expiring';

export const NOTIFICATION_EVENTS: NotificationEvent[] = [
  'comment.created',
  'comment.replied',
  'comment.mentioned',
  'comment.resolved',
  'project.published',
  'project.updated',
  'member.invited',
  'member.joined',
  'billing.paid',
  'billing.failed',
  'billing.expiring',
];

export interface AppNotification {
  id: Id;
  event: NotificationEvent;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: ISODate;
  actor: { id: Id | null; name: string; avatarUrl: string | null } | null;
  workspaceId: Id | null;
  projectId: Id | null;
}

export interface NotificationPreferences {
  /** Per event: deliver in-app and/or by email. */
  events: Record<NotificationEvent, { inApp: boolean; email: boolean }>;
  /** Email digest instead of one mail per event. */
  emailDigest: 'off' | 'hourly' | 'daily';
}

export type ConnectorType = 'feishu' | 'slack' | 'dingtalk' | 'wecom' | 'teams' | 'webhook' | 'email';
export const CONNECTOR_TYPES: ConnectorType[] = ['feishu', 'slack', 'dingtalk', 'wecom', 'teams', 'webhook', 'email'];

export interface ConnectorConfig {
  /** Incoming webhook / robot URL (feishu, slack, dingtalk, wecom, teams, webhook). */
  webhookUrl?: string;
  /** Signing secret (feishu, dingtalk, webhook). Write-only: responses mask it. */
  secret?: string;
  /** Email recipients for the email connector. */
  recipients?: string[];
  /** Slack OAuth installs. */
  slackTeam?: string;
  slackChannel?: string;
  /** Extra HTTP headers for generic webhooks. */
  headers?: Record<string, string>;
}

export interface Connector {
  id: Id;
  workspaceId: Id;
  type: ConnectorType;
  name: string;
  config: ConnectorConfig;
  events: NotificationEvent[];
  /** Limit to some projects; empty = all projects in the workspace. */
  projectIds: Id[];
  enabled: boolean;
  createdAt: ISODate;
  lastDeliveryAt: ISODate | null;
  lastDeliveryStatus: 'ok' | 'failed' | null;
}

export interface UpsertConnectorRequest {
  type: ConnectorType;
  name: string;
  config: ConnectorConfig;
  events: NotificationEvent[];
  projectIds?: Id[];
  enabled?: boolean;
}

export interface ConnectorDelivery {
  id: Id;
  connectorId: Id;
  event: NotificationEvent;
  status: 'ok' | 'failed';
  statusCode: number | null;
  error: string | null;
  attempt: number;
  createdAt: ISODate;
}

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------

export type PaymentProvider = 'stripe' | 'wechatpay' | 'alipay';
export type SubscriptionStatus = 'active' | 'trialing' | 'past_due' | 'canceled' | 'expired' | 'none';

export interface Subscription {
  workspaceId: Id;
  plan: PlanId;
  interval: BillingInterval | null;
  currency: Currency | null;
  seats: number;
  status: SubscriptionStatus;
  provider: PaymentProvider | null;
  currentPeriodEnd: ISODate | null;
  cancelAtPeriodEnd: boolean;
  /** WeChat Pay / Alipay plans are prepaid and do not renew by themselves. */
  autoRenew: boolean;
}

export interface Invoice {
  id: Id;
  workspaceId: Id;
  number: string;
  amount: number;
  currency: Currency;
  status: 'paid' | 'open' | 'void' | 'refunded';
  provider: PaymentProvider;
  description: string;
  periodStart: ISODate | null;
  periodEnd: ISODate | null;
  issuedAt: ISODate;
  /** Link to a printable invoice. */
  url: string | null;
}

export interface BillingOverview {
  subscription: Subscription;
  invoices: Invoice[];
  usage: { projects: number; storageMb: number; shares: number; members: number };
  /** Which payment providers this server has keys for. */
  providers: PaymentProvider[];
}

export interface CheckoutRequest {
  plan: Exclude<PlanId, 'free' | 'enterprise'>;
  interval: BillingInterval;
  currency: Currency;
  seats?: number;
  provider: PaymentProvider;
  /** Where to send the browser after a redirect-based checkout. */
  returnUrl?: string;
  /** Alipay: 'page' (desktop web) or 'qrcode'. WeChat: 'native' (QR code) or 'h5'. */
  mode?: 'page' | 'qrcode' | 'native' | 'h5';
}

export type CheckoutResponse =
  | { kind: 'redirect'; url: string; orderId: Id }
  | { kind: 'qrcode'; codeUrl: string; orderId: Id; amount: number; currency: Currency; expiresAt: ISODate };

export interface OrderStatus {
  orderId: Id;
  status: 'pending' | 'paid' | 'failed' | 'expired' | 'canceled';
  plan: PlanId;
  amount: number;
  currency: Currency;
}

export interface EnterpriseLeadRequest {
  name: string;
  email: string;
  company: string;
  seats: number;
  phone?: string;
  message?: string;
  needs?: Array<'sso' | 'auditLog' | 'selfHost' | 'invoice' | 'training' | 'other'>;
}

// ---------------------------------------------------------------------------
// Enterprise
// ---------------------------------------------------------------------------

export interface SsoConfig {
  enabled: boolean;
  type: 'oidc' | 'saml';
  /** Email domains that are routed to this SSO. */
  domains: string[];
  enforce: boolean;
  oidc?: { issuer: string; clientId: string; clientSecret?: string; scopes?: string };
  saml?: { entryPoint: string; issuer: string; idpCert: string; signatureAlgorithm?: 'sha256' | 'sha512' };
  /** Read-only values to paste into the identity provider. */
  serviceProvider?: { acsUrl: string; entityId: string; metadataUrl: string; oidcRedirectUri: string };
  defaultRole: Role;
}

export interface AuditLogEntry {
  id: Id;
  workspaceId: Id;
  actorId: Id | null;
  actorName: string | null;
  action: string;
  targetType: string | null;
  targetId: Id | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: ISODate;
}

// ---------------------------------------------------------------------------
// Errors & pagination
// ---------------------------------------------------------------------------

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

// ---------------------------------------------------------------------------
// Realtime (WebSocket at /api/v1/realtime?token=...)
// ---------------------------------------------------------------------------

/** JSON patch in immer's format. */
export interface WirePatch {
  op: 'replace' | 'remove' | 'add';
  path: (string | number)[];
  value?: unknown;
}

export interface Presence {
  clientId: string;
  userId: Id;
  name: string;
  avatarUrl: string | null;
  color: string;
  pageId: Id | null;
  cursor: { x: number; y: number } | null;
  selection: Id[];
}

export type ClientMessage =
  | { type: 'join'; projectId: Id; revision: number }
  | { type: 'leave'; projectId: Id }
  | { type: 'patch'; projectId: Id; baseRevision: number; patches: WirePatch[]; opId: string }
  | { type: 'presence'; projectId: Id; presence: Omit<Presence, 'clientId' | 'userId' | 'name' | 'avatarUrl' | 'color'> }
  | { type: 'ping' };

export type ServerMessage =
  | { type: 'joined'; projectId: Id; revision: number; clientId: string; peers: Presence[]; /** Patches the client missed since its revision, or a full snapshot. */ catchUp: { patches: WirePatch[] } | { project: Project } }
  | { type: 'patch'; projectId: Id; revision: number; patches: WirePatch[]; fromClientId: string; userId: Id }
  | { type: 'ack'; projectId: Id; opId: string; revision: number }
  | { type: 'reject'; projectId: Id; opId: string; reason: string }
  | { type: 'presence'; projectId: Id; presence: Presence }
  | { type: 'peer-left'; projectId: Id; clientId: string }
  | { type: 'notification'; notification: AppNotification }
  | { type: 'comment'; projectId: Id; comment: Comment; action: 'created' | 'updated' | 'deleted' }
  | { type: 'error'; message: string }
  | { type: 'pong' };
