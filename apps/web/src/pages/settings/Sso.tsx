import { useEffect, useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { ROLES, type Role, type SsoConfig } from '@prototyle/api';
import { CopyField, Field, PageLoading, Spinner, Switch } from '../../components/ui';
import { useT } from '../../i18n';
import { reportError } from '../../lib/errors';
import { useAuth, useWorkspace } from '../../store/auth';
import { toast } from '../../store/ui';
import { PlanGate, Section, SettingsPage, useCanManage, useLoad } from './common';
import { roleLabel } from './Workspace';

const EMPTY: SsoConfig = { enabled: false, type: 'oidc', domains: [], enforce: false, defaultRole: 'editor', oidc: { issuer: '', clientId: '', scopes: 'openid email profile' }, saml: { entryPoint: '', issuer: '', idpCert: '', signatureAlgorithm: 'sha256' } };

function SsoForm() {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const ws = useWorkspace()!;
  const canManage = useCanManage('admin');
  const loaded = useLoad(
    () =>
      api.ssoConfig(ws.id).catch((e: { status?: number }) => {
        if (e.status === 404) return EMPTY;
        throw e;
      }),
    [api, ws.id],
  );
  const [cfg, setCfg] = useState<SsoConfig>(EMPTY);
  const [domains, setDomains] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loaded.data) return;
    setCfg({ ...EMPTY, ...loaded.data, oidc: { ...EMPTY.oidc!, ...(loaded.data.oidc ?? {}) }, saml: { ...EMPTY.saml!, ...(loaded.data.saml ?? {}) } });
    setDomains(loaded.data.domains.join(', '));
  }, [loaded.data]);

  if (loaded.loading && !loaded.data) return <PageLoading />;
  if (loaded.error) return <div className="pw-alert pw-alert-error">{loaded.error}</div>;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const list = domains.split(/[\s,;]+/).map((d) => d.trim().toLowerCase()).filter(Boolean);
    if (list.some((d) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))) {
      toast(t('Enter valid email domains, e.g. example.com'), 'error');
      return;
    }
    const body: SsoConfig = {
      enabled: cfg.enabled,
      type: cfg.type,
      domains: list,
      enforce: cfg.enforce,
      defaultRole: cfg.defaultRole,
      ...(cfg.type === 'oidc' ? { oidc: { issuer: cfg.oidc!.issuer.trim(), clientId: cfg.oidc!.clientId.trim(), scopes: cfg.oidc!.scopes, ...(secret ? { clientSecret: secret } : {}) } } : { saml: { ...cfg.saml!, entryPoint: cfg.saml!.entryPoint.trim(), issuer: cfg.saml!.issuer.trim() } }),
    };
    setBusy(true);
    try {
      loaded.setData(await api.updateSsoConfig(ws.id, body));
      setSecret('');
      toast(t('Single sign-on settings saved.'), 'success');
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const sp = loaded.data?.serviceProvider;
  return (
    <form className="pw-form" onSubmit={save}>
      <Section title={t('Identity provider')} actions={<Switch checked={cfg.enabled} onChange={(v) => setCfg({ ...cfg, enabled: v })} label={t('Enable SSO')} disabled={!canManage} />}>
        <div className="pw-seg">
          {(['oidc', 'saml'] as const).map((k) => (
            <button key={k} type="button" className={clsx(cfg.type === k && 'pw-on')} onClick={() => setCfg({ ...cfg, type: k })} disabled={!canManage}>
              {k === 'oidc' ? 'OpenID Connect' : 'SAML 2.0'}
            </button>
          ))}
        </div>
        {cfg.type === 'oidc' ? (
          <div className="pw-grid-2">
            <Field label={t('Issuer URL')} htmlFor="oidc-iss">
              <input id="oidc-iss" className="pw-input" type="url" required={cfg.enabled} placeholder="https://login.example.com" value={cfg.oidc!.issuer} onChange={(e) => setCfg({ ...cfg, oidc: { ...cfg.oidc!, issuer: e.target.value } })} />
            </Field>
            <Field label={t('Client ID')} htmlFor="oidc-cid">
              <input id="oidc-cid" className="pw-input" required={cfg.enabled} value={cfg.oidc!.clientId} onChange={(e) => setCfg({ ...cfg, oidc: { ...cfg.oidc!, clientId: e.target.value } })} />
            </Field>
            <Field label={t('Client secret')} htmlFor="oidc-sec" hint={loaded.data?.oidc?.clientId ? t('Leave empty to keep the current secret.') : undefined}>
              <input id="oidc-sec" className="pw-input" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
            </Field>
            <Field label={t('Scopes')} htmlFor="oidc-scopes">
              <input id="oidc-scopes" className="pw-input" value={cfg.oidc!.scopes ?? ''} onChange={(e) => setCfg({ ...cfg, oidc: { ...cfg.oidc!, scopes: e.target.value } })} />
            </Field>
          </div>
        ) : (
          <div className="pw-stack">
            <div className="pw-grid-2">
              <Field label={t('SSO URL (entry point)')} htmlFor="saml-entry">
                <input id="saml-entry" className="pw-input" type="url" required={cfg.enabled} value={cfg.saml!.entryPoint} onChange={(e) => setCfg({ ...cfg, saml: { ...cfg.saml!, entryPoint: e.target.value } })} />
              </Field>
              <Field label={t('IdP entity ID / issuer')} htmlFor="saml-iss">
                <input id="saml-iss" className="pw-input" required={cfg.enabled} value={cfg.saml!.issuer} onChange={(e) => setCfg({ ...cfg, saml: { ...cfg.saml!, issuer: e.target.value } })} />
              </Field>
              <Field label={t('Signature algorithm')} htmlFor="saml-alg">
                <select id="saml-alg" className="pw-select" value={cfg.saml!.signatureAlgorithm ?? 'sha256'} onChange={(e) => setCfg({ ...cfg, saml: { ...cfg.saml!, signatureAlgorithm: e.target.value as 'sha256' | 'sha512' } })}>
                  <option value="sha256">SHA-256</option>
                  <option value="sha512">SHA-512</option>
                </select>
              </Field>
            </div>
            <Field label={t('IdP signing certificate (PEM)')} htmlFor="saml-cert">
              <textarea id="saml-cert" className="pw-input pw-mono" rows={5} required={cfg.enabled} placeholder="-----BEGIN CERTIFICATE-----" value={cfg.saml!.idpCert} onChange={(e) => setCfg({ ...cfg, saml: { ...cfg.saml!, idpCert: e.target.value } })} />
            </Field>
          </div>
        )}
      </Section>
      <Section title={t('Domains and access')}>
        <Field label={t('Email domains')} htmlFor="sso-domains" hint={t('People signing in with these domains are sent to your identity provider.')}>
          <input id="sso-domains" className="pw-input" placeholder="example.com, example.cn" value={domains} onChange={(e) => setDomains(e.target.value)} />
        </Field>
        <Field label={t('Default role for new members')} htmlFor="sso-role">
          <select id="sso-role" className="pw-select" value={cfg.defaultRole} onChange={(e) => setCfg({ ...cfg, defaultRole: e.target.value as Role })}>
            {ROLES.filter((r) => r !== 'owner').map((r) => (
              <option key={r} value={r}>
                {roleLabel(r, t)}
              </option>
            ))}
          </select>
        </Field>
        <label className="pw-check">
          <input type="checkbox" checked={cfg.enforce} onChange={(e) => setCfg({ ...cfg, enforce: e.target.checked })} /> {t('Require SSO: members with these domains cannot sign in with a password or social account')}
        </label>
      </Section>
      {sp && (
        <Section title={t('Service provider details')} description={t('Copy these values into your identity provider.')}>
          <div className="pw-stack">
            {cfg.type === 'saml' ? (
              <>
                <CopyField label={t('ACS URL')} value={sp.acsUrl} />
                <CopyField label={t('Entity ID')} value={sp.entityId} />
                <CopyField label={t('Metadata URL')} value={sp.metadataUrl} />
              </>
            ) : (
              <CopyField label={t('Redirect URI')} value={sp.oidcRedirectUri} />
            )}
          </div>
        </Section>
      )}
      {canManage && (
        <div>
          <button type="submit" className="pw-btn pw-btn-primary" disabled={busy}>
            {busy && <Spinner size={15} />} {t('Save changes')}
          </button>
        </div>
      )}
    </form>
  );
}

export function SsoSettings() {
  const t = useT();
  return (
    <SettingsPage title={t('Single sign-on')} description={t('Let members sign in with your company identity provider (OIDC or SAML).')}>
      <PlanGate feature="sso" title={t('Single sign-on')}>
        <SsoForm />
      </PlanGate>
    </SettingsPage>
  );
}
