import type { OAuthProvider } from '@prototyle/api';
import type { Ctx } from '../context';
import type { MailMessage } from '../lib/mailer';
import { buildProviders, type OAuthProviderImpl } from '../oauth';
import { RealtimeHub } from '../realtime/hub';
import type { PubSub } from '../realtime/pubsub';
import { AuditService } from './audit';
import { AuthService } from './auth';
import { BillingService } from './billing';
import { CommentService } from './comments';
import { ConnectorService } from './connectors';
import { EntitlementService } from './entitlements';
import { NotificationService } from './notifications';
import { ProjectService } from './projects';
import { RedirectFlowService } from './redirects';
import { ShareService } from './shares';
import { SsoService } from './sso';
import { UserService } from './users';
import { WorkspaceService } from './workspaces';

export interface Services {
  ctx: Ctx;
  hub: RealtimeHub;
  /** Mail that never throws (failures are logged). */
  mail: { send(msg: MailMessage): Promise<void> };
  oauth: Partial<Record<OAuthProvider, OAuthProviderImpl>>;
  users: UserService;
  audit: AuditService;
  entitlements: EntitlementService;
  workspaces: WorkspaceService;
  auth: AuthService;
  redirects: RedirectFlowService;
  sso: SsoService;
  projects: ProjectService;
  shares: ShareService;
  comments: CommentService;
  notifications: NotificationService;
  connectors: ConnectorService;
  billing: BillingService;
}

export function createServices(ctx: Ctx, pubsub: PubSub): Services {
  const svc = { ctx } as Services;
  svc.hub = new RealtimeHub(pubsub);
  svc.mail = {
    async send(msg) {
      try {
        await ctx.mailer.send(msg);
      } catch (err) {
        ctx.log.error({ err, subject: msg.subject }, 'failed to send email');
      }
    },
  };
  svc.oauth = buildProviders(ctx.config, ctx.fetch, ctx.now);
  svc.users = new UserService(ctx);
  svc.audit = new AuditService(ctx);
  svc.entitlements = new EntitlementService(ctx);
  svc.workspaces = new WorkspaceService(ctx, svc);
  svc.auth = new AuthService(ctx, svc);
  svc.redirects = new RedirectFlowService(ctx);
  svc.sso = new SsoService(ctx, svc);
  svc.projects = new ProjectService(ctx, svc);
  svc.shares = new ShareService(ctx, svc);
  svc.comments = new CommentService(ctx, svc);
  svc.notifications = new NotificationService(ctx, svc);
  svc.connectors = new ConnectorService(ctx, svc);
  svc.billing = new BillingService(ctx, svc);
  return svc;
}
