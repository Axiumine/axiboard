// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of the status bar: the running ones out of all of them, and the words that say so.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sessionCounts } = require('../shared/src/status-counts.ts');

test('the running sessions out of all of them, the archived ones among them, and what each number is', () => {
  const sessions = [{ archived: 0 }, { archived: 1 }, { archived: true }, {}];
  assert.deepEqual(sessionCounts(2, sessions), { text: '2/4 sessions', title: '2 running out of 4 sessions: 2 active, 2 archived' });
});

test('one session, and none', () => {
  assert.deepEqual(sessionCounts(1, [{}]), { text: '1/1 session', title: '1 running out of 1 session: 1 active, 0 archived' });
  assert.equal(sessionCounts(0, []).text, '0/0 sessions');
});
