import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RequireAuth } from './components/Guards';
import { Toasts } from './components/Toasts';
import { PageLoading } from './components/ui';
import { useT } from './i18n';
import { AuthCallback, DesktopSignIn, Forgot, Invite, Login, Register, ResetPassword, VerifyEmail } from './pages/Auth';
import { Dashboard } from './pages/Dashboard';
import { EditorPage } from './pages/EditorPage';
import { Landing } from './pages/Landing';
import { NotFound } from './pages/NotFound';
import { Pricing } from './pages/Pricing';
import { ProfileSettings } from './pages/settings/Profile';
import { useAuth, useWorkspace } from './store/auth';

// Heavier routes load on demand so the landing, pricing and sign-in pages start fast.
const PreviewPage = lazy(() => import('./pages/PreviewPage').then((m) => ({ default: m.PreviewPage })));
const ShareViewer = lazy(() => import('./pages/ShareViewer').then((m) => ({ default: m.ShareViewer })));
const AuditSettings = lazy(() => import('./pages/settings/Audit').then((m) => ({ default: m.AuditSettings })));
const BillingSettings = lazy(() => import('./pages/settings/Billing').then((m) => ({ default: m.BillingSettings })));
const ConnectorSettings = lazy(() => import('./pages/settings/Connectors').then((m) => ({ default: m.ConnectorSettings })));
const NotificationSettings = lazy(() => import('./pages/settings/Notifications').then((m) => ({ default: m.NotificationSettings })));
const SecuritySettings = lazy(() => import('./pages/settings/Security').then((m) => ({ default: m.SecuritySettings })));
const SsoSettings = lazy(() => import('./pages/settings/Sso').then((m) => ({ default: m.SsoSettings })));
const WorkspaceSettings = lazy(() => import('./pages/settings/Workspace').then((m) => ({ default: m.WorkspaceSettings })));

/** Settings pages that need a signed-in user with a selected workspace. */
function WithWorkspace({ children }: { children: ReactNode }) {
  const ws = useWorkspace();
  const status = useAuth((s) => s.status);
  return <RequireAuth>{ws || status !== 'signedIn' ? children : <PageLoading />}</RequireAuth>;
}

/** Links in emails and notifications: /workspaces/:id/members|billing → select workspace and open settings. */
function WorkspaceLink({ to }: { to: string }) {
  const { id = '' } = useParams();
  const workspaces = useAuth((s) => s.workspaces);
  const setWorkspace = useAuth((s) => s.setWorkspace);
  const loc = useLocation();
  useEffect(() => {
    if (workspaces.some((w) => w.id === id)) setWorkspace(id);
  }, [id, workspaces, setWorkspace]);
  return (
    <RequireAuth>
      <Navigate to={`${to}${loc.search}`} replace />
    </RequireAuth>
  );
}

function ProjectLink() {
  const { id = '' } = useParams();
  const loc = useLocation();
  return <Navigate to={`/editor/cloud/${encodeURIComponent(id)}${loc.search}`} replace />;
}

function ScrollReset() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!pathname.startsWith('/editor')) window.scrollTo?.(0, 0);
  }, [pathname]);
  return null;
}

export function AppRoutes() {
  useT(); // re-render routes when the language changes
  const loc = useLocation();
  return (
    <ErrorBoundary resetKey={loc.pathname}>
      <ScrollReset />
      <Suspense fallback={<PageLoading />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot" element={<Forgot />} />
        <Route path="/reset" element={<ResetPassword />} />
        <Route path="/reset-password/:token" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/verify-email/:token" element={<VerifyEmail />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/desktop-signin" element={<DesktopSignIn />} />
        <Route path="/invite/:token" element={<Invite />} />
        <Route path="/app" element={<Dashboard />} />
        <Route path="/editor/:location/:id" element={<EditorPage />} />
        <Route path="/preview/:key" element={<PreviewPage />} />
        <Route path="/s/:slug" element={<ShareViewer />} />
        <Route path="/projects/:id" element={<ProjectLink />} />
        <Route path="/workspaces/:id/members" element={<WorkspaceLink to="/settings/workspace" />} />
        <Route path="/workspaces/:id/billing" element={<WorkspaceLink to="/settings/billing" />} />
        <Route path="/workspaces/:id" element={<WorkspaceLink to="/app" />} />
        <Route path="/settings" element={<Navigate to="/settings/profile" replace />} />
        <Route path="/settings/profile" element={<ProfileSettings />} />
        <Route path="/settings/security" element={<RequireAuth><SecuritySettings /></RequireAuth>} />
        <Route path="/settings/notifications" element={<RequireAuth><NotificationSettings /></RequireAuth>} />
        <Route path="/settings/workspace" element={<WithWorkspace><WorkspaceSettings /></WithWorkspace>} />
        <Route path="/settings/billing" element={<WithWorkspace><BillingSettings /></WithWorkspace>} />
        <Route path="/settings/connectors" element={<WithWorkspace><ConnectorSettings /></WithWorkspace>} />
        <Route path="/settings/sso" element={<WithWorkspace><SsoSettings /></WithWorkspace>} />
        <Route path="/settings/audit" element={<WithWorkspace><AuditSettings /></WithWorkspace>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

export function App() {
  return (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppRoutes />
      <Toasts />
    </HashRouter>
  );
}
