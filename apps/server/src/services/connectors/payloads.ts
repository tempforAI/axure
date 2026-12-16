import { createHmac } from 'node:crypto';
import type { ConnectorConfig, ConnectorType, NotificationEvent } from '@prototyle/api';
import type { EventMessage } from '../notifications';

/**
 * Message builders and request signing for each connector type. Pure functions, so every
 * payload and signature can be unit-tested without network access.
 */

export interface OutgoingRequest {
  url: string;
  method: 'POST';
  headers: Record<string, string>;
  body: string;
}

export const EVENT_LABELS: Record<NotificationEvent, { en: string; zh: string }> = {
  'comment.created': { en: 'New comment', zh: '新评论' },
  'comment.replied': { en: 'New reply', zh: '新回复' },
  'comment.mentioned': { en: 'Mention', zh: '有人提到了你' },
  'comment.resolved': { en: 'Comment resolved', zh: '评论已解决' },
  'project.published': { en: 'Prototype published', zh: '原型已发布' },
  'project.updated': { en: 'Project updated', zh: '项目已更新' },
  'member.invited': { en: 'Member invited', zh: '已邀请成员' },
  'member.joined': { en: 'Member joined', zh: '新成员加入' },
  'billing.paid': { en: 'Payment received', zh: '付款成功' },
  'billing.failed': { en: 'Payment failed', zh: '付款失败' },
  'billing.expiring': { en: 'Plan expiring', zh: '套餐即将到期' },
};

const contextLine = (m: EventMessage) => [m.workspaceName, m.projectName, m.actorName ? `by ${m.actorName}` : null].filter(Boolean).join(' · ');
const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ---------------------------------------------------------------- signatures

/** Feishu / Lark custom bot: base64(HMAC-SHA256(key = `${timestamp}\n${secret}`, message = "")). Timestamp in seconds. */
export function feishuSign(timestamp: string, secret: string): string {
  return createHmac('sha256', `${timestamp}\n${secret}`).update('').digest('base64');
}

/** DingTalk robot: urlEncode(base64(HMAC-SHA256(key = secret, message = `${timestamp}\n${secret}`))). Timestamp in ms. */
export function dingtalkSign(timestamp: string, secret: string): string {
  return encodeURIComponent(createHmac('sha256', secret).update(`${timestamp}\n${secret}`).digest('base64'));
}

/** Generic webhook: hex HMAC-SHA256 of `${timestamp}.${body}`. */
export function webhookSignature(timestamp: string, body: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

// ---------------------------------------------------------------- payloads

export function feishuPayload(m: EventMessage, secret: string | undefined, now: Date): Record<string, unknown> {
  const label = EVENT_LABELS[m.event];
  const elements: unknown[] = [];
  if (m.body) elements.push({ tag: 'div', text: { tag: 'lark_md', content: truncate(m.body, 2000) } });
  const ctx = contextLine(m);
  if (ctx) elements.push({ tag: 'note', elements: [{ tag: 'plain_text', content: ctx }] });
  if (m.link) elements.push({ tag: 'action', actions: [{ tag: 'button', text: { tag: 'plain_text', content: '在 Prototyle 中打开 / Open' }, type: 'primary', url: m.link }] });
  const payload: Record<string, unknown> = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: { template: m.event.startsWith('billing.failed') ? 'red' : 'blue', title: { tag: 'plain_text', content: truncate(`${label.zh} · ${m.title}`, 200) } },
      elements,
    },
  };
  if (secret) {
    const ts = String(Math.floor(now.getTime() / 1000));
    payload.timestamp = ts;
    payload.sign = feishuSign(ts, secret);
  }
  return payload;
}

export function dingtalkPayload(m: EventMessage): Record<string, unknown> {
  const label = EVENT_LABELS[m.event];
  const ctx = contextLine(m);
  const text = [`### ${m.title}`, m.body ? m.body.slice(0, 2000) : '', ctx ? `> ${ctx}` : ''].filter(Boolean).join('\n\n');
  if (m.link) return { msgtype: 'actionCard', actionCard: { title: `${label.zh}：${truncate(m.title, 60)}`, text, btnOrientation: '0', singleTitle: '在 Prototyle 中打开', singleURL: m.link } };
  return { msgtype: 'markdown', markdown: { title: `${label.zh}：${truncate(m.title, 60)}`, text } };
}

export function dingtalkUrl(webhookUrl: string, secret: string | undefined, now: Date): string {
  if (!secret) return webhookUrl;
  const ts = String(now.getTime());
  return `${webhookUrl}${webhookUrl.includes('?') ? '&' : '?'}timestamp=${ts}&sign=${dingtalkSign(ts, secret)}`;
}

export function wecomPayload(m: EventMessage): Record<string, unknown> {
  const ctx = contextLine(m);
  const parts = [`**${m.title}**`];
  if (m.body) parts.push(`> ${m.body.replace(/\n/g, '\n> ')}`);
  if (ctx) parts.push(`<font color="comment">${ctx}</font>`);
  if (m.link) parts.push(`[在 Prototyle 中打开 / Open](${m.link})`);
  let content = parts.join('\n');
  // WeCom limits markdown content to 4096 bytes.
  while (Buffer.byteLength(content) > 4000) content = `${content.slice(0, Math.floor(content.length * 0.9))}…`;
  return { msgtype: 'markdown', markdown: { content } };
}

const slackEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function slackPayload(m: EventMessage): Record<string, unknown> {
  const blocks: unknown[] = [{ type: 'header', text: { type: 'plain_text', text: truncate(m.title, 150), emoji: true } }];
  if (m.body) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: truncate(slackEscape(m.body), 2900) } });
  const ctx = contextLine(m);
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: slackEscape([EVENT_LABELS[m.event].en, ctx].filter(Boolean).join(' · ')) }] });
  if (m.link) blocks.push({ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open in Prototyle' }, url: m.link, style: 'primary' }] });
  return { text: m.title, blocks };
}

export function teamsPayload(m: EventMessage): Record<string, unknown> {
  const body: unknown[] = [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', text: m.title, wrap: true }];
  if (m.body) body.push({ type: 'TextBlock', text: truncate(m.body, 2000), wrap: true });
  const ctx = contextLine(m);
  if (ctx) body.push({ type: 'TextBlock', text: ctx, isSubtle: true, size: 'Small', spacing: 'None', wrap: true });
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body,
          actions: m.link ? [{ type: 'Action.OpenUrl', title: 'Open in Prototyle', url: m.link }] : [],
        },
      },
    ],
  };
}

export function webhookPayload(m: EventMessage): Record<string, unknown> {
  return {
    id: m.id,
    event: m.event,
    createdAt: m.createdAt,
    title: m.title,
    body: m.body,
    link: m.link,
    workspace: m.workspaceId ? { id: m.workspaceId, name: m.workspaceName } : null,
    project: m.projectId ? { id: m.projectId, name: m.projectName } : null,
    actor: m.actorName ? { name: m.actorName } : null,
  };
}

const RESERVED_HEADERS = new Set(['host', 'content-length', 'content-type', 'transfer-encoding', 'connection', 'x-prototyle-signature', 'x-prototyle-timestamp', 'x-prototyle-event', 'x-prototyle-delivery']);

/** Build the HTTP request for a connector (all types except email). */
export function buildRequest(type: Exclude<ConnectorType, 'email'>, cfg: ConnectorConfig, m: EventMessage, now: Date): OutgoingRequest {
  const url = cfg.webhookUrl ?? '';
  const json = (v: unknown) => JSON.stringify(v);
  const headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8' };
  switch (type) {
    case 'feishu':
      return { url, method: 'POST', headers, body: json(feishuPayload(m, cfg.secret, now)) };
    case 'dingtalk':
      return { url: dingtalkUrl(url, cfg.secret, now), method: 'POST', headers, body: json(dingtalkPayload(m)) };
    case 'wecom':
      return { url, method: 'POST', headers, body: json(wecomPayload(m)) };
    case 'slack':
      return { url, method: 'POST', headers, body: json(slackPayload(m)) };
    case 'teams':
      return { url, method: 'POST', headers, body: json(teamsPayload(m)) };
    case 'webhook': {
      const body = json(webhookPayload(m));
      const ts = String(Math.floor(now.getTime() / 1000));
      for (const [k, v] of Object.entries(cfg.headers ?? {})) if (!RESERVED_HEADERS.has(k.toLowerCase()) && /^[A-Za-z0-9-]{1,64}$/.test(k)) headers[k] = String(v).replace(/[\r\n]/g, '');
      headers['user-agent'] = 'Prototyle-Webhooks/1.0';
      headers['x-prototyle-event'] = m.event;
      headers['x-prototyle-delivery'] = m.id;
      headers['x-prototyle-timestamp'] = ts;
      if (cfg.secret) headers['x-prototyle-signature'] = webhookSignature(ts, body, cfg.secret);
      return { url, method: 'POST', headers, body };
    }
  }
}

/** Interpret a provider response; returns an error message or null when delivered. */
export function checkResponse(type: ConnectorType, status: number, body: string): string | null {
  if (status < 200 || status >= 300) return `HTTP ${status}${body ? `: ${body.slice(0, 200)}` : ''}`;
  let data: Record<string, unknown> | null = null;
  try {
    data = body ? (JSON.parse(body) as Record<string, unknown>) : null;
  } catch {
    data = null;
  }
  switch (type) {
    case 'feishu': {
      const code = data?.code ?? data?.StatusCode;
      return code === 0 || code === undefined ? null : `Feishu error ${String(code)}: ${String(data?.msg ?? data?.StatusMessage ?? '')}`;
    }
    case 'dingtalk':
    case 'wecom':
      return data && data.errcode !== undefined && data.errcode !== 0 ? `${type === 'dingtalk' ? 'DingTalk' : 'WeCom'} error ${String(data.errcode)}: ${String(data.errmsg ?? '')}` : null;
    case 'slack':
      return body && body !== 'ok' && !data ? `Slack: ${body.slice(0, 200)}` : null;
    default:
      return null;
  }
}

/** Expected webhook hosts for the chat platforms (catches pasted wrong URLs early). */
export const KNOWN_HOSTS: Partial<Record<ConnectorType, RegExp>> = {
  feishu: /^(open\.feishu\.cn|open\.larksuite\.com)$/,
  dingtalk: /^oapi\.dingtalk\.com$/,
  wecom: /^qyapi\.weixin\.qq\.com$/,
  slack: /^hooks\.slack\.com$/,
};
