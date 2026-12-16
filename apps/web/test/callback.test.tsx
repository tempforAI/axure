import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { setLocale } from '@prototyle/editor/i18n';
import { AuthCallback } from '../src/pages/Auth';
import { rememberRedirect } from '../src/lib/redirect';
import { useAuth } from '../src/store/auth';
import { authResponse, json, mockFetch, render, testWorkspace, useCloud, waitFor, ROUTER_FUTURE } from './util';

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}</div>;
}

function renderCallback(entry = '/auth/callback') {
  return render(
    <MemoryRouter initialEntries={[entry]} future={ROUTER_FUTURE}>
      <Routes>
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

const where = (c: HTMLElement) => c.querySelector('[data-testid="where"]')?.textContent;

describe('OAuth / SSO callback', () => {
  beforeEach(() => setLocale('en'));
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('exchanges the one-time code from the pre-hash query string and clears it', async () => {
    // The server redirects to https://app/?code=…#/auth/callback
    window.history.replaceState(null, '', '/?code=code-from-search#/auth/callback');
    const calls = mockFetch((c) => {
      if (c.path === '/auth/exchange') return json(authResponse);
      if (c.path === '/workspaces') return json([testWorkspace]);
      return undefined;
    });
    const api = useCloud();
    rememberRedirect('/s/demo');
    const { container, unmount } = await renderCallback();

    await waitFor(() => expect(where(container)).toBe('/s/demo'));
    const exchange = calls.filter((c) => c.path === '/auth/exchange');
    expect(exchange).toHaveLength(1);
    expect(exchange[0].method).toBe('POST');
    expect(exchange[0].body).toEqual({ code: 'code-from-search' });
    expect(api.tokens.get()?.refreshToken).toBe('rt');
    expect(useAuth.getState().status).toBe('signedIn');
    // The code is removed from the address bar.
    expect(window.location.search).toBe('');
    unmount();
  });

  it('also accepts the code in the hash route query and defaults to the dashboard', async () => {
    const calls = mockFetch((c) => {
      if (c.path === '/auth/exchange') return json(authResponse);
      if (c.path === '/workspaces') return json([testWorkspace]);
      return undefined;
    });
    useCloud();
    const { container, unmount } = await renderCallback('/auth/callback?code=code-from-hash');
    await waitFor(() => expect(where(container)).toBe('/app'));
    expect(calls.find((c) => c.path === '/auth/exchange')?.body).toEqual({ code: 'code-from-hash' });
    unmount();
  });

  it('shows the provider error instead of exchanging', async () => {
    const calls = mockFetch(() => undefined);
    useCloud();
    const { container, unmount } = await renderCallback('/auth/callback?error=access_denied&error_description=The%20user%20cancelled');
    await waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toBe('The user cancelled'));
    expect(container.textContent).toContain('Sign-in failed');
    expect(calls.some((c) => c.path === '/auth/exchange')).toBe(false);
    unmount();
  });

  it('reports a failed exchange', async () => {
    mockFetch((c) => (c.path === '/auth/exchange' ? json({ error: { code: 'invalid_code', message: 'This sign-in link has expired.' } }, 400) : undefined));
    useCloud();
    const { container, unmount } = await renderCallback('/auth/callback?code=stale-code');
    await waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toBe('This sign-in link has expired.'));
    expect(useAuth.getState().status).toBe('signedOut');
    unmount();
  });
});
