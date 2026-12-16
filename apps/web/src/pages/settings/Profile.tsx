import { useEffect, useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { Monitor, Moon, Sun } from 'lucide-react';
import { Avatar, Badge, Field, Spinner } from '../../components/ui';
import { applyLocale, getLocale, useT, type Locale } from '../../i18n';
import { reportError } from '../../lib/errors';
import { useAuth } from '../../store/auth';
import { toast, useUi, type ThemePref } from '../../store/ui';
import { Section, SettingsPage } from './common';

export function ProfileSettings() {
  const t = useT();
  const api = useAuth((s) => s.api);
  const user = useAuth((s) => s.user);
  const reloadUser = useAuth((s) => s.reloadUser);
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const [name, setName] = useState(user?.name ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [busy, setBusy] = useState(false);
  const locale = getLocale();

  useEffect(() => {
    setName(user?.name ?? '');
    setAvatarUrl(user?.avatarUrl ?? '');
  }, [user]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!api) return;
    const url = avatarUrl.trim();
    if (url && !/^https:\/\//i.test(url)) {
      toast(t('The avatar must be an https:// image URL.'), 'error');
      return;
    }
    setBusy(true);
    try {
      await api.updateMe({ name: name.trim(), avatarUrl: url || null });
      await reloadUser();
      toast(t('Profile saved.'), 'success');
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const changeLocale = (l: Locale) => {
    applyLocale(l);
    if (api && user) void api.updateMe({ locale: l }).catch(() => undefined);
  };

  const themes: Array<{ id: ThemePref; label: string; icon: JSX.Element }> = [
    { id: 'light', label: t('Light'), icon: <Sun size={16} /> },
    { id: 'dark', label: t('Dark'), icon: <Moon size={16} /> },
    { id: 'system', label: t('System'), icon: <Monitor size={16} /> },
  ];

  return (
    <SettingsPage title={t('Profile')} description={t('Your personal details and app preferences.')}>
      {user && api && (
        <Section title={t('Personal details')}>
          <form className="pw-form pw-profile-form" onSubmit={save}>
            <div className="pw-profile-avatar">
              <Avatar name={name || user.name} url={avatarUrl || null} size={64} />
            </div>
            <div className="pw-grow pw-stack">
              <Field label={t('Name')} htmlFor="pf-name">
                <input id="pf-name" className="pw-input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label={t('Avatar URL')} htmlFor="pf-avatar" hint={t('A link to a square image (https).')}>
                <input id="pf-avatar" className="pw-input" type="url" placeholder="https://…" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} />
              </Field>
              <Field label={t('Email')}>
                <div className="pw-row">
                  <span>{user.email ?? t('No email')}</span>
                  {user.email &&
                    (user.emailVerified ? (
                      <Badge tone="green">{t('Verified')}</Badge>
                    ) : (
                      <>
                        <Badge tone="amber">{t('Not verified')}</Badge>
                        <button
                          type="button"
                          className="pw-link-btn"
                          onClick={() =>
                            api
                              .resendVerification()
                              .then(() => toast(t('Verification email sent.'), 'success'))
                              .catch((e) => reportError(e))
                          }
                        >
                          {t('Resend verification email')}
                        </button>
                      </>
                    ))}
                </div>
              </Field>
              <div>
                <button type="submit" className="pw-btn pw-btn-primary" disabled={busy}>
                  {busy && <Spinner size={15} />} {t('Save changes')}
                </button>
              </div>
            </div>
          </form>
        </Section>
      )}
      <Section title={t('Language')} description={t('Used for the app and the editor.')}>
        <div className="pw-seg">
          {(['zh-CN', 'en'] as Locale[]).map((l) => (
            <button key={l} type="button" className={clsx(locale === l && 'pw-on')} aria-pressed={locale === l} onClick={() => changeLocale(l)}>
              {l === 'zh-CN' ? '简体中文' : 'English'}
            </button>
          ))}
        </div>
      </Section>
      <Section title={t('Theme')}>
        <div className="pw-seg">
          {themes.map((th) => (
            <button key={th.id} type="button" className={clsx(theme === th.id && 'pw-on')} aria-pressed={theme === th.id} onClick={() => setTheme(th.id)}>
              {th.icon} {th.label}
            </button>
          ))}
        </div>
      </Section>
    </SettingsPage>
  );
}
