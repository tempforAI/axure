/** Share / Publish (cloud): manage share links, access, password, expiry and options; republish. */
import { Copy, ExternalLink, Link2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { planHas, type ApiError, type Share, type ShareAccess, type UpdateShareRequest } from '@prototyle/api';
import { pageTree } from '@prototyle/core';
import { Button, Checkbox, Dialog, Field, IconButton, Input, Select, TextArea } from '../components';
import { getEnv } from '../context';
import { getLocale, t, useT } from '../i18n';
import { confirmDialog, openDialog, toast, useDocStore } from '../store';
import { flushSave, saveNow } from '../persistence';
import type { Closeable } from './Simple';

interface PlanBlock {
  message: string;
}

function planError(err: unknown): PlanBlock | null {
  const e = err as ApiError;
  if (e && (e.code === 'plan_feature' || e.code === 'plan_limit')) return { message: e.message || t('This feature is not included in your plan.') };
  return null;
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('Link copied'), 'success');
  } catch {
    toast(text, 'info', 8000);
  }
}

function ShareEditor({ share, onChange, onDelete, onPlan }: { share: Share; onChange(s: Share): void; onDelete(): void; onPlan(b: PlanBlock): void }) {
  useT();
  const env = getEnv();
  const project = useDocStore((s) => s.project)!;
  const revision = useDocStore((s) => s.revision);
  const [password, setPassword] = useState('');
  const [emails, setEmails] = useState(share.invitedEmails.join('\n'));
  const [busy, setBusy] = useState(false);
  const plan = env.cloud!.workspace.plan;
  const update = async (req: UpdateShareRequest) => {
    setBusy(true);
    try {
      if (req.republish) {
        await flushSave();
        if (useDocStore.getState().dirty) await saveNow({});
      }
      onChange(await env.cloud!.api.updateShare(share.id, req));
      if (req.republish) toast(t('Published the latest version'), 'success');
    } catch (err) {
      const p = planError(err);
      if (p) onPlan(p);
      else toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const pages = pageTree(project.pages).filter((e) => e.item.kind === 'page');
  const outdated = revision !== undefined && share.publishedRevision < revision;
  return (
    <div className="pe-share-editor">
      <div className="pe-share-link">
        <Link2 size={14} />
        <input className="pe-input" readOnly value={share.url} aria-label={t('Share link')} onFocus={(e) => e.target.select()} />
        <IconButton icon={Copy} size={14} title={t('Copy link')} onClick={() => void copyText(share.url)} />
        <IconButton icon={ExternalLink} size={14} title={t('Open')} onClick={() => env.platform.openExternal(share.url)} />
      </div>
      <div className="pe-row pe-gap">
        <span className="pe-muted">
          {t('Published {date}', { date: new Date(share.publishedAt).toLocaleString(getLocale()) })} · {t('{n} views', { n: share.views })}
        </span>
        <span className="pe-spacer" />
        <Button size="sm" icon={RefreshCw} variant={outdated ? 'primary' : 'default'} disabled={busy} onClick={() => void update({ republish: true })}>
          {outdated ? t('Publish changes') : t('Republish')}
        </Button>
      </div>
      <Field label={t('Name')}>
        <Input defaultValue={share.name} onBlur={(e) => e.target.value !== share.name && void update({ name: e.target.value })} aria-label={t('Share name')} />
      </Field>
      <Field label={t('Who can view')}>
        <Select
          value={share.access}
          options={[
            { value: 'public', label: t('Anyone with the link') },
            { value: 'workspace', label: t('Workspace members') },
            { value: 'invited', label: t('Only invited people') },
          ]}
          onChange={(access) => void update({ access: access as ShareAccess })}
          aria-label={t('Access')}
        />
      </Field>
      {share.access === 'invited' && (
        <Field label={t('Invited emails')}>
          <TextArea rows={3} value={emails} onChange={(e) => setEmails(e.target.value)} onBlur={() => void update({ invitedEmails: emails.split(/[\s,;]+/).filter((x) => x.includes('@')) })} placeholder="name@example.com" aria-label={t('Invited emails')} />
        </Field>
      )}
      <Field label={t('Password')}>
        <div className="pe-row pe-gap">
          {share.hasPassword && <span className="pe-badge">{t('Protected')}</span>}
          <Input type="password" value={password} placeholder={share.hasPassword ? t('New password') : t('No password')} onChange={(e) => setPassword(e.target.value)} disabled={!planHas(plan, 'passwordShare')} aria-label={t('Password')} />
          <Button size="sm" disabled={!password || busy} onClick={() => void update({ password }).then(() => setPassword(''))}>
            {t('Set')}
          </Button>
          {share.hasPassword && (
            <Button size="sm" disabled={busy} onClick={() => void update({ password: null })}>
              {t('Remove')}
            </Button>
          )}
        </div>
        {!planHas(plan, 'passwordShare') && <UpgradeHint />}
      </Field>
      <Field label={t('Expires')}>
        <div className="pe-row pe-gap">
          <input
            type="date"
            className="pe-input"
            disabled={!planHas(plan, 'shareExpiry')}
            value={share.expiresAt ? share.expiresAt.slice(0, 10) : ''}
            onChange={(e) => void update({ expiresAt: e.target.value ? new Date(`${e.target.value}T23:59:59`).toISOString() : null })}
            aria-label={t('Expiry date')}
          />
          {share.expiresAt && (
            <Button size="sm" onClick={() => void update({ expiresAt: null })}>
              {t('Never')}
            </Button>
          )}
        </div>
        {!planHas(plan, 'shareExpiry') && <UpgradeHint />}
      </Field>
      <Field label={t('Start page')}>
        <Select value={share.startPageId ?? ''} options={[{ value: '', label: t('First page') }, ...pages.map((p) => ({ value: p.item.id, label: `${'  '.repeat(p.depth)}${p.item.name}` }))]} onChange={(v) => void update({ startPageId: v || null })} aria-label={t('Start page')} />
      </Field>
      <Field label={t('Options')}>
        <div className="pe-col">
          <Checkbox checked={share.allowComments} label={t('Allow comments')} onChange={(v) => void update({ allowComments: v })} />
          <Checkbox checked={share.showNotes} label={t('Show notes')} onChange={(v) => void update({ showNotes: v })} />
          <Checkbox checked={share.showSitemap} label={t('Show page list')} onChange={(v) => void update({ showSitemap: v })} />
          <Checkbox checked={share.allowDownload} label={t('Allow HTML download')} onChange={(v) => void update({ allowDownload: v })} />
        </div>
      </Field>
      <Button variant="danger" icon={Trash2} onClick={onDelete}>
        {t('Delete link')}
      </Button>
    </div>
  );
}

function UpgradeHint() {
  const env = getEnv();
  return (
    <p className="pe-hint">
      {t('Available on paid plans.')}{' '}
      <button type="button" className="pe-link" onClick={() => env.cloud?.navigate('billing')}>
        {t('Upgrade')}
      </button>
    </p>
  );
}

export function ShareDialog({ onClose }: Closeable) {
  useT();
  const env = getEnv();
  const project = useDocStore((s) => s.project);
  const role = useDocStore((s) => s.role);
  const [shares, setShares] = useState<Share[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanBlock | null>(null);
  const [busy, setBusy] = useState(false);
  const cloud = env.cloud;
  const isCloud = !!cloud && env.storage.kind === 'cloud';
  useEffect(() => {
    if (!isCloud || !project) return;
    cloud!.api
      .shares(project.id)
      .then((l) => {
        setShares(l);
        setSel(l[0]?.id ?? null);
      })
      .catch((err) => {
        const p = planError(err);
        if (p) setPlan(p);
        else setError((err as Error).message);
      });
  }, [isCloud, project?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!project) return null;
  const offline = (
    <div className="pe-share-offline">
      <h4>{t('Export instead')}</h4>
      <p className="pe-muted">{t('Export an HTML prototype that opens in any browser, then send the file or host it yourself.')}</p>
      <Button
        onClick={() => {
          onClose();
          openDialog('export', { format: 'html' });
        }}
      >
        {t('Export HTML…')}
      </Button>
    </div>
  );
  if (!cloud)
    return (
      <Dialog title={t('Share')} onClose={onClose} width={480}>
        <div className="pe-panel-empty">
          <p>{t('Sign in to Prototyle Cloud to publish this prototype with a link, collect comments and edit together in real time.')}</p>
        </div>
        {offline}
      </Dialog>
    );
  if (!isCloud)
    return (
      <Dialog title={t('Share')} onClose={onClose} width={480}>
        <p>{t('This project is stored on this device. Upload it to the cloud from the dashboard to publish a share link.')}</p>
        <Button variant="primary" onClick={() => cloud.navigate('dashboard')}>
          {t('Open dashboard')}
        </Button>
        {offline}
      </Dialog>
    );
  const canManage = role === 'owner' || role === 'admin' || role === 'editor' || role === undefined;
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await flushSave();
      const s = await cloud.api.createShare(project.id, { name: t('Link {n}', { n: (shares?.length ?? 0) + 1 }), access: 'public', allowComments: true, showSitemap: true, showNotes: false, allowDownload: false });
      setShares([...(shares ?? []), s]);
      setSel(s.id);
      void copyText(s.url);
    } catch (err) {
      const p = planError(err);
      if (p) setPlan(p);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const current = shares?.find((s) => s.id === sel);
  return (
    <Dialog title={t('Share / Publish')} onClose={onClose} width={720} tall>
      {plan && (
        <div className="pe-plan-block">
          <p>{plan.message}</p>
          <Button variant="primary" onClick={() => cloud.navigate('billing')}>
            {t('Upgrade')}
          </Button>
        </div>
      )}
      {error && <p className="pe-hint pe-error">{error}</p>}
      <div className="pe-manager">
        <div className="pe-manager-list">
          {canManage && (
            <Button variant="primary" icon={Plus} disabled={busy} onClick={() => void create()}>
              {t('New share link')}
            </Button>
          )}
          {shares === null && !error && !plan && <p className="pe-muted">{t('Loading…')}</p>}
          {shares?.length === 0 && <p className="pe-muted">{t('No share links yet.')}</p>}
          <ul className="pe-list pe-selectable">
            {shares?.map((s) => (
              <li key={s.id} className={s.id === sel ? 'pe-active' : undefined} onClick={() => setSel(s.id)}>
                <strong>{s.name || s.slug}</strong>
                <div className="pe-muted">
                  {s.access === 'public' ? t('Anyone with the link') : s.access === 'workspace' ? t('Workspace members') : t('Only invited people')}
                  {s.hasPassword ? ` · ${t('Password')}` : ''}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="pe-manager-detail">
          {current ? (
            <ShareEditor
              key={current.id}
              share={current}
              onPlan={setPlan}
              onChange={(s) => setShares((l) => (l ?? []).map((x) => (x.id === s.id ? s : x)))}
              onDelete={async () => {
                if (!(await confirmDialog(t('Delete this link? People using it will lose access.'), { danger: true, ok: t('Delete') }))) return;
                try {
                  await cloud.api.deleteShare(current.id);
                  const rest = (shares ?? []).filter((x) => x.id !== current.id);
                  setShares(rest);
                  setSel(rest[0]?.id ?? null);
                } catch (err) {
                  toast((err as Error).message, 'error');
                }
              }}
            />
          ) : (
            <div className="pe-panel-empty">
              <p>{t('Publish the prototype to a link that works in any browser. Viewers always see the version you last published.')}</p>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
