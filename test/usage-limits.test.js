// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/usage-limits.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { limitRows, recentActivity } = require(paths.file('shared/src/usage-limits'));

test('limits come as rows, from the list or the older flat keys, or say why not', () => {
  assert.deepStrictEqual(limitRows({ limits: [{ label: 'Current session', percent: 42, reset: 'in 2h', severity: 'normal' }] }), { rows: [{ label: 'Current session', percent: 42, reset: 'in 2h', warning: false }] });
  assert.deepStrictEqual(limitRows({ session: 10, sessionReset: 'in 1h', weekAll: 95 }), {
    rows: [
      { label: 'Current session', percent: 10, reset: 'in 1h', warning: false },
      { label: 'Week (all models)', percent: 95, reset: null, warning: true },
    ],
  });
  assert.deepStrictEqual(limitRows({ _error: true, message: 'Not signed in' }), { rows: [], note: 'Not signed in' });
  assert.deepStrictEqual(limitRows({ _rateLimited: true, retryAfterSeconds: 90 }), { rows: [], note: 'Asked too often; try again in 2 minutes.' });
  assert.deepStrictEqual(limitRows({}), { rows: [], note: 'Not used on this computer.' });
});
test('the last days of activity, with the days nothing happened', () => {
  const stats = {
    dailyActivity: [
      { date: '2026-10-30', messageCount: 12, sessionCount: 2 },
      { date: '2026-11-01', messageCount: 5, sessionCount: 1 },
    ],
  };
  assert.deepStrictEqual(recentActivity(stats, 3, '2026-11-01'), [
    { date: '2026-10-30', messages: 12, sessions: 2 },
    { date: '2026-10-31', messages: 0, sessions: 0 },
    { date: '2026-11-01', messages: 5, sessions: 1 },
  ]);
  assert.deepStrictEqual(recentActivity(null, 2, '2026-11-01'), [
    { date: '2026-10-31', messages: 0, sessions: 0 },
    { date: '2026-11-01', messages: 0, sessions: 0 },
  ]);
});

test('the rows say when they were read, when the computer tells it', () => {
  const usage = { limits: [{ label: 'Current session', percent: 42 }] };
  const { readAt, ...rest } = limitRows({ ...usage, readAt: new Date(2027, 0, 2, 14, 30).getTime() });
  assert.equal(readAt, '14:30');
  assert.deepStrictEqual(rest, limitRows(usage));
});

test('an answer that says little still reads', () => {
  assert.deepStrictEqual(limitRows({ _error: true }), { rows: [], note: 'Could not read the usage.' });
  assert.deepStrictEqual(limitRows({ _rateLimited: true }), { rows: [], note: 'Asked too often; try again in 1 minutes.' });
  assert.deepStrictEqual(limitRows({ limits: [{ percent: 91.7 }] }), { rows: [{ label: '', percent: 91, reset: null, warning: true }] });
});
