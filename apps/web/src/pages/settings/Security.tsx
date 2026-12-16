import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Laptop, LogOut, Trash2 } from 'lucide-react';
import { OAUTH_PROVIDERS, type OAuthProvider } from '@prototyle/api';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { ProviderInitial, providerName } from '../../components/ProviderButton';
import { Badge, Field, Spinner } from '../../components/ui';
import { appUrl } from '../../config';
import { getLocale, useT } from '../../i18n';
import { reportError } from '../../lib/errors';
import { formatDate, relativeTime } from '../../lib/format';
import { rememberRedirect } from '../../lib/redirect';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/ui';
import { LoadError, Section, SettingsPage, useLoad } from './common';

function describeAgent(ua: string): string {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /Electron|Prototyle/.test(ua) ? 'Desktop app' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} · ${os}` : browser;
}

function PasswordSection({ hasPassword }: { hasPassword: boolean }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const reloadUser = useAuth((s) => s.reloadUser);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next.length < 8) return setError(t('Use at least 8 characters for your password.'));
    if (next !== confirm) return setError(t('The passwords do not match.'));
    setBusy(true);
    setError('');
    try {
      await api.changePassword(hasPassword ? current : null, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      await reloadUser();
      toast(hasPassword ? t('Password changed.') : t('Password set. You can now sign in with your email.'), 'success');
    } catch (err) {
      setError((err as { status?: number }).status === 401 || (err as { status?: number }).status === 403 ? t('Your current password is incorrect.') : String((err as Error).message ?? err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title={hasPassword ? t('Change password') : t('Set a password')} description={hasPassword ? undefined : t('Add a password to sign in with your email address as well as your linked accounts.')}>
      <form className="pw-form pw-narrow" onSubmit={submit}>
        {hasPassword && (
          <Field label={t('Current password')} htmlFor="sec-cur">
            <input id="sec-cur" className="pw-input" type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
        )}
        <Field label={t('New password')} htmlFor="sec-new" hint={t('At least 8 characters')}>
          <input id="sec-new" className="pw-input" type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <Field label={t('Confirm password')} htmlFor="sec-confirm">
          <input id="sec-confirm" className="pw-input" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {error && <div className="pw-alert pw-alert-error">{error}</div>}
        <div>
          <button type="submit" className="pw-btn pw-btn-primary" disabled={busy}>
            {busy && <Spinner size={15} />} {hasPassword ? t('Change password') : t('Set password')}
          </button>
        </div>
      </form>
    </Section>
  );
}

function DeleteAccountDialog({ hasPassword, onClose }: { hasPassword: boolean; onClose(): void }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const clear = useAuth((s) => s.clear);
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const word = 'DELETE';
  return (
    <Modal
      title={t('Delete your account?')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pw-btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            className="pw-btn pw-btn-danger"
            disabled={busy || confirmText !== word || (hasPassword && !password)}
            onClick={async () => {
              setBusy(true);
              try {
                await api.deleteAccount(hasPassword ? password : undefined);
                clear();
                toast(t('Your account was deleted.'), 'success');
                navigate('/', { replace: true });
              } catch (e) {
                reportError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('Delete account')}
          </button>
        </>
      }
    >
      <p>{t('Your personal workspace, its projects, shares and comments will be permanently deleted. Teams you own must be transferred or deleted first. Projects on this device are not affected.')}</p>
      {hasPassword && (
        <Field label={t('Password')} htmlFor="del-pw">
          <input id="del-pw" className="pw-input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      )}
      <Field label={t('Type {word} to confirm', { word })} htmlFor="del-confirm">
        <input id="del-confirm" className="pw-input" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
      </Field>
    </Modal>
  );
}

export function SecuritySettings() {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const user = useAuth((s) => s.user)!;
  const reloadUser = useAuth((s) => s.reloadUser);
  const logout = useAuth((s) => s.logout);
  const navigate = useNavigate();
  const zh = getLocale() === 'zh-CN';
  const providers = useLoad(() => api.providers(), [api]);
  const sessions = useLoad(() => api.sessions(), [api]);
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const hasPassword = user.providers.includes('password');
  const configured: OAuthProvider[] = providers.data?.oauth ?? [];
  const shown = OAUTH_PROVIDERS.filter((p) => configured.includes(p) || user.providers.includes(p));
  const methodCount = user.providers.length;

  return (
    <SettingsPage title={t('Security')} description={t('Password, sign-in methods and active sessions.')}>
      <PasswordSection hasPassword={hasPassword} />
      <Section title={t('Sign-in methods')} description={t('Link accounts to sign in with them. Keep at least one method.')}>
        {providers.error && <LoadError error={providers.error} onRetry={() => void providers.reload()} />}
        <div className="pw-list">
          <div className="pw-list-row">
            <ProviderInitial provider="password" />
            <span className="pw-grow">
              <b>{t('Email and password')}</b>
              <small className="pw-muted">{user.email}</small>
            </span>
            {hasPassword ? <Badge tone="green">{t('Enabled')}</Badge> : <Badge>{t('Not set')}</Badge>}
          </div>
          {user.providers.includes('sso') && (
            <div className="pw-list-row">
              <ProviderInitial provider="sso" />
              <span className="pw-grow">
                <b>{t('Single sign-on')}</b>
              </span>
              <Badge tone="green">{t('Linked')}</Badge>
            </div>
          )}
          {shown.map((p) => {
            const linked = user.providers.includes(p);
            return (
              <div key={p} className="pw-list-row">
                <ProviderInitial provider={p} />
                <span className="pw-grow">
                  <b>{providerName(p, zh)}</b>
                </span>
                {linked ? (
                  <button type="button" className="pw-btn pw-btn-sm" disabled={methodCount <= 1} title={methodCount <= 1 ? t('You cannot remove your only sign-in method.') : undefined} onClick={() => setUnlinking(p)}>
                    {t('Unlink')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="pw-btn pw-btn-sm pw-btn-primary"
                    onClick={() => {
                      rememberRedirect('/settings/security');
                      window.location.href = api.oauthStartUrl(p, appUrl('/auth/callback'), true);
                    }}
                  >
                    {t('Link')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Section>
      <Section title={t('Active sessions')} description={t('Devices currently signed in to your account.')}>
        {sessions.error && <LoadError error={sessions.error} onRetry={() => void sessions.reload()} />}
        {sessions.loading && !sessions.data ? (
          <Spinner />
        ) : (
          <div className="pw-list">
            {(sessions.data ?? []).map((s) => (
              <div key={s.id} className="pw-list-row">
                <Laptop size={20} className="pw-muted" />
                <span className="pw-grow">
                  <b>
                    {describeAgent(s.userAgent)} {s.current && <Badge tone="blue">{t('This device')}</Badge>}
                  </b>
                  <small className="pw-muted">
                    {s.ip} · {t('Last active {time}', { time: relativeTime(s.lastUsedAt) })} · {t('Signed in {date}', { date: formatDate(s.createdAt) })}
                  </small>
                </span>
                <button
                  type="button"
                  className="pw-btn pw-btn-sm"
                  onClick={async () => {
                    if (s.current) {
                      await logout();
                      navigate('/login');
                      return;
                    }
                    try {
                      await api.revokeSession(s.id);
                      sessions.setData((list) => (list ?? []).filter((x) => x.id !== s.id));
                      toast(t('Session signed out.'), 'success');
                    } catch (e) {
                      reportError(e);
                    }
                  }}
                >
                  <LogOut size={14} /> {s.current ? t('Sign out') : t('Revoke')}
                </button>
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section title={t('Delete account')} description={t('Permanently delete your account and personal data.')} danger>
        <button type="button" className="pw-btn pw-btn-danger" onClick={() => setDeleting(true)}>
          <Trash2 size={15} /> {t('Delete account')}
        </button>
      </Section>
      {unlinking && (
        <ConfirmDialog
          title={t('Unlink {provider}?', { provider: providerName(unlinking, zh) })}
          message={t('You will no longer be able to sign in with {provider}.', { provider: providerName(unlinking, zh) })}
          confirmLabel={t('Unlink')}
          danger
          onClose={() => setUnlinking(null)}
          onConfirm={async () => {
            try {
              await api.unlinkProvider(unlinking);
              await reloadUser();
              toast(t('{provider} unlinked.', { provider: providerName(unlinking, zh) }), 'success');
            } catch (e) {
              reportError(e);
            } finally {
              setUnlinking(null);
            }
          }}
        />
      )}
      {deleting && <DeleteAccountDialog hasPassword={hasPassword} onClose={() => setDeleting(false)} />}
    </SettingsPage>
  );
}
