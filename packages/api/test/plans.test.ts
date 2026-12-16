import { describe, expect, it } from 'vitest';
import { ApiClient, memoryTokenStore, planHas, priceFor, yearlySavingPercent, formatPrice } from '../src';

describe('plans', () => {
  it('prices plans', () => {
    expect(priceFor('pro', 'month', 'usd')).toBe(600);
    expect(priceFor('team', 'year', 'cny', 5)).toBe(69000 * 5);
    expect(priceFor('team', 'month', 'usd', 1)).toBe(2000); // min 2 seats
    expect(priceFor('enterprise', 'month', 'usd')).toBeNull();
    expect(yearlySavingPercent('pro', 'usd')).toBe(17);
    expect(formatPrice(3900, 'cny')).toContain('39');
    expect(planHas('free', 'noWatermark')).toBe(false);
    expect(planHas('team', 'connectors')).toBe(true);
    expect(planHas('enterprise', 'sso')).toBe(true);
  });
});

describe('client', () => {
  it('refreshes once on 401 and retries', async () => {
    let calls = 0;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls++;
      if (url.endsWith('/auth/refresh')) return new Response(JSON.stringify({ accessToken: 'new', refreshToken: 'r2', expiresIn: 900 }), { status: 200 });
      const auth = (init?.headers as Record<string, string>)?.authorization;
      if (auth === 'Bearer old') return new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'expired' } }), { status: 401 });
      return new Response(JSON.stringify({ id: 'u1' }), { status: 200 });
    }) as unknown as typeof fetch;
    const api = new ApiClient({ baseUrl: 'http://x', tokens: memoryTokenStore({ accessToken: 'old', refreshToken: 'r1', expiresIn: 1 }), fetch: fetchImpl });
    const me = await api.me();
    expect(me.id).toBe('u1');
    expect(api.tokens.get()?.accessToken).toBe('new');
    expect(calls).toBe(3);
  });
  it('throws ApiError with code', async () => {
    const api = new ApiClient({ baseUrl: 'http://x', fetch: (async () => new Response(JSON.stringify({ error: { code: 'not_found', message: 'nope' } }), { status: 404 })) as unknown as typeof fetch });
    await expect(api.workspaces()).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });
});
