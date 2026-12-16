import { useCallback, useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { AuditLogEntry } from '@prototyle/api';
import { Spinner } from '../../components/ui';
import { useT } from '../../i18n';
import { errorMessage, formatDate } from '../../lib/format';
import { useAuth, useWorkspace } from '../../store/auth';
import { LoadError, PlanGate, SettingsPage } from './common';

function AuditTable() {
  const t = useT();
  const api = useAuth((s) => s.api)!;
  const ws = useWorkspace()!;
  const [action, setAction] = useState('');
  const [applied, setApplied] = useState('');
  const [items, setItems] = useState<AuditLogEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    async (more = false) => {
      setLoading(true);
      try {
        const page = await api.auditLogs(ws.id, { action: applied || undefined, cursor: more ? (cursor ?? undefined) : undefined });
        setItems((prev) => (more ? [...prev, ...page.items] : page.items));
        setCursor(page.nextCursor);
        setError('');
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, ws.id, applied],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  return (
    <>
      <div className="pw-toolbar">
        <form
          className="pw-search"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(action.trim());
          }}
        >
          <Search size={16} />
          <input type="search" placeholder={t('Filter by action, e.g. project.delete')} aria-label={t('Filter by action')} value={action} onChange={(e) => setAction(e.target.value)} />
        </form>
        <a className="pw-btn" href={api.auditLogExportUrl(ws.id)} target="_blank" rel="noopener noreferrer">
          <Download size={15} /> {t('Export CSV')}
        </a>
      </div>
      {error && <LoadError error={error} onRetry={() => void load(false)} />}
      <div className="pw-card pw-table-scroll">
        <table className="pw-table">
          <thead>
            <tr>
              <th>{t('Time')}</th>
              <th>{t('Actor')}</th>
              <th>{t('Action')}</th>
              <th className="pw-hide-sm">{t('Target')}</th>
              <th className="pw-hide-sm">{t('IP address')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((e) => (
              <tr key={e.id}>
                <td className="pw-nowrap">{formatDate(e.createdAt, true)}</td>
                <td>{e.actorName ?? t('System')}</td>
                <td>
                  <code>{e.action}</code>
                  {Object.keys(e.metadata ?? {}).length > 0 && (
                    <details className="pw-meta">
                      <summary>{t('Details')}</summary>
                      <pre>{JSON.stringify(e.metadata, null, 2)}</pre>
                    </details>
                  )}
                </td>
                <td className="pw-hide-sm">{e.targetType ? `${e.targetType}${e.targetId ? ` · ${e.targetId}` : ''}` : '—'}</td>
                <td className="pw-hide-sm">{e.ip ?? '—'}</td>
              </tr>
            ))}
            {!loading && items.length === 0 && (
              <tr>
                <td colSpan={5} className="pw-muted pw-center-text">
                  {t('No audit events match.')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="pw-row pw-center">
        {loading ? (
          <Spinner />
        ) : (
          cursor && (
            <button type="button" className="pw-btn" onClick={() => void load(true)}>
              {t('Load more')}
            </button>
          )
        )}
      </div>
    </>
  );
}

export function AuditSettings() {
  const t = useT();
  return (
    <SettingsPage title={t('Audit log')} description={t('Who did what in this workspace: sign-ins, sharing, permission and billing changes.')}>
      <PlanGate feature="auditLog" title={t('Audit log')}>
        <AuditTable />
      </PlanGate>
    </SettingsPage>
  );
}
