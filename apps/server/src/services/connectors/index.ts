import { CONNECTOR_TYPES, NOTIFICATION_EVENTS, planHas, type Connector, type ConnectorConfig, type ConnectorDelivery, type ConnectorType, type NotificationEvent, type UpsertConnectorRequest } from '@prototyle/api';
import type { Ctx, ReqMeta } from '../../context';
import { decryptJson, encryptJson, newId } from '../../lib/crypto';
import { badRequest, notFound } from '../../lib/errors';
import { mailLayout } from '../../lib/mailer';
import { assertSafeUrl, UnsafeUrlError } from '../../lib/ssrf';
import { iso, isoNN } from '../../lib/time';
import type { Services } from '../index';
import type { EventMessage } from '../notifications';
import { buildRequest, checkResponse, EVENT_LABELS, KNOWN_HOSTS } from './payloads';

export * from './payloads';

interface ConnectorRow {
  id: string;
  workspace_id: string;
  type: ConnectorType;
  name: string;
  config_enc: string;
  events: NotificationEvent[];
  project_ids: string[];
  enabled: boolean;
  created_at: Date;
  last_delivery_at: Date | null;
  last_delivery_status: 'ok' | 'failed' | null;
}

export const MASK = '••••••••';

export class ConnectorService {
  /** Delays before retry attempts 2 and 3. */
  retryDelays = [2_000, 10_000];

  constructor(
    private ctx: Ctx,
    private svc: Services,
  ) {}

  private config(r: ConnectorRow): ConnectorConfig {
    return decryptJson<ConnectorConfig>(this.ctx.config.encryptionKey, r.config_enc);
  }

  private toConnector(r: ConnectorRow): Connector {
    const cfg = this.config(r);
    return {
      id: r.id,
      workspaceId: r.workspace_id,
      type: r.type,
      name: r.name,
      config: { ...cfg, secret: cfg.secret ? MASK : undefined },
      events: r.events,
      projectIds: r.project_ids,
      enabled: r.enabled,
      createdAt: isoNN(r.created_at),
      lastDeliveryAt: iso(r.last_delivery_at),
      lastDeliveryStatus: r.last_delivery_status,
    };
  }

  private async requireAccess(workspaceId: string, userId: string, type?: ConnectorType): Promise<void> {
    await this.svc.workspaces.requireRole(workspaceId, userId, 'admin');
    await this.svc.entitlements.require(workspaceId, 'connectors', 'connectors');
    if (type === 'webhook') await this.svc.entitlements.require(workspaceId, 'webhooks', 'webhooks');
  }

  private async load(id: string, userId: string): Promise<ConnectorRow> {
    const r = await this.ctx.db.one<ConnectorRow>('SELECT * FROM connectors WHERE id = $1', [id]);
    if (!r) throw notFound('Connector');
    await this.svc.workspaces.requireRole(r.workspace_id, userId, 'admin');
    return r;
  }

  async list(workspaceId: string, userId: string): Promise<Connector[]> {
    await this.svc.workspaces.requireRole(workspaceId, userId, 'admin');
    const rows = await this.ctx.db.query<ConnectorRow>('SELECT * FROM connectors WHERE workspace_id = $1 ORDER BY created_at', [workspaceId]);
    return rows.map((r) => this.toConnector(r));
  }

  /** Validate type-specific settings; resolves webhook hosts to block internal addresses. */
  async validate(type: ConnectorType, cfg: ConnectorConfig): Promise<ConnectorConfig> {
    if (type === 'email') {
      const recipients = [...new Set((cfg.recipients ?? []).map((e) => e.trim().toLowerCase()))].filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
      if (!recipients.length) throw badRequest('Add at least one email recipient.', 'invalid_connector');
      if (recipients.length > 50) throw badRequest('At most 50 recipients.', 'invalid_connector');
      return { recipients };
    }
    if (!cfg.webhookUrl) throw badRequest('Webhook URL is required.', 'invalid_connector');
    let url: URL;
    try {
      url = await assertSafeUrl(cfg.webhookUrl, { resolver: this.ctx.resolver, allowHttp: this.ctx.config.allowInsecureWebhooks });
    } catch (err) {
      if (err instanceof UnsafeUrlError) throw badRequest(err.message, 'unsafe_url');
      throw err;
    }
    const known = KNOWN_HOSTS[type];
    if (known && !known.test(url.hostname)) throw badRequest(`This does not look like a ${type} webhook URL.`, 'invalid_connector');
    const out: ConnectorConfig = { webhookUrl: url.toString() };
    if (cfg.secret) out.secret = String(cfg.secret).slice(0, 500);
    if (type === 'slack') {
      if (cfg.slackTeam) out.slackTeam = String(cfg.slackTeam).slice(0, 200);
      if (cfg.slackChannel) out.slackChannel = String(cfg.slackChannel).slice(0, 200);
    }
    if (type === 'webhook' && cfg.headers) {
      const entries = Object.entries(cfg.headers).slice(0, 20);
      for (const [k] of entries) if (!/^[A-Za-z0-9-]{1,64}$/.test(k)) throw badRequest(`Invalid header name ${k}.`, 'invalid_connector');
      out.headers = Object.fromEntries(entries.map(([k, v]) => [k, String(v).replace(/[\r\n]/g, '').slice(0, 1000)]));
    }
    return out;
  }

  private cleanEvents(events: NotificationEvent[] | undefined): NotificationEvent[] {
    return [...new Set((events ?? []).filter((e) => NOTIFICATION_EVENTS.includes(e)))];
  }

  async create(workspaceId: string, userId: string, req: UpsertConnectorRequest, meta: ReqMeta): Promise<Connector> {
    if (!CONNECTOR_TYPES.includes(req.type)) throw badRequest('Unknown connector type.');
    await this.requireAccess(workspaceId, userId, req.type);
    const cfg = await this.validate(req.type, req.config ?? {});
    const row = (await this.ctx.db.one<ConnectorRow>(
      `INSERT INTO connectors (id, workspace_id, type, name, config_enc, events, project_ids, enabled, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [newId(), workspaceId, req.type, (req.name ?? '').trim().slice(0, 100) || req.type, encryptJson(this.ctx.config.encryptionKey, cfg), this.cleanEvents(req.events), (req.projectIds ?? []).slice(0, 500), req.enabled ?? true, userId],
    ))!;
    await this.svc.audit.log({ workspaceId, actorId: userId, action: 'connector.create', targetType: 'connector', targetId: row.id, metadata: { type: row.type, name: row.name }, meta });
    return this.toConnector(row);
  }

  /** Used by the Slack install flow (the access check happened when the flow started). */
  async createInstalled(workspaceId: string, userId: string, type: ConnectorType, name: string, cfg: ConnectorConfig, events: NotificationEvent[]): Promise<Connector> {
    const row = (await this.ctx.db.one<ConnectorRow>(
      `INSERT INTO connectors (id, workspace_id, type, name, config_enc, events, project_ids, enabled, created_by) VALUES ($1, $2, $3, $4, $5, $6, '{}', true, $7) RETURNING *`,
      [newId(), workspaceId, type, name.slice(0, 100), encryptJson(this.ctx.config.encryptionKey, cfg), events, userId],
    ))!;
    await this.svc.audit.log({ workspaceId, actorId: userId, action: 'connector.create', targetType: 'connector', targetId: row.id, metadata: { type, name, via: 'oauth' }, meta: null });
    return this.toConnector(row);
  }

  async update(id: string, userId: string, req: Partial<UpsertConnectorRequest>, meta: ReqMeta): Promise<Connector> {
    const row = await this.load(id, userId);
    const type = req.type ?? row.type;
    if (!CONNECTOR_TYPES.includes(type)) throw badRequest('Unknown connector type.');
    await this.requireAccess(row.workspace_id, userId, type);
    let configEnc = row.config_enc;
    if (req.config || req.type) {
      const prev = this.config(row);
      const merged: ConnectorConfig = { ...prev, ...(req.config ?? {}) };
      // The masked secret (or an omitted one) keeps the stored value.
      if (!req.config || req.config.secret === undefined || req.config.secret === MASK) merged.secret = prev.secret;
      configEnc = encryptJson(this.ctx.config.encryptionKey, await this.validate(type, merged));
    }
    const updated = (await this.ctx.db.one<ConnectorRow>(
      `UPDATE connectors SET type = $2, name = $3, config_enc = $4, events = $5, project_ids = $6, enabled = $7, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, type, req.name?.trim().slice(0, 100) || row.name, configEnc, req.events ? this.cleanEvents(req.events) : row.events, req.projectIds ?? row.project_ids, req.enabled ?? row.enabled],
    ))!;
    await this.svc.audit.log({ workspaceId: row.workspace_id, actorId: userId, action: 'connector.update', targetType: 'connector', targetId: id, metadata: { type }, meta });
    return this.toConnector(updated);
  }

  async remove(id: string, userId: string, meta: ReqMeta): Promise<void> {
    const row = await this.load(id, userId);
    await this.ctx.db.exec('DELETE FROM connectors WHERE id = $1', [id]);
    await this.svc.audit.log({ workspaceId: row.workspace_id, actorId: userId, action: 'connector.delete', targetType: 'connector', targetId: id, metadata: { type: row.type }, meta });
  }

  async deliveries(id: string, userId: string): Promise<ConnectorDelivery[]> {
    await this.load(id, userId);
    const rows = await this.ctx.db.query<{ id: string; connector_id: string; event: NotificationEvent; status: 'ok' | 'failed'; status_code: number | null; error: string | null; attempt: number; created_at: Date }>(
      'SELECT * FROM connector_deliveries WHERE connector_id = $1 ORDER BY created_at DESC LIMIT 100',
      [id],
    );
    return rows.map((r) => ({ id: r.id, connectorId: r.connector_id, event: r.event, status: r.status, statusCode: r.status_code, error: r.error, attempt: r.attempt, createdAt: isoNN(r.created_at) }));
  }

  /** Send a sample message once (no retries) and return the delivery record. */
  async test(id: string, userId: string): Promise<ConnectorDelivery> {
    const row = await this.load(id, userId);
    await this.requireAccess(row.workspace_id, userId, row.type);
    const ws = await this.svc.workspaces.row(row.workspace_id);
    const user = await this.svc.users.get(userId);
    const msg: EventMessage = {
      id: newId(),
      event: row.events[0] ?? 'comment.created',
      title: 'Prototyle connector test / 连接器测试',
      body: `This is a test message for "${row.name}". 这是一条测试消息。`,
      link: this.ctx.config.publicAppUrl,
      workspaceId: row.workspace_id,
      workspaceName: ws?.name ?? null,
      projectId: null,
      projectName: null,
      actorName: user?.name ?? null,
      createdAt: this.ctx.now().toISOString(),
    };
    return this.deliver(row, msg, 1);
  }

  /** Deliver an event to every matching enabled connector of its workspace (retries in the background). */
  async dispatch(msg: EventMessage): Promise<void> {
    if (!msg.workspaceId) return;
    const ent = await this.svc.entitlements.get(msg.workspaceId);
    if (!planHas(ent.plan, 'connectors')) return;
    const rows = await this.ctx.db.query<ConnectorRow>(
      `SELECT * FROM connectors WHERE workspace_id = $1 AND enabled AND $2 = ANY(events) AND (cardinality(project_ids) = 0 OR $3::text = ANY(project_ids))`,
      [msg.workspaceId, msg.event, msg.projectId],
    );
    for (const row of rows) {
      if (row.type === 'webhook' && !planHas(ent.plan, 'webhooks')) continue;
      void this.svc.notifications.track(this.deliverWithRetry(row, msg));
    }
  }

  private async deliverWithRetry(row: ConnectorRow, msg: EventMessage): Promise<void> {
    const attempts = this.retryDelays.length + 1;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const d = await this.deliver(row, msg, attempt);
      if (d.status === 'ok') return;
      // Client errors other than rate limiting will not fix themselves.
      if (d.statusCode && d.statusCode >= 400 && d.statusCode < 500 && d.statusCode !== 429) return;
      const wait = this.retryDelays[attempt - 1];
      if (wait === undefined) return;
      await new Promise((r) => setTimeout(r, wait * (0.8 + Math.random() * 0.4)));
    }
  }

  private async deliver(row: ConnectorRow, msg: EventMessage, attempt: number): Promise<ConnectorDelivery> {
    let status: 'ok' | 'failed' = 'ok';
    let statusCode: number | null = null;
    let error: string | null = null;
    try {
      const cfg = this.config(row);
      if (row.type === 'email') {
        const label = EVENT_LABELS[msg.event];
        const mail = mailLayout({
          title: msg.title,
          lines: [msg.body, [msg.workspaceName, msg.projectName].filter(Boolean).join(' · ')].filter(Boolean),
          action: msg.link ? { label: 'Open in Prototyle / 在 Prototyle 中打开', url: msg.link } : undefined,
          footer: `${label.en} · ${row.name}`,
        });
        await this.ctx.mailer.send({ to: cfg.recipients ?? [], subject: `[Prototyle] ${msg.title}`, ...mail });
      } else {
        const req = buildRequest(row.type, cfg, msg, this.ctx.now());
        const res = await this.ctx.webhookTransport({ url: req.url, method: req.method, headers: req.headers, body: req.body, timeoutMs: 10_000 });
        statusCode = res.status;
        error = checkResponse(row.type, res.status, res.body);
        if (error) status = 'failed';
      }
    } catch (err) {
      status = 'failed';
      error = (err as Error).message.slice(0, 500);
    }
    const id = newId();
    await this.ctx.db.exec(`INSERT INTO connector_deliveries (id, connector_id, event, status, status_code, error, attempt) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [id, row.id, msg.event, status, statusCode, error, attempt]);
    await this.ctx.db.exec(`UPDATE connectors SET last_delivery_at = now(), last_delivery_status = $2 WHERE id = $1`, [row.id, status]);
    return { id, connectorId: row.id, event: msg.event, status, statusCode, error, attempt, createdAt: this.ctx.now().toISOString() };
  }

  // ------------------------------------------------------------ Slack "Add to Slack"

  slackAuthorizeUrl(state: string): string {
    const slack = this.ctx.config.slack!;
    return `https://slack.com/oauth/v2/authorize?${new URLSearchParams({ client_id: slack.clientId, scope: 'incoming-webhook', redirect_uri: this.slackRedirectUri(), state })}`;
  }

  slackRedirectUri(): string {
    return `${this.ctx.config.publicApiUrl}/api/v1/connectors/slack/oauth/callback`;
  }

  async slackInstall(code: string, workspaceId: string, userId: string): Promise<Connector> {
    const slack = this.ctx.config.slack!;
    const res = await this.ctx.fetch('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: slack.clientId, client_secret: slack.clientSecret, code, redirect_uri: this.slackRedirectUri() }).toString(),
    });
    const data = (await res.json()) as { ok: boolean; error?: string; team?: { name?: string }; incoming_webhook?: { url?: string; channel?: string } };
    if (!data.ok || !data.incoming_webhook?.url) throw badRequest(`Slack did not complete the installation${data.error ? `: ${data.error}` : ''}.`, 'slack_install_failed');
    const cfg = await this.validate('slack', { webhookUrl: data.incoming_webhook.url, slackTeam: data.team?.name, slackChannel: data.incoming_webhook.channel });
    const events: NotificationEvent[] = ['comment.created', 'comment.replied', 'comment.mentioned', 'project.published'];
    return this.createInstalled(workspaceId, userId, 'slack', `Slack ${data.incoming_webhook.channel ?? ''}`.trim(), cfg, events);
  }
}
