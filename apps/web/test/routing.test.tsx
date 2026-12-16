import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { setLocale } from '@prototyle/editor/i18n';
import { AppRoutes } from '../src/App';
import { safeRedirect } from '../src/lib/redirect';
import { json, mockFetch, render, useCloud, useOffline, waitFor, ROUTER_FUTURE } from './util';

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

async function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}>
      <AppRoutes />
      <Where />
    </MemoryRouter>,
  );
}

describe('routing', () => {
  beforeEach(() => {
    setLocale('en');
    useOffline();
  });

  it('renders the landing page', async () => {
    const { container, unmount } = await at('/');
    expect(container.querySelector('h1')?.textContent).toContain('Design prototypes that behave like the real product');
    expect(container.textContent).toContain('Pricing');
    unmount();
  });

  it('renders the pricing page', async () => {
    const { container, unmount } = await at('/pricing');
    expect(container.textContent).toContain('Simple pricing for every team');
    expect(container.querySelector('[data-testid="price-pro"]')).not.toBeNull();
    unmount();
  });

  it('renders a 404 for unknown routes', async () => {
    const { container, unmount } = await at('/definitely/not/here');
    expect(container.textContent).toContain('This page does not exist or has moved.');
    unmount();
  });

  it('keeps the dashboard usable offline (local projects only)', async () => {
    const { container, unmount } = await at('/app');
    await waitFor(() => expect(container.textContent).toContain('On this device'));
    expect(container.textContent).toContain('Offline mode');
    unmount();
  });

  it('shows a friendly notice on cloud pages when no server is configured', async () => {
    for (const path of ['/settings/billing', '/settings/workspace', '/login']) {
      const { container, unmount } = await at(path);
      expect(container.textContent).toContain('Cloud is not configured');
      unmount();
    }
  });

  it('lets offline users change preferences in settings', async () => {
    const { container, unmount } = await at('/settings/profile');
    expect(container.textContent).toContain('Language');
    expect(container.textContent).toContain('Theme');
    unmount();
  });

  it('sends signed-out users to the login page with a safe redirect', async () => {
    mockFetch((c) => (c.path === '/auth/providers' ? json({ oauth: [], emailPassword: true }) : undefined));
    useCloud('signedOut');
    const { container, unmount } = await at('/settings/billing');
    await waitFor(() => expect(container.querySelector('[data-testid="where"]')?.textContent).toBe('/login?redirect=%2Fsettings%2Fbilling'));
    expect(container.textContent).toContain('Welcome back');
    unmount();
  });

  it('maps server email links onto app routes', async () => {
    mockFetch(() => undefined);
    useCloud('signedOut');
    const { container, unmount } = await at('/reset-password/tok123');
    expect(container.textContent).toContain('Choose a new password');
    unmount();
  });
});

describe('safeRedirect', () => {
  it('only allows same-origin hash routes', () => {
    expect(safeRedirect('/settings/billing?plan=team')).toBe('/settings/billing?plan=team');
    expect(safeRedirect('//evil.example')).toBe('/app');
    expect(safeRedirect('https://evil.example')).toBe('/app');
    expect(safeRedirect('/\\evil.example')).toBe('/app');
    expect(safeRedirect('javascript:alert(1)')).toBe('/app');
    expect(safeRedirect('/login')).toBe('/app');
    expect(safeRedirect(null)).toBe('/app');
  });
});
