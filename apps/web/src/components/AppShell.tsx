import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { Bell, Building2, CreditCard, FolderKanban, History, KeyRound, Menu, Plug, ShieldCheck, User as UserIcon, Users } from 'lucide-react';
import { useT } from '../i18n';
import { useAuth } from '../store/auth';
import { AccountMenu } from './AccountMenu';
import { LanguageSwitcher, ThemeToggle } from './Controls';
import { Logo } from './Logo';
import { NotificationBell } from './NotificationBell';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';

export function AppShell({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const t = useT();
  const status = useAuth((s) => s.status);
  const [navOpen, setNavOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setNavOpen(false), [loc.pathname]);
  const cloud = status === 'signedIn';
  const item = (to: string, icon: ReactNode, label: string) => (
    <NavLink to={to} end={to === '/app'} className={({ isActive }) => clsx('pw-nav-item', isActive && 'pw-active')}>
      {icon}
      <span>{label}</span>
    </NavLink>
  );
  return (
    <div className={clsx('pw-shell', navOpen && 'pw-nav-open')}>
      <aside className="pw-sidebar">
        <div className="pw-sidebar-top">
          <Logo to="/app" />
        </div>
        {cloud && <WorkspaceSwitcher />}
        <nav className="pw-nav">
          {item('/app', <FolderKanban size={17} />, t('Projects'))}
          <div className="pw-nav-group">{t('Account')}</div>
          {item('/settings/profile', <UserIcon size={17} />, t('Profile'))}
          {cloud && item('/settings/security', <KeyRound size={17} />, t('Security'))}
          {cloud && item('/settings/notifications', <Bell size={17} />, t('Notifications'))}
          {cloud && (
            <>
              <div className="pw-nav-group">{t('Workspace')}</div>
              {item('/settings/workspace', <Users size={17} />, t('Members'))}
              {item('/settings/billing', <CreditCard size={17} />, t('Plan & billing'))}
              {item('/settings/connectors', <Plug size={17} />, t('Connectors'))}
              {item('/settings/sso', <Building2 size={17} />, t('Single sign-on'))}
              {item('/settings/audit', <History size={17} />, t('Audit log'))}
            </>
          )}
        </nav>
        <div className="pw-sidebar-foot">
          {status === 'offline' ? (
            <div className="pw-sidebar-note">
              <ShieldCheck size={15} /> {t('Offline mode — projects stay in this browser.')}
            </div>
          ) : status === 'signedOut' ? (
            <div className="pw-sidebar-note">{t('Sign in to sync projects to the cloud and collaborate.')}</div>
          ) : null}
        </div>
      </aside>
      <div className="pw-shell-scrim" onClick={() => setNavOpen(false)} />
      <div className="pw-shell-main">
        <header className="pw-topbar">
          <button type="button" className="pw-icon-btn pw-burger" onClick={() => setNavOpen((v) => !v)} aria-label={t('Menu')}>
            <Menu size={20} />
          </button>
          <div className="pw-topbar-title">{title}</div>
          <div className="pw-topbar-actions">
            {actions}
            <LanguageSwitcher compact />
            <ThemeToggle />
            <NotificationBell />
            <AccountMenu />
          </div>
        </header>
        <main className="pw-shell-content">{children}</main>
      </div>
    </div>
  );
}
