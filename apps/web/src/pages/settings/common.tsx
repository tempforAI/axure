import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { planHas, roleAtLeast, type PlanFeature, type Role } from '@prototyle/api';
import { AppShell } from '../../components/AppShell';
import { useT } from '../../i18n';
import { errorMessage } from '../../lib/format';
import { useWorkspace } from '../../store/auth';

export function SettingsPage({ title, description, children, actions }: { title: string; description?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <AppShell title={title}>
      <div className="pw-settings">
        <div className="pw-settings-head">
          <div>
            <h1>{title}</h1>
            {description && <p className="pw-muted">{description}</p>}
          </div>
          {actions}
        </div>
        {children}
      </div>
    </AppShell>
  );
}

export function Section({ title, description, children, actions, danger }: { title: ReactNode; description?: ReactNode; children?: ReactNode; actions?: ReactNode; danger?: boolean }) {
  return (
    <section className={danger ? 'pw-card pw-section-card pw-danger-card' : 'pw-card pw-section-card'}>
      <div className="pw-section-card-head">
        <div>
          <h2>{title}</h2>
          {description && <p className="pw-muted">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Load data with loading / error state and a reload function. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string; loading: boolean; reload(): Promise<void>; setData(v: T | null | ((prev: T | null) => T | null)): void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await run());
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [run]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}

export function useCanManage(min: Role = 'admin'): boolean {
  const ws = useWorkspace();
  return roleAtLeast(ws?.role, min);
}

/** Upgrade prompt shown in place of a feature the workspace's plan lacks. */
export function PlanGate({ feature, children, title }: { feature: PlanFeature; title: string; children: ReactNode }) {
  const t = useT();
  const ws = useWorkspace();
  if (ws && planHas(ws.plan, feature)) return <>{children}</>;
  return (
    <div className="pw-card pw-gate">
      <Lock size={24} />
      <h2>{title}</h2>
      <p className="pw-muted">{feature === 'sso' || feature === 'auditLog' ? t('This feature is available on the Enterprise plan.') : t('This feature is available on the Team plan and above.')}</p>
      <div className="pw-row pw-center">
        {feature === 'sso' || feature === 'auditLog' ? (
          <Link to="/pricing#contact" className="pw-btn pw-btn-primary">
            {t('Contact sales')}
          </Link>
        ) : (
          <Link to="/settings/billing?plan=team" className="pw-btn pw-btn-primary">
            {t('Upgrade to Team')}
          </Link>
        )}
        <Link to="/pricing" className="pw-btn">
          {t('Compare plans')}
        </Link>
      </div>
    </div>
  );
}

export function LoadError({ error, onRetry }: { error: string; onRetry(): void }) {
  const t = useT();
  return (
    <div className="pw-alert pw-alert-error">
      {error}{' '}
      <button type="button" className="pw-link-btn" onClick={onRetry}>
        {t('Retry')}
      </button>
    </div>
  );
}
