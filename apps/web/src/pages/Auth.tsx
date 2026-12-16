import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, type OAuthProvider, type ProvidersResponse } from '@prototyle/api';
import { Building2, CheckCircle2, Mail, XCircle } from 'lucide-react';
import { AuthLayout } from '../components/AuthLayout';
import { CloudNotConfigured } from '../components/Guards';
import { ProviderButton, providerName } from '../components/ProviderButton';
import { Field, PageLoading, Spinner } from '../components/ui';
import { appUrl } from '../config';
import { getLocale, useT } from '../i18n';
import { errorMessage } from '../lib/format';
import { clearReturnParams, readReturnParam } from '../lib/params';
import { loginPath, rememberRedirect, safeRedirect, takeRememberedRedirect } from '../lib/redirect';
import { useAuth } from '../store/auth';
import { toast } from '../store/ui';

function authErrorText(e: unknown, t: (k: string) => string): string {
  if (e instanceof ApiError) {
    if (e.code === 'invalid_credentials' || e.status === 401) return t('Incorrect email or password.');
    if (e.code === 'email_taken' || e.status === 409) return t('An account with this email already exists.');
    if (e.code === 'sso_required') return t('Your organization requires single sign-on. Use “Sign in with SSO”.');
    if (e.status === 429) return t('Too many attempts. Please wait a moment and try again.');
    return e.message;
  }
  if (e instanceof TypeError) return t('Cannot reach the server. Check your connection.');
  return errorMessage(e);
}

/** Pulls an invitation token out of a redirect like /invite/abc. */
function inviteTokenFrom(redirect: string): string | undefined {
  const m = /^\/invite\/([^/?#]+)/.exec(redirect);
  return m ? decodeURIComponent(m[1]!) : undefined;
}

function useProviders(): ProvidersResponse | null {
  const api = useAuth((s) => s.api);
  const [providers, setProviders] = useState<ProvidersResponse | null>(null);
  useEffect(() => {
    if (!api) return;
    let alive = true;
    api
      .providers()
      .then((p) => alive && setProviders(p))
      .catch(() => alive && setProviders({ oauth: [], emailPassword: true }));
    return () => {
      alive = false;
    };
  }, [api]);
  return providers;
}

function SocialButtons({ providers, redirect }: { providers: OAuthProvider[]; redirect: string }) {
  const api = useAuth((s) => s.api)!;
  const zh = getLocale() === 'zh-CN';
  if (!providers.length) return null;
  return (
    <div className="pw-providers">
      {providers.map((p) => (
        <ProviderButton
          key={p}
          provider={p}
          zh={zh}
          onClick={() => {
            rememberRedirect(redirect);
            window.location.href = api.oauthStartUrl(p, appUrl('/auth/callback'));
          }}
        />
      ))}
    </div>
  );
}

function SsoForm({ redirect, onCancel }: { redirect: string; onCancel(): void }) {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.ssoLookup(email.trim());
      if (!r.sso) {
        setError(t('Single sign-on is not set up for this email domain.'));
        return;
      }
      rememberRedirect(redirect);
      window.location.href = api.ssoStartUrl(email.trim(), appUrl('/auth/callback'));
    } catch (err) {
      setError(authErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="pw-form">
      <Field label={t('Work email')} htmlFor="sso-email" error={error}>
        <input id="sso-email" className="pw-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <button type="submit" className="pw-btn pw-btn-primary pw-btn-block" disabled={busy}>
        {busy ? <Spinner size={16} /> : <Building2 size={16} />} {t('Continue with SSO')}
      </button>
      <button type="button" className="pw-btn pw-btn-ghost pw-btn-block" onClick={onCancel}>
        {t('Back')}
      </button>
    </form>
  );
}

export function Login() {
  const t = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const api = useAuth((s) => s.api);
  const status = useAuth((s) => s.status);
  const signedIn = useAuth((s) => s.signedIn);
  const providers = useProviders();
  const redirect = safeRedirect(params.get('redirect'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(params.get('error_description') ?? '');
  const [busy, setBusy] = useState(false);
  const [sso, setSso] = useState(false);

  useEffect(() => {
    if (status === 'signedIn') navigate(redirect, { replace: true });
  }, [status, redirect, navigate]);

  if (status === 'offline' || !api) return <AuthLayout title={t('Sign in')}><CloudNotConfigured compact /></AuthLayout>;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.login({ email: email.trim(), password });
      setPassword('');
      await signedIn(r);
      navigate(redirect, { replace: true });
    } catch (err) {
      setError(authErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title={t('Welcome back')}
      subtitle={t('Sign in to your Prototyle account')}
      footer={
        <>
          {t('New to Prototyle?')} <Link to={`/register${redirect !== '/app' ? `?redirect=${encodeURIComponent(redirect)}` : ''}`}>{t('Create an account')}</Link>
        </>
      }
    >
      {sso ? (
        <SsoForm redirect={redirect} onCancel={() => setSso(false)} />
      ) : (
        <>
          {providers === null ? <Spinner /> : <SocialButtons providers={providers.oauth} redirect={redirect} />}
          <button type="button" className="pw-btn pw-btn-block pw-provider" onClick={() => setSso(true)}>
            <Building2 size={18} /> <span>{t('Sign in with SSO')}</span>
          </button>
          {providers?.emailPassword !== false && (
            <>
              <div className="pw-divider">
                <span>{t('or')}</span>
              </div>
              <form onSubmit={submit} className="pw-form" aria-label={t('Sign in')}>
                <Field label={t('Email')} htmlFor="login-email">
                  <input id="login-email" name="email" className="pw-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
                <Field
                  label={
                    <span className="pw-label-row">
                      {t('Password')}
                      <Link to="/forgot" className="pw-small-link">
                        {t('Forgot password?')}
                      </Link>
                    </span>
                  }
                  htmlFor="login-password"
                >
                  <input id="login-password" name="password" className="pw-input" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
                {error && (
                  <div className="pw-alert pw-alert-error" role="alert">
                    {error}
                  </div>
                )}
                <button type="submit" className="pw-btn pw-btn-primary pw-btn-block" disabled={busy}>
                  {busy && <Spinner size={16} />} {t('Sign in')}
                </button>
              </form>
            </>
          )}
        </>
      )}
    </AuthLayout>
  );
}

export function Register() {
  const t = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const api = useAuth((s) => s.api);
  const status = useAuth((s) => s.status);
  const signedIn = useAuth((s) => s.signedIn);
  const providers = useProviders();
  const redirect = safeRedirect(params.get('redirect'));
  const [name, setName] = useState('');
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === 'signedIn') navigate(redirect, { replace: true });
  }, [status, redirect, navigate]);

  if (status === 'offline' || !api) return <AuthLayout title={t('Create your account')}><CloudNotConfigured compact /></AuthLayout>;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError(t('Use at least 8 characters for your password.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await api.register({ name: name.trim(), email: email.trim(), password, locale: getLocale(), inviteToken: inviteTokenFrom(redirect) });
      setPassword('');
      await signedIn(r);
      toast(t('Welcome to Prototyle! Check your inbox to verify your email.'), 'success');
      navigate(inviteTokenFrom(redirect) ? '/app' : redirect, { replace: true });
    } catch (err) {
      setError(authErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title={t('Create your account')}
      subtitle={t('Free forever for personal projects')}
      footer={
        <>
          {t('Already have an account?')} <Link to={loginPath(redirect !== '/app' ? redirect : undefined)}>{t('Sign in')}</Link>
        </>
      }
    >
      {providers && <SocialButtons providers={providers.oauth} redirect={redirect} />}
      {providers?.emailPassword !== false && (
        <>
          {!!providers?.oauth.length && (
            <div className="pw-divider">
              <span>{t('or')}</span>
            </div>
          )}
          <form onSubmit={submit} className="pw-form" aria-label={t('Create your account')}>
            <Field label={t('Name')} htmlFor="reg-name">
              <input id="reg-name" className="pw-input" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label={t('Email')} htmlFor="reg-email">
              <input id="reg-email" className="pw-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label={t('Password')} htmlFor="reg-password" hint={t('At least 8 characters')}>
              <input id="reg-password" className="pw-input" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {error && (
              <div className="pw-alert pw-alert-error" role="alert">
                {error}
              </div>
            )}
            <button type="submit" className="pw-btn pw-btn-primary pw-btn-block" disabled={busy}>
              {busy && <Spinner size={16} />} {t('Create account')}
            </button>
            <p className="pw-fineprint">{t('By creating an account you agree to the Terms of Service and Privacy Policy.')}</p>
          </form>
        </>
      )}
    </AuthLayout>
  );
}

export function Forgot() {
  const t = useT();
  const api = useAuth((s) => s.api);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!api) return <AuthLayout title={t('Reset your password')}><CloudNotConfigured compact /></AuthLayout>;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.forgotPassword(email.trim());
      setSent(true);
    } catch (err) {
      setError(authErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthLayout title={t('Reset your password')} footer={<Link to="/login">{t('Back to sign in')}</Link>}>
      {sent ? (
        <div className="pw-result">
          <Mail size={32} />
          <p>{t('If an account exists for {email}, we sent a link to reset the password.', { email })}</p>
        </div>
      ) : (
        <form onSubmit={submit} className="pw-form">
          <p className="pw-muted">{t('Enter the email you signed up with and we will send you a reset link.')}</p>
          <Field label={t('Email')} htmlFor="forgot-email" error={error}>
            <input id="forgot-email" className="pw-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <button type="submit" className="pw-btn pw-btn-primary pw-btn-block" disabled={busy}>
            {t('Send reset link')}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPassword() {
  const t = useT();
  const api = useAuth((s) => s.api);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { token: pathToken } = useParams();
  const token = pathToken ?? params.get('token') ?? readReturnParam('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!api) return <AuthLayout title={t('Choose a new password')}><CloudNotConfigured compact /></AuthLayout>;
  if (!token) {
    return (
      <AuthLayout title={t('Choose a new password')} footer={<Link to="/forgot">{t('Request a new link')}</Link>}>
        <div className="pw-alert pw-alert-error">{t('This reset link is invalid or incomplete.')}</div>
      </AuthLayout>
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError(t('Use at least 8 characters for your password.'));
    if (password !== confirm) return setError(t('The passwords do not match.'));
    setBusy(true);
    setError('');
    try {
      await api.resetPassword(token, password);
      toast(t('Password updated. Sign in with your new password.'), 'success');
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError && (err.status === 400 || err.status === 404 || err.status === 410) ? t('This reset link has expired. Request a new one.') : authErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthLayout title={t('Choose a new password')} footer={<Link to="/login">{t('Back to sign in')}</Link>}>
      <form onSubmit={submit} className="pw-form">
        <Field label={t('New password')} htmlFor="reset-pw" hint={t('At least 8 characters')}>
          <input id="reset-pw" className="pw-input" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label={t('Confirm password')} htmlFor="reset-pw2">
          <input id="reset-pw2" className="pw-input" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {error && <div className="pw-alert pw-alert-error">{error}</div>}
        <button type="submit" className="pw-btn pw-btn-primary pw-btn-block" disabled={busy}>
          {t('Update password')}
        </button>
      </form>
    </AuthLayout>
  );
}

export function VerifyEmail() {
  const t = useT();
  const api = useAuth((s) => s.api);
  const status = useAuth((s) => s.status);
  const reloadUser = useAuth((s) => s.reloadUser);
  const [params] = useSearchParams();
  const { token: pathToken } = useParams();
  const token = pathToken ?? params.get('token') ?? readReturnParam('token') ?? '';
  const [state, setState] = useState<'working' | 'ok' | 'failed'>('working');
  const started = useRef(false);
  useEffect(() => {
    if (!api || started.current) return;
    started.current = true;
    if (!token) {
      setState('failed');
      return;
    }
    api
      .verifyEmail(token)
      .then(() => {
        setState('ok');
        if (useAuth.getState().status === 'signedIn') void reloadUser().catch(() => undefined);
      })
      .catch(() => setState('failed'));
  }, [api, token, reloadUser]);
  if (!api) return <AuthLayout title={t('Verify email')}><CloudNotConfigured compact /></AuthLayout>;
  return (
    <AuthLayout title={t('Verify email')}>
      {state === 'working' && <Spinner label={t('Verifying…')} />}
      {state === 'ok' && (
        <div className="pw-result">
          <CheckCircle2 size={34} className="pw-yes" />
          <p>{t('Your email address is verified.')}</p>
          <Link to={status === 'signedIn' ? '/app' : '/login'} className="pw-btn pw-btn-primary">
            {status === 'signedIn' ? t('Go to dashboard') : t('Sign in')}
          </Link>
        </div>
      )}
      {state === 'failed' && (
        <div className="pw-result">
          <XCircle size={34} className="pw-no-red" />
          <p>{t('This verification link is invalid or has expired.')}</p>
          {status === 'signedIn' && (
            <button
              type="button"
              className="pw-btn"
              onClick={() =>
                api
                  .resendVerification()
                  .then(() => toast(t('Verification email sent.'), 'success'))
                  .catch((e) => toast(errorMessage(e), 'error'))
              }
            >
              {t('Send a new link')}
            </button>
          )}
        </div>
      )}
    </AuthLayout>
  );
}

const exchangedCodes = new Set<string>();

export function AuthCallback() {
  const t = useT();
  const api = useAuth((s) => s.api);
  const signedIn = useAuth((s) => s.signedIn);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState('');
  // Read once: the pre-hash query string is cleared right after so the code does not linger in history.
  const [ret] = useState(() => ({
    code: readReturnParam('code', params),
    err: readReturnParam('error_description', params) ?? readReturnParam('error', params),
    linked: readReturnParam('linked', params),
  }));

  useEffect(() => {
    if (!api) return;
    const { code, err, linked } = ret;
    clearReturnParams();
    if (err) {
      setError(err);
      return;
    }
    if (!code) {
      setError(t('The sign-in response is missing its code. Please try again.'));
      return;
    }
    if (exchangedCodes.has(code)) return;
    exchangedCodes.add(code);
    api
      .exchangeCode(code)
      .then(async (r) => {
        await signedIn(r);
        if (linked) {
          toast(t('{provider} is now linked to your account.', { provider: providerName(linked, getLocale() === 'zh-CN') }), 'success');
          takeRememberedRedirect();
          navigate('/settings/security', { replace: true });
        } else navigate(takeRememberedRedirect() ?? '/app', { replace: true });
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : errorMessage(e)));
  }, [api, ret, signedIn, navigate, t]);

  if (!api) return <AuthLayout title={t('Signing in')}><CloudNotConfigured compact /></AuthLayout>;
  if (!error) return <PageLoading label={t('Signing you in…')} />;
  return (
    <AuthLayout title={t('Sign-in failed')} footer={<Link to="/login">{t('Back to sign in')}</Link>}>
      <div className="pw-alert pw-alert-error" role="alert">
        {error}
      </div>
    </AuthLayout>
  );
}

export function Invite() {
  const t = useT();
  const { token = '' } = useParams();
  const api = useAuth((s) => s.api);
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const reloadWorkspaces = useAuth((s) => s.reloadWorkspaces);
  const setWorkspace = useAuth((s) => s.setWorkspace);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!api) return <AuthLayout title={t('Join workspace')}><CloudNotConfigured compact /></AuthLayout>;
  if (status === 'loading') return <PageLoading />;
  const here = `/invite/${encodeURIComponent(token)}`;
  if (status !== 'signedIn') {
    return (
      <AuthLayout title={t('You have been invited')} subtitle={t('Sign in or create an account to join the workspace.')}>
        <div className="pw-stack">
          <Link to={loginPath(here)} className="pw-btn pw-btn-primary pw-btn-block">
            {t('Sign in to accept')}
          </Link>
          <Link to={`/register?redirect=${encodeURIComponent(here)}`} className="pw-btn pw-btn-block">
            {t('Create an account')}
          </Link>
        </div>
      </AuthLayout>
    );
  }
  const accept = async () => {
    setBusy(true);
    setError('');
    try {
      const ws = await api.acceptInvitation(token);
      await reloadWorkspaces();
      setWorkspace(ws.id);
      toast(t('You joined {name}.', { name: ws.name }), 'success');
      navigate('/app', { replace: true });
    } catch (e) {
      setError(e instanceof ApiError && (e.status === 404 || e.status === 410) ? t('This invitation is invalid, expired or was already used.') : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthLayout title={t('Join workspace')} subtitle={t('Signed in as {email}', { email: user?.email ?? user?.name ?? '' })}>
      {error && <div className="pw-alert pw-alert-error">{error}</div>}
      <button type="button" className="pw-btn pw-btn-primary pw-btn-block" onClick={accept} disabled={busy}>
        {busy && <Spinner size={16} />} {t('Accept invitation')}
      </button>
      <Link to="/app" className="pw-btn pw-btn-ghost pw-btn-block">
        {t('Not now')}
      </Link>
    </AuthLayout>
  );
}

/**
 * Opened by the desktop app ("Sign in with your browser"). Once the person is signed in here and
 * confirms, a one-time code is created and handed to the desktop app through prototyle://.
 * The hand-off always waits for a click, so a link alone can never push a session to the app.
 */
export function DesktopSignIn() {
  const t = useT();
  const api = useAuth((s) => s.api);
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (status === 'signedOut') navigate(loginPath('/desktop-signin'), { replace: true });
  }, [status, navigate]);

  if (status === 'offline' || !api) return <AuthLayout title={t('Sign in to the desktop app')}><CloudNotConfigured compact /></AuthLayout>;
  if (status !== 'signedIn') return <PageLoading />;

  const open = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.createDesktopHandoff();
      window.location.href = r.redirect;
      setDone(true);
    } catch (err) {
      setError(authErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title={t('Sign in to the desktop app')} subtitle={user ? t('Signed in as {email}', { email: user.email ?? user.name }) : undefined}>
      {done ? (
        <div className="pw-alert pw-alert-success" role="status">
          {t('Prototyle desktop should open now. You can close this tab.')}
        </div>
      ) : (
        <p className="pw-muted">{t('Continue to sign the Prototyle desktop app in to this account.')}</p>
      )}
      {error && (
        <div className="pw-alert pw-alert-error" role="alert">
          {error}
        </div>
      )}
      <button type="button" className="pw-btn pw-btn-primary pw-btn-block" disabled={busy} onClick={open}>
        {busy && <Spinner size={16} />} {done ? t('Open the desktop app again') : t('Open Prototyle desktop')}
      </button>
      <Link to="/app" className="pw-btn pw-btn-ghost pw-btn-block">
        {t('Cancel')}
      </Link>
    </AuthLayout>
  );
}
