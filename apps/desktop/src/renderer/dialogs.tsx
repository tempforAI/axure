import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, type ApiClient, type OAuthProvider, type ProvidersResponse, type User } from '@prototyle/api';
import { useT } from '@prototyle/editor';
import type { DesktopSettings, LanguageSetting, ThemeSetting } from '../shared/ipc';
import { AUTH_REDIRECT_URL } from './cloud';
import { AppMark } from './AppMark';

function Modal(props: { title: string; onClose(): void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props]);
  return (
    <div className="pd-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="pd-dialog" role="dialog" aria-modal="true" aria-label={props.title} style={{ width: props.width ?? 460 }}>
        <div className="pd-dialog-head">
          <h3>{props.title}</h3>
          <button className="pd-icon-btn" aria-label="Close" onClick={props.onClose}>
            ×
          </button>
        </div>
        <div className="pd-dialog-body">{props.children}</div>
        {props.footer && <div className="pd-dialog-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

function validHttpUrl(v: string, allowEmpty: boolean): boolean {
  if (!v.trim()) return allowEmpty;
  try {
    const u = new URL(v.trim());
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && !u.search && !u.hash;
  } catch {
    return false;
  }
}

export function SettingsDialog(props: { settings: DesktopSettings; onClose(): void; onSave(patch: Partial<DesktopSettings>): Promise<void> }) {
  const t = useT();
  const [serverUrl, setServerUrl] = useState(props.settings.serverUrl);
  const [webAppUrl, setWebAppUrl] = useState(props.settings.webAppUrl);
  const [language, setLanguage] = useState<LanguageSetting>(props.settings.language);
  const [theme, setTheme] = useState<ThemeSetting>(props.settings.theme);
  const [busy, setBusy] = useState(false);
  const serverOk = validHttpUrl(serverUrl, false);
  const webOk = validHttpUrl(webAppUrl, true);
  const serverChanged = serverUrl.trim().replace(/\/+$/, '') !== props.settings.serverUrl;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!serverOk || !webOk) return;
    setBusy(true);
    try {
      await props.onSave({ serverUrl: serverUrl.trim(), webAppUrl: webAppUrl.trim(), language, theme });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t('Settings')}
      onClose={props.onClose}
      footer={
        <>
          <button className="pd-btn" onClick={props.onClose}>
            {t('Cancel')}
          </button>
          <button className="pd-btn pd-btn-primary" disabled={!serverOk || !webOk || busy} onClick={() => void submit()}>
            {t('Save')}
          </button>
        </>
      }
    >
      <form className="pd-form" onSubmit={(e) => void submit(e)}>
        <label>
          <span>{t('Cloud server URL')}</span>
          <input value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} placeholder="https://api.example.com" spellCheck={false} aria-invalid={!serverOk} />
          {serverChanged && <small className="pd-hint">{t('Changing the server signs you out.')}</small>}
        </label>
        <label>
          <span>{t('Web app URL (for browser sign-in)')}</span>
          <input value={webAppUrl} onChange={(e) => setWebAppUrl(e.target.value)} placeholder="https://app.example.com" spellCheck={false} aria-invalid={!webOk} />
        </label>
        <label>
          <span>{t('Language')}</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value as LanguageSetting)}>
            <option value="auto">{t('System default')}</option>
            <option value="zh-CN">简体中文</option>
            <option value="en">English</option>
          </select>
        </label>
        <label>
          <span>{t('Theme')}</span>
          <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeSetting)}>
            <option value="system">{t('System default')}</option>
            <option value="light">{t('Light')}</option>
            <option value="dark">{t('Dark')}</option>
          </select>
        </label>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

const PROVIDER_NAMES: Record<OAuthProvider, string> = {
  google: 'Google',
  github: 'GitHub',
  microsoft: 'Microsoft',
  apple: 'Apple',
  facebook: 'Facebook',
  wechat: 'WeChat',
  alipay: 'Alipay',
};

export function SignInDialog(props: {
  api: ApiClient;
  webSignInUrl: string | null;
  error: string | null;
  onOpenExternal(url: string): void;
  onSignedIn(user: User): void;
  onClose(): void;
}) {
  const t = useT();
  const [providers, setProviders] = useState<ProvidersResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ssoEmail, setSsoEmail] = useState('');
  const [error, setError] = useState<string | null>(props.error);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => setError(props.error), [props.error]);

  useEffect(() => {
    props.api
      .providers()
      .then(setProviders)
      .catch((e: Error) => setLoadError(e.message));
  }, [props.api]);

  const openInBrowser = (url: string) => {
    setWaiting(true);
    props.onOpenExternal(url);
  };

  const login = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await props.api.login({ email: email.trim(), password });
      props.onSignedIn(r.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Sign-in failed. Try again.'));
    } finally {
      setBusy(false);
      setPassword('');
    }
  };

  return (
    <Modal title={t('Sign in to Prototyle Cloud')} onClose={props.onClose} width={420}>
      <div className="pd-signin">
        {error && <div className="pd-error">{error}</div>}
        {waiting && <div className="pd-info">{t('Finish signing in in your browser. You will be returned to the app automatically.')}</div>}
        {props.webSignInUrl && (
          <button className="pd-btn pd-btn-primary pd-wide" onClick={() => openInBrowser(props.webSignInUrl!)}>
            {t('Sign in with your browser')}
          </button>
        )}
        {loadError ? (
          <p className="pd-empty">
            {t('Could not reach the cloud server.')} {loadError}
          </p>
        ) : !providers ? (
          <p className="pd-empty">{t('Loading…')}</p>
        ) : (
          <>
            {providers.oauth.length > 0 && (
              <div className="pd-providers">
                {providers.oauth.map((p) => (
                  <button key={p} className="pd-btn pd-wide" onClick={() => openInBrowser(props.api.oauthStartUrl(p, AUTH_REDIRECT_URL))}>
                    {t('Continue with {provider}', { provider: t(PROVIDER_NAMES[p] ?? p) })}
                  </button>
                ))}
              </div>
            )}
            {providers.emailPassword && (
              <form className="pd-form" onSubmit={(e) => void login(e)}>
                <label>
                  <span>{t('Email')}</span>
                  <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </label>
                <label>
                  <span>{t('Password')}</span>
                  <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                </label>
                <button className="pd-btn pd-btn-primary pd-wide" type="submit" disabled={busy}>
                  {t('Sign in')}
                </button>
              </form>
            )}
            <form
              className="pd-form pd-sso"
              onSubmit={(e) => {
                e.preventDefault();
                if (ssoEmail.trim()) openInBrowser(props.api.ssoStartUrl(ssoEmail.trim(), AUTH_REDIRECT_URL));
              }}
            >
              <label>
                <span>{t('Single sign-on (work email or workspace)')}</span>
                <input value={ssoEmail} onChange={(e) => setSsoEmail(e.target.value)} placeholder="name@company.com" />
              </label>
              <button className="pd-btn pd-wide" type="submit" disabled={!ssoEmail.trim()}>
                {t('Continue with SSO')}
              </button>
            </form>
          </>
        )}
      </div>
    </Modal>
  );
}

export function AboutDialog(props: { onClose(): void; onOpenExternal(url: string): void }) {
  const t = useT();
  return (
    <Modal title={t('About Prototyle')} onClose={props.onClose} width={380}>
      <div className="pd-about">
        <AppMark size={64} />
        <h2>Prototyle</h2>
        <p>{t('Interactive prototyping for web and apps.')}</p>
        <p className="pd-empty">{t('Version {version}', { version: __APP_VERSION__ })}</p>
        <button className="pd-link" onClick={() => props.onOpenExternal('https://prototyle.com')}>
          prototyle.com
        </button>
      </div>
    </Modal>
  );
}
