import { Link, useNavigate } from 'react-router-dom';
import { CreditCard, LogOut, Settings, User as UserIcon } from 'lucide-react';
import { useT } from '../i18n';
import { useAuth } from '../store/auth';
import { Avatar, Dropdown } from './ui';

export function AccountMenu() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const status = useAuth((s) => s.status);
  const logout = useAuth((s) => s.logout);
  const navigate = useNavigate();
  if (status === 'offline') return <span className="pw-badge pw-badge-neutral">{t('Offline mode')}</span>;
  if (!user) {
    return (
      <Link to="/login" className="pw-btn pw-btn-sm pw-btn-primary">
        {t('Sign in')}
      </Link>
    );
  }
  return (
    <Dropdown
      trigger={(_open, toggle) => (
        <button type="button" className="pw-account-btn" onClick={toggle} aria-label={t('Account')}>
          <Avatar name={user.name} url={user.avatarUrl} size={30} />
        </button>
      )}
    >
      {(close) => (
        <div className="pw-menu-list">
          <div className="pw-menu-user">
            <Avatar name={user.name} url={user.avatarUrl} size={36} />
            <div>
              <b>{user.name}</b>
              <span>{user.email}</span>
            </div>
          </div>
          <Link to="/settings/profile" onClick={close}>
            <UserIcon size={16} /> {t('Profile')}
          </Link>
          <Link to="/settings/workspace" onClick={close}>
            <Settings size={16} /> {t('Settings')}
          </Link>
          <Link to="/settings/billing" onClick={close}>
            <CreditCard size={16} /> {t('Billing')}
          </Link>
          <hr />
          <button
            type="button"
            onClick={async () => {
              close();
              await logout();
              navigate('/login');
            }}
          >
            <LogOut size={16} /> {t('Sign out')}
          </button>
        </div>
      )}
    </Dropdown>
  );
}
