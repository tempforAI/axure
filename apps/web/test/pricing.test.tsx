import { describe, expect, it, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { PLANS, priceFor, yearlySavingPercent } from '@prototyle/api';
import { Pricing, priceDisplay } from '../src/pages/Pricing';
import { registerMessages, setLocale } from '@prototyle/editor/i18n';
import { WEB_ZH_CN } from '../src/i18n-zh';
import { byText, click, render, typeInto, useOffline, ROUTER_FUTURE } from './util';

describe('price calculations', () => {
  it('uses the plan catalogue for single-price plans', () => {
    expect(priceDisplay('free', 'month', 'usd', 1)).toEqual({ total: '$0', unit: '$0', perMonth: null });
    expect(priceDisplay('pro', 'month', 'usd', 1)).toEqual({ total: '$6', unit: '$6', perMonth: null });
    expect(priceDisplay('pro', 'year', 'usd', 1)).toEqual({ total: '$60', unit: '$60', perMonth: '$5' });
    expect(priceDisplay('pro', 'month', 'cny', 1).total).toBe('¥39');
    expect(priceDisplay('pro', 'year', 'cny', 1).total).toBe('¥390');
  });

  it('multiplies Team prices by seats and honours the seat minimum', () => {
    expect(priceDisplay('team', 'year', 'usd', 5)).toEqual({ total: '$500', unit: '$100', perMonth: '$8.33' });
    expect(priceDisplay('team', 'month', 'usd', 5).total).toBe('$50');
    // Below the minimum, the minimum seat count is billed.
    expect(priceFor('team', 'month', 'usd', 1)).toBe(PLANS.team.prices!.usd.month * PLANS.team.minSeats);
    expect(priceDisplay('team', 'month', 'cny', 3).total).toBe('¥207');
  });

  it('shows Enterprise as custom pricing', () => {
    expect(priceDisplay('enterprise', 'year', 'usd', 50)).toEqual({ total: null, unit: null, perMonth: null });
  });

  it('computes the yearly saving', () => {
    expect(yearlySavingPercent('pro', 'usd')).toBe(17);
    expect(yearlySavingPercent('free', 'usd')).toBe(0);
  });
});

describe('<Pricing />', () => {
  beforeEach(() => {
    useOffline();
    setLocale('en');
  });

  it('renders the plans and reacts to the interval, currency and seat controls', async () => {
    const { container, unmount } = await render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <Pricing />
      </MemoryRouter>,
    );
    const price = (id: string) => container.querySelector(`[data-testid="price-${id}"]`)?.textContent;
    const teamTotal = () => container.querySelector('[data-testid="team-total"]')?.textContent;

    // Defaults: yearly billing in USD (English locale), 5 Team seats.
    expect(container.querySelectorAll('.pw-plan')).toHaveLength(4);
    expect(price('pro')).toBe('$60');
    expect(price('team')).toBe('$100');
    expect(teamTotal()).toContain('$500');
    expect(byText(container, 'Custom')).not.toBeNull();
    expect(container.textContent).toContain('Save 17%');

    await click(byText(container, 'Monthly', 'button'));
    expect(price('pro')).toBe('$6');
    expect(teamTotal()).toContain('$50');

    await click(container.querySelector('button[aria-label="More seats"]'));
    expect(teamTotal()).toContain('$60');

    await typeInto(container.querySelector('#team-seats'), '1');
    expect((container.querySelector('#team-seats') as HTMLInputElement).value).toBe('2');
    expect(teamTotal()).toContain('$20');
    expect((container.querySelector('button[aria-label="Fewer seats"]') as HTMLButtonElement).disabled).toBe(true);

    await click(byText(container, 'CNY ¥', 'button'));
    expect(price('pro')).toBe('¥39');
    expect(teamTotal()).toContain('¥138');
    unmount();
  });

  it('switches language with the rest of the app', async () => {
    registerMessages('zh-CN', WEB_ZH_CN);
    setLocale('zh-CN');
    const { container, unmount } = await render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <Pricing />
      </MemoryRouter>,
    );
    expect(container.textContent).toContain('套餐对比');
    expect(container.textContent).toContain('适合每个团队的简单定价');
    expect(container.textContent).not.toContain('Compare plans');
    unmount();
    setLocale('en');
  });
});
