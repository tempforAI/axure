import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { Bell, CheckCheck } from 'lucide-react';
import type { AppNotification } from '@prototyle/api';
import { useT } from '../i18n';
import { relativeTime } from '../lib/format';
import { openExternal, resolveLink } from '../lib/links';
import { useAuth } from '../store/auth';
import { useRealtime } from '../store/realtime';
import { toast } from '../store/ui';
import { Avatar, Dropdown, Spinner } from './ui';

export function NotificationBell() {
  const t = useT();
  const api = useAuth((s) => s.api);
  const signedIn = useAuth((s) => s.status === 'signedIn');
  const realtime = useRealtime();
  const navigate = useNavigate();
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!api) return;
    try {
      const page = await api.notifications();
      setItems(page.items);
      setUnread(page.unread);
      setCursor(page.nextCursor);
    } catch {
      setItems((v) => v ?? []);
    }
  }, [api]);

  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  useEffect(() => {
    if (!realtime) return;
    return realtime.on((m) => {
      if (m.type !== 'notification') return;
      setItems((v) => [m.notification, ...(v ?? []).filter((n) => n.id !== m.notification.id)]);
      if (!m.notification.read) setUnread((u) => u + 1);
      toast(m.notification.title, 'info');
    });
  }, [realtime]);

  if (!api || !signedIn) return null;

  const markRead = async (ids: string[] | 'all') => {
    try {
      await api.markRead(ids);
      setItems((v) => (v ?? []).map((n) => (ids === 'all' || ids.includes(n.id) ? { ...n, read: true } : n)));
      setUnread((u) => (ids === 'all' ? 0 : Math.max(0, u - ids.length)));
    } catch {
      /* non-critical */
    }
  };

  const more = async () => {
    if (!cursor) return;
    const page = await api.notifications({ cursor });
    setItems((v) => [...(v ?? []), ...page.items]);
    setCursor(page.nextCursor);
  };

  const open = (n: AppNotification, close: () => void) => {
    if (!n.read) void markRead([n.id]);
    const target = resolveLink(n.link);
    close();
    if (!target) return;
    if ('route' in target) navigate(target.route);
    else openExternal(target.external);
  };

  return (
    <Dropdown
      className="pw-bell"
      trigger={(isOpen, toggle) => (
        <button type="button" className={clsx('pw-icon-btn', isOpen && 'pw-on')} onClick={toggle} aria-label={unread ? t('Notifications ({n} unread)', { n: unread }) : t('Notifications')}>
          <Bell size={18} />
          {unread > 0 && <span className="pw-bell-badge">{unread > 99 ? '99+' : unread}</span>}
        </button>
      )}
    >
      {(close) => (
        <div className="pw-notifs">
          <div className="pw-notifs-head">
            <b>{t('Notifications')}</b>
            <button type="button" className="pw-btn pw-btn-sm pw-btn-ghost" onClick={() => void markRead('all')} disabled={!unread}>
              <CheckCheck size={15} /> {t('Mark all read')}
            </button>
          </div>
          <div className="pw-notifs-list">
            {items === null ? (
              <div className="pw-notifs-empty">
                <Spinner />
              </div>
            ) : items.length === 0 ? (
              <div className="pw-notifs-empty">{t('You are all caught up.')}</div>
            ) : (
              items.map((n) => (
                <button key={n.id} type="button" className={clsx('pw-notif', !n.read && 'pw-unread')} onClick={() => open(n, close)}>
                  <Avatar name={n.actor?.name ?? 'Prototyle'} url={n.actor?.avatarUrl} size={30} />
                  <span className="pw-notif-text">
                    <b>{n.title}</b>
                    {n.body && <span>{n.body}</span>}
                    <time>{relativeTime(n.createdAt)}</time>
                  </span>
                  {!n.read && <i className="pw-dot pw-dot-blue" aria-label={t('Unread')} />}
                </button>
              ))
            )}
            {cursor && (
              <button type="button" className="pw-btn pw-btn-ghost pw-btn-block" onClick={() => void more()}>
                {t('Load more')}
              </button>
            )}
          </div>
          <div className="pw-notifs-foot">
            <button
              type="button"
              className="pw-small-link"
              onClick={() => {
                close();
                navigate('/settings/notifications');
              }}
            >
              {t('Notification settings')}
            </button>
          </div>
        </div>
      )}
    </Dropdown>
  );
}
