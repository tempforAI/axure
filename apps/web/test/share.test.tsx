import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { mountPrototypeViewer } from '@prototyle/runtime';
import { createProject } from '@prototyle/core';
import { setLocale } from '@prototyle/editor/i18n';
import { ShareViewer, readShareToken } from '../src/pages/ShareViewer';
import { json, mockFetch, render, submit, typeInto, useCloud, useOffline, waitFor, ROUTER_FUTURE } from './util';

const info = {
  slug: 'demo',
  name: 'Checkout flow',
  projectName: 'Shop',
  needsPassword: true,
  needsLogin: false,
  expired: false,
  allowComments: true,
  allowDownload: true,
  showNotes: false,
  showSitemap: true,
  watermark: false,
};

function renderShare() {
  return render(
    <MemoryRouter initialEntries={['/s/demo']} future={ROUTER_FUTURE}>
      <Routes>
        <Route path="/s/:slug" element={<ShareViewer />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('share viewer', () => {
  beforeEach(() => {
    setLocale('en');
    vi.mocked(mountPrototypeViewer).mockClear();
  });

  it('asks for the password, unlocks with a share token and loads the prototype', async () => {
    const project = createProject('Shop');
    const calls = mockFetch((c) => {
      if (c.path === '/public/shares/demo') return json(info);
      if (c.path === '/public/shares/demo/unlock') {
        return (c.body as { password: string }).password === 'open sesame'
          ? json({ shareToken: 'tok-123' })
          : json({ error: { code: 'invalid_password', message: 'Wrong password' } }, 401);
      }
      if (c.path === '/public/shares/demo/prototype') {
        return c.headers['x-share-token'] === 'tok-123' ? json({ info, project, startPageId: null }) : json({ error: { code: 'password_required', message: 'Password required' } }, 401);
      }
      if (c.path === '/public/shares/demo/comments') return json([]);
      return undefined;
    });
    useCloud();
    const { container, unmount } = await renderShare();

    const form = await waitFor(() => {
      const f = container.querySelector('form[aria-label="Unlock prototype"]');
      if (!f) throw new Error('no gate yet');
      return f;
    });
    expect(container.textContent).toContain('Checkout flow');
    expect(calls.some((c) => c.path === '/public/shares/demo/prototype')).toBe(false);

    // Wrong password first.
    await typeInto(container.querySelector('#share-pw'), 'guess');
    await submit(form);
    await waitFor(() => expect(container.textContent).toContain('Incorrect password. Try again.'));
    expect(readShareToken('demo')).toBeUndefined();

    // Then the right one.
    await typeInto(container.querySelector('#share-pw'), 'open sesame');
    await submit(container.querySelector('form[aria-label="Unlock prototype"]'));
    await waitFor(() => expect(container.querySelector('[data-testid="player-stage"]')).not.toBeNull());

    const unlock = calls.filter((c) => c.path === '/public/shares/demo/unlock');
    expect(unlock.map((c) => c.body)).toEqual([{ password: 'guess' }, { password: 'open sesame' }]);
    expect(unlock.every((c) => c.method === 'POST' && !c.headers.authorization)).toBe(true);
    const proto = calls.find((c) => c.path === '/public/shares/demo/prototype')!;
    expect(proto.headers['x-share-token']).toBe('tok-123');
    expect(readShareToken('demo')).toBe('tok-123');
    expect(mountPrototypeViewer).toHaveBeenCalledTimes(1);
    expect(vi.mocked(mountPrototypeViewer).mock.calls[0][1]).toEqual(project);
    // The pin layer sits inside the player stage so pins follow page changes and zoom.
    expect(container.querySelector('.pty-player-stage .pw-pin-layer')).not.toBeNull();
    expect(container.querySelector('form[aria-label="Unlock prototype"]')).toBeNull();
    unmount();
  });

  it('reuses a stored share token without asking again', async () => {
    sessionStorage.setItem('prototyle.share.demo', 'tok-123');
    const project = createProject('Shop');
    const calls = mockFetch((c) => {
      if (c.path === '/public/shares/demo') return json(info);
      if (c.path === '/public/shares/demo/prototype' && c.headers['x-share-token'] === 'tok-123') return json({ info, project, startPageId: null });
      if (c.path === '/public/shares/demo/comments') return json([]);
      return undefined;
    });
    useCloud();
    const { container, unmount } = await renderShare();
    await waitFor(() => expect(container.querySelector('[data-testid="player-stage"]')).not.toBeNull());
    expect(calls.some((c) => c.path.endsWith('/unlock'))).toBe(false);
    unmount();
  });

  it('shows the expired and not-found states', async () => {
    mockFetch((c) => (c.path === '/public/shares/demo' ? json({ ...info, expired: true }) : undefined));
    useCloud();
    let r = await renderShare();
    await waitFor(() => expect(r.container.textContent).toContain('This link has expired'));
    r.unmount();

    mockFetch(() => undefined);
    r = await renderShare();
    await waitFor(() => expect(r.container.textContent).toContain('Prototype not found'));
    r.unmount();
  });

  it('explains that the cloud is not configured in offline mode', async () => {
    useOffline();
    const { container, unmount } = await renderShare();
    expect(container.textContent).toContain('Cloud is not configured');
    unmount();
  });
});
