import { useEffect, useState } from 'react';
import { NOTIFICATION_EVENTS, type NotificationPreferences } from '@prototyle/api';
import { PageLoading, Spinner, Switch } from '../../components/ui';
import { useT } from '../../i18n';
import { reportError } from '../../lib/errors';
import { eventGroup, eventLabel } from '../../lib/events';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/ui';
import { LoadError, Section, SettingsPage, useLoad } from './common';

export function NotificationSettings() {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const prefs = useLoad(() => api.notificationPreferences(), [api]);
  const [draft, setDraft] = useState<NotificationPreferences | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (prefs.data) setDraft(prefs.data);
  }, [prefs.data]);

  const set = (e: (typeof NOTIFICATION_EVENTS)[number], channel: 'inApp' | 'email', v: boolean) =>
    setDraft((d) => (d ? { ...d, events: { ...d.events, [e]: { ...(d.events[e] ?? { inApp: true, email: false }), [channel]: v } } } : d));

  const dirty = JSON.stringify(draft) !== JSON.stringify(prefs.data);
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      prefs.setData(await api.updateNotificationPreferences(draft));
      toast(t('Notification preferences saved.'), 'success');
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(false);
    }
  };

  let lastGroup = '';
  return (
    <SettingsPage
      title={t('Notifications')}
      description={t('Choose what you hear about, in the app and by email.')}
      actions={
        <button type="button" className="pw-btn pw-btn-primary" disabled={!dirty || busy} onClick={() => void save()}>
          {busy && <Spinner size={15} />} {t('Save changes')}
        </button>
      }
    >
      {prefs.error && <LoadError error={prefs.error} onRetry={() => void prefs.reload()} />}
      {!draft ? (
        prefs.loading && <PageLoading />
      ) : (
        <>
          <Section title={t('Events')}>
            <div className="pw-table-scroll">
              <table className="pw-table pw-matrix">
                <thead>
                  <tr>
                    <th>{t('Event')}</th>
                    <th>{t('In-app')}</th>
                    <th>{t('Email')}</th>
                  </tr>
                </thead>
                <tbody>
                  {NOTIFICATION_EVENTS.map((e) => {
                    const v = draft.events[e] ?? { inApp: true, email: false };
                    const group = eventGroup(e);
                    const header = group !== lastGroup;
                    lastGroup = group;
                    return [
                      header && (
                        <tr key={`g-${group}`} className="pw-compare-group">
                          <td colSpan={3}>{group}</td>
                        </tr>
                      ),
                      <tr key={e}>
                        <td>{eventLabel(e)}</td>
                        <td>
                          <Switch checked={v.inApp} onChange={(x) => set(e, 'inApp', x)} label={`${eventLabel(e)} — ${t('In-app')}`} />
                        </td>
                        <td>
                          <Switch checked={v.email} onChange={(x) => set(e, 'email', x)} label={`${eventLabel(e)} — ${t('Email')}`} />
                        </td>
                      </tr>,
                    ];
                  })}
                </tbody>
              </table>
            </div>
          </Section>
          <Section title={t('Email digest')} description={t('Bundle email notifications instead of sending one email per event.')}>
            <div className="pw-seg">
              {(['off', 'hourly', 'daily'] as const).map((d) => (
                <button key={d} type="button" className={draft.emailDigest === d ? 'pw-on' : ''} aria-pressed={draft.emailDigest === d} onClick={() => setDraft({ ...draft, emailDigest: d })}>
                  {d === 'off' ? t('Off — send each email') : d === 'hourly' ? t('Hourly') : t('Daily')}
                </button>
              ))}
            </div>
          </Section>
        </>
      )}
    </SettingsPage>
  );
}
