import { lazy, Suspense, useEffect, useMemo } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { createCloudStorageAdapter, type CloudContext, type StorageAdapter } from '@prototyle/editor/storage';
import { CloudNotConfigured } from '../components/Guards';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { PageLoading } from '../components/ui';
import { getLocale, useT } from '../i18n';
import { createWebPlatform, resetDirty } from '../lib/platform';
import { loginPath } from '../lib/redirect';
import { localStorageAdapter } from '../lib/storage';
import { useAuth, useWorkspace } from '../store/auth';
import { useRealtime } from '../store/realtime';
import { NotFound } from './NotFound';

const EditorApp = lazy(() => import('@prototyle/editor').then((m) => ({ default: m.EditorApp })));

export function EditorPage() {
  const t = useT();
  const { location = '', id = '' } = useParams();
  const navigate = useNavigate();
  const api = useAuth((s) => s.api);
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const workspace = useWorkspace();
  const realtime = useRealtime();
  const platform = useMemo(() => createWebPlatform(), []);
  const isCloud = location === 'cloud';

  useEffect(() => () => {
    resetDirty();
    document.title = 'Prototyle';
  }, []);

  const storage = useMemo<StorageAdapter | null>(() => {
    if (location === 'local') return localStorageAdapter();
    if (isCloud && api && workspace) return createCloudStorageAdapter(api, workspace.id);
    return null;
    // Recreate the cloud adapter only when the workspace changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location, api, workspace?.id]);

  const cloud = useMemo<CloudContext | null>(() => {
    if (!api || !user || !workspace || status !== 'signedIn') return null;
    return {
      api,
      realtime: isCloud ? realtime : null,
      user,
      workspace,
      navigate: (to) => {
        const routes = { login: loginPath(`/editor/${location}/${id}`), billing: '/settings/billing', dashboard: '/app', settings: '/settings/profile' } as const;
        navigate(routes[to]);
      },
    };
  }, [api, user, workspace, status, isCloud, realtime, navigate, location, id]);

  if (location !== 'local' && location !== 'cloud') return <NotFound />;
  if (isCloud) {
    if (status === 'offline') return <CloudNotConfigured />;
    if (status === 'loading') return <PageLoading label={t('Opening project…')} />;
    if (status === 'signedOut') return <Navigate to={loginPath(`/editor/cloud/${id}`)} replace />;
  }
  if (!storage) return <PageLoading label={t('Opening project…')} />;

  return (
    <div className="pw-editor-host">
      <ErrorBoundary resetKey={`${location}:${id}`}>
        <Suspense fallback={<PageLoading label={t('Loading editor…')} />}>
          <EditorApp key={`${location}:${id}`} storage={storage} platform={platform} projectId={id} cloud={cloud} locale={getLocale()} onExit={() => navigate('/app')} />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}
