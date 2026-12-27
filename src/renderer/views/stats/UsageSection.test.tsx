// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One rate-limit panel: the limits as bars, the notice of an error or a rate limit, the account facts and the refresh button.
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { accountFacts, rateLimitText, UsageSection, usageItems } from './UsageSection';
import type { Panel } from './StatsView';
import type { Usage } from './types';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

function panel(usage: Usage, refetch: () => Promise<Usage> = () => Promise.resolve({}), runtime: Panel['runtime'] = 'claude'): Panel {
  return { runtime, title: runtime === 'claude' ? 'Claude Rate Limits' : 'Codex Rate Limits', usage, refetch, version: 0 };
}

describe('usageItems', () => {
  test('the limits of the answer, as they are', () => {
    expect(
      usageItems({
        limits: [
          { label: 'A', percent: 5, reset: 'soon' },
          { label: 'B', percent: null },
        ],
      }),
    ).toEqual([
      { label: 'A', pct: 5, reset: 'soon' },
      { label: 'B', pct: null, reset: undefined },
    ]);
  });

  test('an older answer is the four flat keys, and an empty list of limits is an older answer too', () => {
    const flat = { session: 10, sessionReset: 'r1', weekAll: 20, weekAllReset: 'r2', weekSonnet: 30, weekSonnetReset: 'r3', weekOpus: 40, weekOpusReset: 'r4' };
    const expected = [
      { label: 'Current session', pct: 10, reset: 'r1' },
      { label: 'Week (all models)', pct: 20, reset: 'r2' },
      { label: 'Week (Sonnet)', pct: 30, reset: 'r3' },
      { label: 'Week (Opus)', pct: 40, reset: 'r4' },
    ];
    expect(usageItems(flat)).toEqual(expected);
    expect(usageItems({ ...flat, limits: [] })).toEqual(expected);
  });
});

describe('accountFacts', () => {
  test('the plan, the credit balance and the resets, each when there is something to say', () => {
    expect(accountFacts({})).toEqual([]);
    expect(accountFacts({ planType: 'plus', credits: { unlimited: false, balance: '12.50' }, resetCredits: 2 })).toEqual(['Plan: plus', 'Credits: 12.50', '2 limit resets available']);
    expect(accountFacts({ resetCredits: 1 })).toEqual(['1 limit reset available']);
  });

  test('unlimited, zero or unknown credits are not worth a line', () => {
    expect(accountFacts({ credits: { unlimited: true, balance: '5' } })).toEqual([]);
    expect(accountFacts({ credits: { balance: '0' } })).toEqual([]);
    expect(accountFacts({ credits: { balance: null } })).toEqual([]);
    expect(accountFacts({ credits: {} })).toEqual([]);
  });
});

describe('rateLimitText', () => {
  test('a rate limit says when to try again, in minutes, rounded up', () => {
    expect(rateLimitText({ _rateLimited: true, retryAfterSeconds: 90 })).toBe('Usage API rate limited. Try again in ~2 mins.');
    expect(rateLimitText({ _rateLimited: true, retryAfterSeconds: 30 })).toBe('Usage API rate limited. Try again in ~1 min.');
  });

  test('a rate limit with no wait, an error with its message, and an error without one', () => {
    expect(rateLimitText({ _rateLimited: true })).toBe('Usage API rate limited. Try again later.');
    expect(rateLimitText({ _error: true, message: 'Codex is signed out.' })).toBe('Codex is signed out.');
    expect(rateLimitText({ _error: true })).toBe('Could not fetch usage data.');
  });
});

describe('UsageSection', () => {
  test('a rate limited or failed panel shows its notice and no bars', () => {
    const { container } = render(<UsageSection panel={panel({ _rateLimited: true, retryAfterSeconds: 90 })} onFresh={vi.fn()} />);
    expect(container.querySelector('.usage-rate-limited')?.textContent).toBe('Usage API rate limited. Try again in ~2 mins.');
    expect(container.querySelector('.usage-grid')).toBeNull();
    expect(container.querySelector('.usage-container-claude')).not.toBeNull();
    const failed = render(<UsageSection panel={panel({ _error: true }, undefined, 'codex')} onFresh={vi.fn()} />);
    expect(failed.container.querySelector('.usage-container-codex .usage-rate-limited')?.textContent).toBe('Could not fetch usage data.');
  });

  test('each limit is a card with its percentage, a bar kept between 1% and 100%, and its reset', () => {
    const usage: Usage = {
      limits: [
        { label: 'Zero', percent: 0 },
        { label: 'High', percent: 81, reset: 'Mon 9:00' },
        { label: 'Over', percent: 150 },
        { label: 'None', percent: null },
        { label: 'Missing', percent: undefined },
        { label: 'Low', percent: 12 },
      ],
    };
    const { container } = render(<UsageSection panel={panel(usage)} onFresh={vi.fn()} />);
    const cards = [...container.querySelectorAll('.usage-card')];
    expect(cards.map((card) => card.querySelector('.usage-card-label')?.textContent)).toEqual(['Zero', 'High', 'Over', 'Low']);
    const fill = (card: Element | undefined) => card?.querySelector<HTMLElement>('.usage-fill');
    expect(fill(cards[0])?.style.width).toBe('1%');
    expect(fill(cards[1])?.className).toBe('usage-fill usage-fill-high');
    expect(fill(cards[1])?.style.width).toBe('81%');
    expect(cards[1]?.querySelector('.usage-card-reset')?.textContent).toBe('Resets Mon 9:00');
    expect(fill(cards[2])?.style.width).toBe('100%');
    expect(fill(cards[3])?.className).toBe('usage-fill');
    expect(cards[3]?.querySelector('.usage-card-reset')).toBeNull();
    expect(cards[3]?.querySelector('.usage-card-pct')?.textContent).toBe('12%');
  });

  test('the account facts are one line under the bars, and no line when there are none', () => {
    const { container, rerender } = render(<UsageSection panel={panel({ limits: [{ label: 'A', percent: 1 }], planType: 'pro', resetCredits: 1 })} onFresh={vi.fn()} />);
    expect(container.querySelector('.usage-account-facts')?.textContent).toBe('Plan: pro · 1 limit reset available');
    rerender(<UsageSection panel={panel({ limits: [{ label: 'A', percent: 1 }] })} onFresh={vi.fn()} />);
    expect(container.querySelector('.usage-account-facts')).toBeNull();
  });

  test('the refresh button asks again and hands over what came back, while it spins', async () => {
    let finish: (usage: Usage) => void = () => {};
    const refetch = vi.fn(
      () =>
        new Promise<Usage>((done) => {
          finish = done;
        }),
    );
    const onFresh = vi.fn();
    const current = panel({ limits: [{ label: 'A', percent: 1 }] }, refetch);
    const { container } = render(<UsageSection panel={current} onFresh={onFresh} />);
    const button = container.querySelector<HTMLButtonElement>('.usage-refresh-btn');
    expect(button?.className).toBe('usage-refresh-btn');
    fireEvent.click(must(button));
    expect(button?.className).toBe('usage-refresh-btn usage-refresh-spinning');
    expect(button?.disabled).toBe(true);
    await act(async () => {
      finish({ limits: [{ label: 'A', percent: 2 }] });
      await Promise.resolve();
    });
    expect(onFresh).toHaveBeenCalledWith(current, { limits: [{ label: 'A', percent: 2 }] });
    expect(button?.disabled).toBe(false);
  });

  test('an empty answer or a failure leaves the panel as it is', async () => {
    const onFresh = vi.fn();
    for (const refetch of [() => Promise.resolve({}), () => Promise.resolve(unchecked<Usage>(null)), () => Promise.reject(new Error('offline'))]) {
      const { container, unmount } = render(<UsageSection panel={panel({ limits: [{ label: 'A', percent: 1 }] }, refetch)} onFresh={onFresh} />);
      const button = container.querySelector<HTMLButtonElement>('.usage-refresh-btn');
      await act(async () => {
        fireEvent.click(must(button));
        await Promise.resolve();
      });
      expect(button?.disabled).toBe(false);
      unmount();
    }
    expect(onFresh).not.toHaveBeenCalled();
  });
});
