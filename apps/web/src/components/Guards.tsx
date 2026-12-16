import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { CloudOff } from 'lucide-react';
import { useT } from '../i18n';
import { loginPath } from '../lib/redirect';
import { useAuth } from '../store/auth';
import { PageLoading } from './ui';

export function CloudNotConfigured({ compact }: { compact?: boolean }) {
  const t = useT();
  return (
    <div className={compact ? 'pw-cloud-off pw-cloud-off-compact' : 'pw-cloud-off'}>
      <div className="pw-cloud-off-icon">
        <CloudOff size={compact ? 22 : 30} />
      </div>
      <h2>{t('Cloud is not configured')}</h2>
      <p>{t('This copy of Prototyle runs in offline mode. Projects are saved in this browser and the full editor works without an account.')}</p>
      <p className="pw-muted">{t('To enable sign-in, sharing, comments and team features, set VITE_API_URL to your Prototyle server and rebuild.')}</p>
      <div className="pw-row pw-center">
        <Link to="/app" className="pw-btn pw-btn-primary">
          {t('Open local projects')}
        </Link>
      </div>
    </div>
  );
}

/** Renders children only for signed-in users; offline mode shows the "cloud not configured" state. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const status = useAuth((s) => s.status);
  const loc = useLocation();
  if (status === 'offline') return <CloudNotConfigured />;
  if (status === 'loading') return <PageLoading />;
  if (status === 'signedOut') return <Navigate to={loginPath(loc.pathname + loc.search)} replace />;
  return <>{children}</>;
}

/** Cloud-only page content: shows the offline notice when no server is configured. */
export function CloudOnly({ children }: { children: ReactNode }) {
  const status = useAuth((s) => s.status);
  if (status === 'offline') return <CloudNotConfigured />;
  return <>{children}</>;
}
