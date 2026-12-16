import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { CheckCircle2, History, Pencil, Plus, Send, Trash2, XCircle } from 'lucide-react';
import { CONNECTOR_TYPES, NOTIFICATION_EVENTS, type Connector, type ConnectorDelivery, type ConnectorType, type NotificationEvent, type ProjectSummary, type UpsertConnectorRequest } from '@prototyle/api';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { Badge, Empty, Field, Spinner, Switch } from '../../components/ui';
import { appUrl } from '../../config';
import { useT } from '../../i18n';
import { reportError } from '../../lib/errors';
import { eventLabel } from '../../lib/events';
import { formatDate, relativeTime } from '../../lib/format';
import { clearReturnParams, readReturnParam } from '../../lib/params';
import { useAuth, useWorkspace } from '../../store/auth';
import { toast } from '../../store/ui';
import { LoadError, PlanGate, Section, SettingsPage, useCanManage, useLoad } from './common';

export const CONNECTOR_META: Record<ConnectorType, { name: string; color: string; hint: string }> = {
  feishu: { name: 'Feishu / Lark', color: '#3370ff', hint: 'Custom bot webhook URL from a Feishu group (Settings → Bots → Custom bot).' },
  slack: { name: 'Slack', color: '#611f69', hint: 'Install the app, or paste an incoming webhook URL.' },
  dingtalk: { name: 'DingTalk', color: '#1677ff', hint: 'Custom robot webhook URL from a DingTalk group.' },
  wecom: { name: 'WeCom', color: '#07c160', hint: 'Group robot webhook URL from a WeCom group chat.' },
  teams: { name: 'Microsoft Teams', color: '#5b5fc7', hint: 'Incoming webhook / workflow URL for a Teams channel.' },
  webhook: { name: 'Webhook', color: '#646a73', hint: 'Any HTTPS endpoint. Requests are JSON and signed with your secret.' },
  email: { name: 'Email', color: '#f5a623', hint: 'Send notifications to a list of addresses.' },
};

const DEFAULT_EVENTS: NotificationEvent[] = ['comment.created', 'comment.mentioned', 'project.published'];

function ConnectorIcon({ type, size = 32 }: { type: ConnectorType; size?: number }) {
  const m = CONNECTOR_META[type];
  return (
    <span className="pw-connector-icon" style={{ background: m.color, width: size, height: size }} aria-hidden>
      {m.name[0]}
    </span>
  );
}

function validUrl(v: string): boolean {
  try {
    return new URL(v).protocol === 'https:';
  } catch {
    return false;
  }
}

function ConnectorDialog({ initial, type, projects, onSaved, onClose }: { initial: Connector | null; type: ConnectorType; projects: ProjectSummary[]; onSaved(c: Connector): void; onClose(): void }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const ws = useWorkspace()!;
  const meta = CONNECTOR_META[type];
  const [name, setName] = useState(initial?.name ?? meta.name);
  const [webhookUrl, setWebhookUrl] = useState(initial?.config.webhookUrl ?? '');
  const [secret, setSecret] = useState('');
  const [recipients, setRecipients] = useState((initial?.config.recipients ?? []).join(', '));
  const [headers, setHeaders] = useState<Array<[string, string]>>(Object.entries(initial?.config.headers ?? {}));
  const [events, setEvents] = useState<NotificationEvent[]>(initial?.events ?? DEFAULT_EVENTS);
  const [allProjects, setAllProjects] = useState(!initial?.projectIds.length);
  const [projectIds, setProjectIds] = useState<string[]>(initial?.projectIds ?? []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const usesUrl = type !== 'email' && !(type === 'slack' && initial?.config.slackTeam);
  const usesSecret = type === 'feishu' || type === 'dingtalk' || type === 'webhook';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (usesUrl && !validUrl(webhookUrl.trim())) return setError(t('Enter a valid https:// webhook URL.'));
    const list = recipients.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    if (type === 'email' && (!list.length || list.some((r) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r)))) return setError(t('Enter one or more valid email addresses.'));
    if (!events.length) return setError(t('Choose at least one event.'));
    const config: UpsertConnectorRequest['config'] = {};
    if (usesUrl) config.webhookUrl = webhookUrl.trim();
    if (usesSecret && secret) config.secret = secret;
    if (type === 'email') config.recipients = list;
    if (type === 'webhook') config.headers = Object.fromEntries(headers.filter(([k]) => k.trim()).map(([k, v]) => [k.trim(), v]));
    const req: UpsertConnectorRequest = { type, name: name.trim() || meta.name, config, events, projectIds: allProjects ? [] : projectIds };
    setBusy(true);
    try {
      const saved = initial ? await api.updateConnector(initial.id, req) : await api.createConnector(ws.id, { ...req, enabled: true });
      onSaved(saved);
      toast(initial ? t('Connector saved.') : t('Connector added.'), 'success');
      onClose();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={initial ? t('Edit {name}', { name: meta.name }) : t('Add {name}', { name: meta.name })} onClose={onClose} width={620}>
      <form className="pw-form" onSubmit={submit}>
        <p className="pw-muted pw-small">{t(meta.hint)}</p>
        <Field label={t('Name')} htmlFor="cn-name">
          <input id="cn-name" className="pw-input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {usesUrl && (
          <Field label={t('Webhook URL')} htmlFor="cn-url">
            <input id="cn-url" className="pw-input" type="url" required placeholder="https://" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} />
          </Field>
        )}
        {type === 'slack' && initial?.config.slackTeam && (
          <p>
            {t('Installed in {team}', { team: initial.config.slackTeam })}
            {initial.config.slackChannel ? ` · #${initial.config.slackChannel}` : ''}
          </p>
        )}
        {usesSecret && (
          <Field label={type === 'webhook' ? t('Signing secret') : t('Signing secret (optional)')} htmlFor="cn-secret" hint={initial ? t('Leave empty to keep the current secret.') : type === 'webhook' ? t('Used to sign each request (X-Prototyle-Signature).') : t('Required if the bot has signature verification turned on.')}>
            <input id="cn-secret" className="pw-input" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
          </Field>
        )}
        {type === 'email' && (
          <Field label={t('Recipients')} htmlFor="cn-rcpt" hint={t('Separate multiple addresses with commas or new lines.')}>
            <textarea id="cn-rcpt" className="pw-input" rows={2} value={recipients} onChange={(e) => setRecipients(e.target.value)} />
          </Field>
        )}
        {type === 'webhook' && (
          <Field label={t('Extra headers')}>
            <div className="pw-stack">
              {headers.map(([k, v], i) => (
                <div key={i} className="pw-row">
                  <input className="pw-input" placeholder={t('Header')} aria-label={t('Header')} value={k} onChange={(e) => setHeaders(headers.map((h, j) => (j === i ? [e.target.value, h[1]] : h)))} />
                  <input className="pw-input" placeholder={t('Value')} aria-label={t('Value')} value={v} onChange={(e) => setHeaders(headers.map((h, j) => (j === i ? [h[0], e.target.value] : h)))} />
                  <button type="button" className="pw-icon-btn" aria-label={t('Remove')} onClick={() => setHeaders(headers.filter((_, j) => j !== i))}>
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <div>
                <button type="button" className="pw-btn pw-btn-sm" onClick={() => setHeaders([...headers, ['', '']])}>
                  <Plus size={14} /> {t('Add header')}
                </button>
              </div>
            </div>
          </Field>
        )}
        <Field label={t('Events')}>
          <div className="pw-check-grid">
            {NOTIFICATION_EVENTS.map((ev) => (
              <label key={ev} className="pw-check">
                <input type="checkbox" checked={events.includes(ev)} onChange={(e) => setEvents(e.target.checked ? [...events, ev] : events.filter((x) => x !== ev))} /> {eventLabel(ev)}
              </label>
            ))}
          </div>
        </Field>
        <Field label={t('Projects')}>
          <label className="pw-check">
            <input type="checkbox" checked={allProjects} onChange={(e) => setAllProjects(e.target.checked)} /> {t('All projects in this workspace')}
          </label>
          {!allProjects && (
            <div className="pw-check-grid pw-scroll-box">
              {projects.length === 0 && <span className="pw-muted">{t('No cloud projects yet.')}</span>}
              {projects.map((p) => (
                <label key={p.id} className="pw-check">
                  <input type="checkbox" checked={projectIds.includes(p.id)} onChange={(e) => setProjectIds(e.target.checked ? [...projectIds, p.id] : projectIds.filter((x) => x !== p.id))} /> {p.name}
                </label>
              ))}
            </div>
          )}
        </Field>
        {error && <div className="pw-alert pw-alert-error">{error}</div>}
        <div className="pw-row pw-end">
          <button type="button" className="pw-btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="submit" className="pw-btn pw-btn-primary" disabled={busy}>
            {busy && <Spinner size={15} />} {initial ? t('Save changes') : t('Add connector')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DeliveriesDialog({ connector, onClose }: { connector: Connector; onClose(): void }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const log = useLoad(() => api.connectorDeliveries(connector.id), [api, connector.id]);
  return (
    <Modal title={t('Delivery log — {name}', { name: connector.name })} onClose={onClose} width={680}>
      {log.error && <LoadError error={log.error} onRetry={() => void log.reload()} />}
      {log.loading && !log.data ? (
        <Spinner />
      ) : !log.data?.length ? (
        <p className="pw-muted">{t('No deliveries yet.')}</p>
      ) : (
        <div className="pw-table-scroll">
          <table className="pw-table">
            <thead>
              <tr>
                <th>{t('Time')}</th>
                <th>{t('Event')}</th>
                <th>{t('Result')}</th>
                <th>{t('Attempt')}</th>
              </tr>
            </thead>
            <tbody>
              {log.data.map((d: ConnectorDelivery) => (
                <tr key={d.id}>
                  <td>{formatDate(d.createdAt, true)}</td>
                  <td>{eventLabel(d.event)}</td>
                  <td>
                    {d.status === 'ok' ? <Badge tone="green">{d.statusCode ?? 'OK'}</Badge> : <Badge tone="red">{d.statusCode ?? t('Failed')}</Badge>}
                    {d.error && <div className="pw-small pw-muted pw-break">{d.error}</div>}
                  </td>
                  <td>{d.attempt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

export function ConnectorSettings() {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const ws = useWorkspace()!;
  const canManage = useCanManage('admin');
  const [params] = useSearchParams();
  const list = useLoad(() => api.connectors(ws.id), [api, ws.id]);
  const projects = useLoad(() => api.projects(ws.id).then((p) => p.items), [api, ws.id]);
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<{ type: ConnectorType; initial: Connector | null } | null>(null);
  const [deleting, setDeleting] = useState<Connector | null>(null);
  const [log, setLog] = useState<Connector | null>(null);
  const [testing, setTesting] = useState<string | null>(null);

  // Back from the Slack install: ?connector=<id> or ?error=…
  useEffect(() => {
    const id = readReturnParam('connector', params);
    const err = readReturnParam('error_description', params) ?? readReturnParam('error', params);
    if (!id && !err) return;
    clearReturnParams();
    if (id) {
      toast(t('Slack connected.'), 'success');
      void list.reload();
    } else toast(t('Slack was not connected: {error}', { error: err ?? '' }), 'error');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const upsertLocal = (c: Connector) => list.setData((l) => [...(l ?? []).filter((x) => x.id !== c.id), c]);

  const test = async (c: Connector) => {
    setTesting(c.id);
    try {
      const d = await api.testConnector(c.id);
      if (d.status === 'ok') toast(t('Test message delivered.'), 'success');
      else toast(t('Test failed: {error}', { error: d.error ?? String(d.statusCode ?? '') }), 'error');
      upsertLocal({ ...c, lastDeliveryAt: d.createdAt, lastDeliveryStatus: d.status });
    } catch (e) {
      reportError(e);
    } finally {
      setTesting(null);
    }
  };

  return (
    <SettingsPage
      title={t('Connectors')}
      description={t('Send workspace notifications to chat tools, email and webhooks.')}
      actions={
        canManage && (
          <button type="button" className="pw-btn pw-btn-primary" onClick={() => setPicking(true)}>
            <Plus size={16} /> {t('Add connector')}
          </button>
        )
      }
    >
      <PlanGate feature="connectors" title={t('Connectors')}>
        {list.error && <LoadError error={list.error} onRetry={() => void list.reload()} />}
        {list.loading && !list.data ? (
          <Spinner />
        ) : !list.data?.length ? (
          <Empty
            title={t('No connectors yet')}
            action={
              canManage && (
                <button type="button" className="pw-btn pw-btn-primary" onClick={() => setPicking(true)}>
                  <Plus size={16} /> {t('Add connector')}
                </button>
              )
            }
          >
            {t('Post new comments, mentions and published versions to Feishu, Slack, DingTalk, WeCom, Teams, email or your own endpoint.')}
          </Empty>
        ) : (
          <Section title={t('Active connectors')}>
            <div className="pw-list">
              {list.data.map((c) => (
                <div key={c.id} className={clsx('pw-list-row', !c.enabled && 'pw-dim')}>
                  <ConnectorIcon type={c.type} />
                  <span className="pw-grow">
                    <b>{c.name}</b>
                    <small className="pw-muted">
                      {CONNECTOR_META[c.type].name} · {t('{n} events', { n: c.events.length })} · {c.projectIds.length ? t('{n} projects', { n: c.projectIds.length }) : t('All projects')}
                      {c.lastDeliveryAt && (
                        <>
                          {' · '}
                          {c.lastDeliveryStatus === 'ok' ? <CheckCircle2 size={12} className="pw-yes" /> : <XCircle size={12} className="pw-no-red" />} {relativeTime(c.lastDeliveryAt)}
                        </>
                      )}
                    </small>
                  </span>
                  {canManage && (
                    <div className="pw-row pw-nowrap">
                      <Switch
                        checked={c.enabled}
                        label={t('Enabled')}
                        onChange={async (v) => {
                          try {
                            upsertLocal(await api.updateConnector(c.id, { enabled: v }));
                          } catch (e) {
                            reportError(e);
                          }
                        }}
                      />
                      <button type="button" className="pw-icon-btn" title={t('Send test')} aria-label={t('Send test')} disabled={testing === c.id} onClick={() => void test(c)}>
                        {testing === c.id ? <Spinner size={15} /> : <Send size={16} />}
                      </button>
                      <button type="button" className="pw-icon-btn" title={t('Delivery log')} aria-label={t('Delivery log')} onClick={() => setLog(c)}>
                        <History size={16} />
                      </button>
                      <button type="button" className="pw-icon-btn" title={t('Edit')} aria-label={t('Edit')} onClick={() => setEditing({ type: c.type, initial: c })}>
                        <Pencil size={16} />
                      </button>
                      <button type="button" className="pw-icon-btn" title={t('Delete')} aria-label={t('Delete')} onClick={() => setDeleting(c)}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}
      </PlanGate>

      {picking && (
        <Modal title={t('Add connector')} onClose={() => setPicking(false)} width={620}>
          <div className="pw-connector-types">
            {CONNECTOR_TYPES.map((type) => (
              <div key={type} className="pw-connector-type">
                <ConnectorIcon type={type} size={36} />
                <b>{CONNECTOR_META[type].name}</b>
                <small className="pw-muted">{t(CONNECTOR_META[type].hint)}</small>
                <div className="pw-row">
                  {type === 'slack' && (
                    <button
                      type="button"
                      className="pw-btn pw-btn-sm pw-btn-primary"
                      onClick={() => {
                        window.location.href = api.slackInstallUrl(ws.id, appUrl('/settings/connectors'));
                      }}
                    >
                      {t('Add to Slack')}
                    </button>
                  )}
                  <button
                    type="button"
                    className={clsx('pw-btn pw-btn-sm', type !== 'slack' && 'pw-btn-primary')}
                    onClick={() => {
                      setPicking(false);
                      setEditing({ type, initial: null });
                    }}
                  >
                    {type === 'slack' ? t('Use webhook URL') : t('Set up')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {editing && <ConnectorDialog type={editing.type} initial={editing.initial} projects={projects.data ?? []} onSaved={upsertLocal} onClose={() => setEditing(null)} />}
      {log && <DeliveriesDialog connector={log} onClose={() => setLog(null)} />}
      {deleting && (
        <ConfirmDialog
          title={t('Delete connector?')}
          message={t('“{name}” will stop receiving notifications.', { name: deleting.name })}
          confirmLabel={t('Delete')}
          danger
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            try {
              await api.deleteConnector(deleting.id);
              list.setData((l) => (l ?? []).filter((x) => x.id !== deleting.id));
            } catch (e) {
              reportError(e);
            } finally {
              setDeleting(null);
            }
          }}
        />
      )}
    </SettingsPage>
  );
}
