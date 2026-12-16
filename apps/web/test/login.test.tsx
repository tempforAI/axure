import { describe, expect, it, beforeEach } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { setLocale } from '@prototyle/editor/i18n';
import { Login } from '../src/pages/Auth';
import { useAuth } from '../src/store/auth';
import { authResponse, json, mockFetch, render, submit, testWorkspace, typeInto, useCloud, waitFor, ROUTER_FUTURE } from './util';

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

function renderLogin(entry = '/login') {
  return render(
    <MemoryRouter initialEntries={[entry]} future={ROUTER_FUTURE}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('login form', () => {
  beforeEach(() => setLocale('en'));

  it('posts the credentials to the API, stores the session and follows the redirect', async () => {
    const calls = mockFetch((c) => {
      if (c.path === '/auth/providers') return json({ oauth: ['google', 'github'], emailPassword: true });
      if (c.path === '/auth/login' && c.method === 'POST') return json(authResponse);
      if (c.path === '/workspaces') return json([testWorkspace]);
      return undefined;
    });
    const api = useCloud();
    const { container, unmount } = await renderLogin('/login?redirect=%2Fsettings%2Fprofile');

    // Provider buttons are text labels (no third-party logos).
    await waitFor(() => expect(container.textContent).toContain('Continue with Google'));

    await typeInto(container.querySelector('#login-email'), '  ada@example.com ');
    await typeInto(container.querySelector('#login-password'), 'correct horse');
    await submit(container.querySelector('form[aria-label="Sign in"]'));

    await waitFor(() => expect(container.querySelector('[data-testid="where"]')?.textContent).toBe('/settings/profile'));
    const login = calls.find((c) => c.path === '/auth/login')!;
    expect(login.method).toBe('POST');
    expect(login.url).toBe('http://api.test/api/v1/auth/login');
    expect(login.body).toEqual({ email: 'ada@example.com', password: 'correct horse' });
    expect(login.headers.authorization).toBeUndefined();
    expect(api.tokens.get()?.accessToken).toBe('at');
    expect(useAuth.getState().status).toBe('signedIn');
    expect(useAuth.getState().user?.email).toBe('ada@example.com');
    expect(useAuth.getState().workspaceId).toBe('w1');
    unmount();
  });

  it('shows an error for wrong credentials and stays on the page', async () => {
    mockFetch((c) => {
      if (c.path === '/auth/providers') return json({ oauth: [], emailPassword: true });
      if (c.path === '/auth/login') return json({ error: { code: 'invalid_credentials', message: 'Invalid credentials' } }, 401);
      return undefined;
    });
    useCloud();
    const { container, unmount } = await renderLogin();
    await typeInto(container.querySelector('#login-email'), 'ada@example.com');
    await typeInto(container.querySelector('#login-password'), 'nope');
    await submit(container.querySelector('form[aria-label="Sign in"]'));
    await waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toBe('Incorrect email or password.'));
    expect(useAuth.getState().status).toBe('signedOut');
    unmount();
  });

  it('ignores unsafe redirect targets', async () => {
    mockFetch((c) => {
      if (c.path === '/auth/providers') return json({ oauth: [], emailPassword: true });
      if (c.path === '/auth/login') return json(authResponse);
      if (c.path === '/workspaces') return json([testWorkspace]);
      return undefined;
    });
    useCloud();
    const { container, unmount } = await renderLogin('/login?redirect=' + encodeURIComponent('//evil.example/x'));
    await typeInto(container.querySelector('#login-email'), 'ada@example.com');
    await typeInto(container.querySelector('#login-password'), 'pw123456');
    await submit(container.querySelector('form[aria-label="Sign in"]'));
    await waitFor(() => expect(container.querySelector('[data-testid="where"]')?.textContent).toBe('/app'));
    unmount();
  });
});
