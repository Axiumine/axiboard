// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The year's map, the last 30 days and the totals of the Stats view, at 80 columns and wider.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardLines, monthLines } from '../../../src/views/usage/activity';
import { VIEWS } from '../../../src/views/usage/index';
import { show } from '../../support/work';

const today = new Date().toISOString().slice(0, 10);
const STATS = {
  totalSessions: 3,
  totalMessages: 40,
  lastComputedDate: today,
  dailyActivity: [{ date: today, messageCount: 12, toolCallCount: 5 }],
  dailyModelTokens: [{ date: today, tokensByModel: { 'claude-opus-4-20250514': 2_500_000 } }],
  modelUsage: { 'claude-opus-4-20250514': { inputTokens: 1_500_000, outputTokens: 1_000_000 } },
};
const ANSWERS = {
  'get-claude-accounts': { accounts: [], current: 'default', pending: false },
  'get-usage': { limits: [], planType: 'max', resetCredits: 2 },
  'get-codex-usage': { limits: [{ label: 'Week', percent: 5 }], planType: 'plus', credits: { balance: '3' } },
  'get-stats': STATS,
};

test('the year, the last 30 days, the totals and the facts of the account', async () => {
  for (const width of [130, 60]) {
    const view = await show(VIEWS, {}, ANSWERS, { width, height: 70 });
    const frame = await view.frame();
    for (const words of ['Mon', 'Less · ░ ▒ ▓ █ More', 'Last 30 days', 'Tokens per day, 2.5M at most', 'Messages per day, 12 at most · 5 tool calls in all', 'Total Sessions: 3', 'Current Streak: 1d', 'Longest Streak: 1d', 'opus-4 tokens: 2.5M', 'Data sourced from Claude’s stats cache', 'Plan: plus', 'Credits: 3']) {
      assert.ok(frame.includes(words), words);
    }
    assert.match(frame, /█/);
    // Where the numbers come from is under the limits.
    assert.ok(frame.indexOf('Credits: 3') < frame.indexOf('Data sourced'));
    await view.destroy();
  }
});

test('statistics that cannot be read again stay, with why', async () => {
  const view = await show(VIEWS, {}, { ...ANSWERS, 'refresh-stats': { stats: STATS, statsError: 'late' } }, { height: 70 });
  await view.press('r');
  assert.match(view.noticed(), /Stats refresh failed\. late Showing cached data\./);
  view.link.answer('refresh-stats', {});
  view.link.answer('get-stats', () => Promise.reject(new Error('gone')));
  await view.press('r');
  const frame = await view.frame();
  assert.match(frame, /Claude activity: gone/);
  assert.match(frame, /Last 30 days/);
  await view.destroy();
});

test('statistics with no models, dates or days', () => {
  assert.equal(cardLines({}).length, 2);
  assert.equal(cardLines(STATS).length, 3);
  const texts = monthLines({}, 40).map((line) => line.text);
  assert.ok(texts.includes('  Tokens per day, 0 at most'));
});

test('with no date of the last count, it says unknown', async () => {
  const view = await show(VIEWS, {}, { ...ANSWERS, 'get-stats': {} }, { height: 70 });
  assert.match(await view.frame(), /last updated unknown/);
  await view.destroy();
});
