// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The charts of the Stats view: what each reads from the stats, in both shapes of the daily activity.
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { calculateStreak, DailyBarChart, dailyCounts, Heatmap, StatsNotice, StatsSummary } from './StatsCharts';
import type { Stats } from './types';
import { unchecked } from '../../../../testing/stand-in';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);
const dateOf = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString().slice(0, 10);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('dailyCounts', () => {
  test('a list of days gives the message count of each, 0 for a day without one', () => {
    const stats: Stats = { dailyActivity: [{ date: '2026-01-01', messageCount: 5 }, { date: '2025-12-31' }] };
    expect(dailyCounts(stats)).toEqual({ '2026-01-01': 5, '2025-12-31': 0 });
  });

  test('a map of days takes a number, or the first of messageCount, messages and count', () => {
    const stats: Stats = {
      dailyActivity: {
        a: 7,
        b: { messageCount: 3, messages: 9 },
        c: { messages: 4, count: 8 },
        d: { count: 2 },
        e: {},
        f: null,
      },
    };
    expect(dailyCounts(stats)).toEqual({ a: 7, b: 3, c: 4, d: 2, e: 0, f: 0 });
  });

  test('no daily activity gives no days', () => {
    expect(dailyCounts({})).toEqual({});
  });
});

describe('Heatmap', () => {
  const levels = (container: HTMLElement) => [...container.querySelectorAll('.heatmap-grid .heatmap-cell')].map((cell) => /heatmap-level-(\d)/.exec(cell.className)?.[1]);

  test('a year of days ending today, a legend and the month labels', () => {
    const { container } = render(<Heatmap counts={{}} />);
    const cells = [...container.querySelectorAll('.heatmap-grid .heatmap-cell')];
    expect(cells).toHaveLength(52 * 7 + 4 + 1);
    expect(cells.at(-1)?.getAttribute('title')).toBe('Jan 1, 2026: No activity');
    expect(new Set(levels(container))).toEqual(new Set(['0']));
    expect([...container.querySelectorAll('.heatmap-month-label')].map((label) => label.textContent)).toContain('Jan');
    expect(container.querySelectorAll('.heatmap-day-label')).toHaveLength(7);
    expect(container.querySelectorAll('.heatmap-legend-cell')).toHaveLength(5);
  });

  test('a month with one week in sight has no name, which would lie over the next one', () => {
    const names = () => [...render(<Heatmap counts={{}} />).container.querySelectorAll('.heatmap-month-label')].map((label) => label.textContent);
    expect(names().slice(0, 2)).toEqual(['Jan', 'Feb']);
    vi.setSystemTime(Date.UTC(2026, 5, 15, 12));
    expect(names().slice(0, 2)).toEqual(['Jun', 'Jul']);
  });

  test('the days are coloured by quartile of the days with activity', () => {
    const counts: Record<string, number> = {};
    [1, 2, 3, 4, 5, 6, 7, 8].forEach((count, i) => {
      counts[dateOf(i)] = count;
    });
    counts[dateOf(40)] = 0;
    const { container } = render(<Heatmap counts={counts} />);
    const last8 = levels(container).slice(-8).reverse();
    expect(last8).toEqual(['1', '1', '1', '2', '2', '3', '3', '4']);
    const cells = [...container.querySelectorAll('.heatmap-grid .heatmap-cell')];
    expect(cells.at(-1)?.getAttribute('title')).toBe('Jan 1, 2026: 1 messages');
  });

  test('four days with activity split at the second, third and fourth', () => {
    const { container } = render(<Heatmap counts={{ [dateOf(0)]: 1, [dateOf(1)]: 2, [dateOf(2)]: 3, [dateOf(3)]: 4 }} />);
    expect(levels(container).slice(-4).reverse()).toEqual(['1', '1', '2', '3']);
  });
});

describe('DailyBarChart', () => {
  test('30 days with the tokens and the messages of each, the bars scaled to the busiest day', () => {
    const stats: Stats = {
      dailyModelTokens: [{ date: dateOf(0), tokensByModel: { a: 500, b: 500 } }, { date: dateOf(1), tokensByModel: { a: 250 } }, { date: dateOf(2) }],
      dailyActivity: [{ date: dateOf(0), messageCount: 10, toolCallCount: 4 }, { date: dateOf(3), messageCount: 1 }, { date: dateOf(4) }],
    };
    const { container } = render(<DailyBarChart stats={stats} />);
    const cols = [...container.querySelectorAll<HTMLElement>('.daily-chart-col')];
    expect(cols).toHaveLength(30);
    const today = cols.at(29);
    expect(today?.title).toBe('Jan 1\n1.0K tokens\n10 messages\n4 tool calls');
    expect(today?.querySelector<HTMLElement>('.daily-chart-bar')?.style.height).toBe('100%');
    expect(today?.querySelector<HTMLElement>('.daily-chart-bar-msgs')?.style.height).toBe('100%');
    expect(today?.querySelector('.daily-chart-label')?.textContent).toBe('1');
    expect(cols.at(28)?.title).toBe('Dec 31\n250 tokens\n0 messages\n0 tool calls');
    expect(cols.at(28)?.querySelector<HTMLElement>('.daily-chart-bar')?.style.height).toBe('25%');
    expect(cols.at(26)?.querySelector<HTMLElement>('.daily-chart-bar-msgs')?.style.height).toBe('10%');
    expect(cols.at(0)?.querySelector<HTMLElement>('.daily-chart-bar')?.style.height).toBe('0%');
  });

  test('a tiny day still gets a visible bar', () => {
    const stats: Stats = {
      dailyModelTokens: [
        { date: dateOf(0), tokensByModel: { a: 1_000_000 } },
        { date: dateOf(1), tokensByModel: { a: 1 } },
      ],
    };
    const { container } = render(<DailyBarChart stats={stats} />);
    const cols = [...container.querySelectorAll<HTMLElement>('.daily-chart-col')];
    expect(cols[29]?.title).toContain('1.0M tokens');
    expect(cols.at(28)?.querySelector<HTMLElement>('.daily-chart-bar')?.style.height).toBe('3%');
  });

  test('stats without a daily list, or with a map of days or tokens that are not a list, draw an empty chart', () => {
    for (const stats of [{}, { dailyActivity: { [dateOf(0)]: 5 } }, { dailyModelTokens: unchecked<NonNullable<Stats['dailyModelTokens']>>({ [dateOf(0)]: 5 }) }] satisfies Stats[]) {
      const { container, unmount } = render(<DailyBarChart stats={stats} />);
      expect(container.querySelectorAll('.daily-chart-col')).toHaveLength(30);
      expect(container.querySelector('.daily-chart-col:last-child')?.getAttribute('title')).toBe('Jan 1\n0 tokens\n0 messages\n0 tool calls');
      unmount();
    }
  });
});

describe('calculateStreak', () => {
  const days = (...ago: number[]) => Object.fromEntries(ago.map((n) => [dateOf(n), 3]));

  test('no activity, no streak', () => {
    expect(calculateStreak({})).toEqual({ current: 0, longest: 0 });
  });

  test('the current streak ends today, the longest is the best one in the year', () => {
    expect(calculateStreak(days(0, 1, 2, 10, 11, 12, 13, 14))).toEqual({ current: 3, longest: 5 });
  });

  test('a streak that ended yesterday still counts as the current one', () => {
    expect(calculateStreak(days(1, 2))).toEqual({ current: 2, longest: 2 });
  });

  test('a streak that runs back past the year is cut at 365 days', () => {
    const all = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [dateOf(i), 1]));
    expect(calculateStreak(all)).toEqual({ current: 365, longest: 365 });
  });

  test('an old streak with a gap before today is the longest but not the current', () => {
    expect(calculateStreak(days(5, 6, 7, 8))).toEqual({ current: 4, longest: 4 });
  });
});

describe('StatsSummary', () => {
  const cards = (container: HTMLElement) => [...container.querySelectorAll('.stat-card')].map((card) => [card.querySelector('.stat-card-label')?.textContent, card.querySelector('.stat-card-value')?.textContent]);

  test('sessions, messages, streaks and the tokens of each model', () => {
    const stats: Stats = {
      totalSessions: 1234,
      totalMessages: 5000,
      modelUsage: {
        'claude-opus-4-20250514': { inputTokens: 2_000_000_000, outputTokens: 500_000_000 },
        'claude-sonnet-4-5': { inputTokens: 1_500_000, outputTokens: 500_000 },
        'claude-haiku-4': { inputTokens: 1200, outputTokens: 300 },
        'gpt-x': { inputTokens: 12 },
        'empty-model': null,
      },
    };
    const { container } = render(<StatsSummary stats={stats} dailyMap={{ [dateOf(0)]: 10, [dateOf(1)]: 20, [dateOf(3)]: 5 }} />);
    expect(cards(container)).toEqual([
      ['Total Sessions', '1,234'],
      ['Total Messages', '5,000'],
      ['Current Streak', '2d'],
      ['Longest Streak', '2d'],
      ['opus-4 tokens', '2.5B'],
      ['sonnet-4-5 tokens', '2.0M'],
      ['haiku-4 tokens', '1.5K'],
      ['gpt-x tokens', '12'],
      ['empty-model tokens', '0'],
    ]);
  });

  test('the messages of the days count when the total of the stats is smaller, sessions fall back to the days', () => {
    const { container } = render(<StatsSummary stats={{ totalMessages: 5 }} dailyMap={{ [dateOf(0)]: 10, [dateOf(1)]: 20 }} />);
    expect(cards(container).slice(0, 2)).toEqual([
      ['Total Sessions', '2'],
      ['Total Messages', '30'],
    ]);
  });

  test('stats with nothing in them show zeros', () => {
    const { container } = render(<StatsSummary stats={{}} dailyMap={{}} />);
    expect(cards(container)).toEqual([
      ['Total Sessions', '0'],
      ['Total Messages', '0'],
      ['Current Streak', '0d'],
      ['Longest Streak', '0d'],
    ]);
  });
});

describe('StatsNotice', () => {
  test('says when the cache was computed, or that it is not known', () => {
    const { container, rerender } = render(<StatsNotice stats={{ lastComputedDate: '2025-12-30' }} />);
    expect(container.textContent).toContain('last updated 2025-12-30');
    rerender(<StatsNotice stats={{}} />);
    expect(container.textContent).toContain('last updated unknown');
  });
});
