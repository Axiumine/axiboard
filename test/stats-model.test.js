// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { accountFacts, calculateStreak, dailyCounts, dailySeries, heatYear, shortCount, summaryCards } = require('../shared/src/stats-model.ts');

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(Date.UTC(2026, 0, 1, 15, 30));
const dateOf = (daysAgo) => new Date(NOW.getTime() - daysAgo * DAY).toISOString().slice(0, 10);
const days = (...ago) => Object.fromEntries(ago.map((n) => [dateOf(n), 3]));

test('messages per day, from either shape', () => {
  assert.deepEqual(dailyCounts({ dailyActivity: [{ date: 'a', messageCount: 5 }, { date: 'b' }] }), { a: 5, b: 0 });
  assert.deepEqual(dailyCounts({ dailyActivity: { a: 7, b: { messages: 4 }, c: { count: 2 }, d: null } }), { a: 7, b: 4, c: 2, d: 0 });
  assert.deepEqual(dailyCounts(null), {});
});

test('a year of days ending today, by quartile, with its months', () => {
  const counts = {};
  [1, 2, 3, 4, 5, 6, 7, 8].forEach((count, i) => {
    counts[dateOf(i)] = count;
  });
  const year = heatYear(counts, NOW);
  assert.equal(year.days.length, 52 * 7 + 4 + 1);
  assert.deepEqual(
    year.days
      .slice(-8)
      .toReversed()
      .map((day) => day.level),
    [1, 1, 1, 2, 2, 3, 3, 4],
  );
  assert.equal(year.days[0].level, 0);
  assert.ok(year.months.length > 10);
  assert.equal(heatYear({}).days.at(-1).level, 0);
});

test('the last 30 days with their tokens, messages and tool calls', () => {
  const series = dailySeries({ dailyModelTokens: [{ date: dateOf(0), tokensByModel: { a: 500, b: 500 } }, { date: dateOf(1) }], dailyActivity: [{ date: dateOf(0), messageCount: 10, toolCallCount: 4 }] }, NOW);
  assert.equal(series.days.length, 30);
  assert.deepEqual([series.tokenValues[29], series.msgValues[29], series.toolValues[29], series.maxTokens, series.maxMsgs], [1000, 10, 4, 1000, 10]);
  assert.deepEqual([dailySeries({}).maxTokens, dailySeries({ dailyActivity: { x: 1 } }).maxMsgs], [1, 1]);
});

test('streaks, the current one ending today or before', () => {
  assert.deepEqual(calculateStreak({}, NOW), { current: 0, longest: 0 });
  assert.deepEqual(calculateStreak(days(0, 1, 2, 10, 11, 12, 13, 14), NOW), { current: 3, longest: 5 });
  assert.deepEqual(calculateStreak(days(5, 6), NOW), { current: 2, longest: 2 });
  assert.deepEqual(calculateStreak({}), { current: 0, longest: 0 });
  assert.equal(calculateStreak(Object.fromEntries(Array.from({ length: 400 }, (_, i) => [dateOf(i), 1])), NOW).longest, 365);
});

test('the totals and the tokens of each model', () => {
  const cards = summaryCards({ totalSessions: 4, totalMessages: 5, modelUsage: { 'claude-opus-4-20250514': { inputTokens: 2e9, outputTokens: 5e8 }, x: { inputTokens: 1500 }, y: { outputTokens: 2e6 }, z: null } }, { a: 10 });
  assert.deepEqual(
    cards.map((card) => card.value),
    ['4', '10', '0d', '0d', '2.5B', '1.5K', '2.0M', '0'],
  );
  assert.equal(cards[4].label, 'opus-4 tokens');
  assert.deepEqual(
    summaryCards({}, {}).map((card) => card.value),
    ['0', '0', '0d', '0d'],
  );
});

test('short counts', () => {
  assert.deepEqual([shortCount(12), shortCount(1500), shortCount(2_500_000)], ['12', '1.5K', '2.5M']);
});

test('the plan, the credits and the resets, each when there is something to say', () => {
  assert.deepEqual(accountFacts({}), []);
  assert.deepEqual(accountFacts({ planType: 'plus', credits: { balance: '12.50' }, resetCredits: 2 }), ['Plan: plus', 'Credits: 12.50', '2 limit resets available']);
  assert.deepEqual(accountFacts({ resetCredits: 1, credits: { unlimited: true, balance: '5' } }), ['1 limit reset available']);
  assert.deepEqual(accountFacts({ credits: { balance: '0' } }), []);
  assert.deepEqual(accountFacts({ credits: { balance: null } }), []);
  assert.deepEqual(accountFacts({ credits: { balance: 3 } }), ['Credits: 3']);
  // What is not a word or a number is no fact to show.
  assert.deepEqual(accountFacts({ planType: {}, credits: { balance: {} }, resetCredits: '2' }), []);
});
