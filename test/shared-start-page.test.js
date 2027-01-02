// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/start-page.ts: the sessions the start page offers, and their words.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { startSays, startAction, latestFirst } = require('../shared/src/start-page.ts');

test('what each state says and offers', () => {
  const states = ['attention', 'ready', 'busy', 'awaiting', 'open', 'closed'];
  assert.deepEqual(
    states.map((state) => [startSays(state, 'now'), startAction(state, false)]),
    [
      ['waits for your answer', 'Answer'],
      ['finished now', 'Read'],
      ['working', 'Open'],
      ['awaiting', 'Open'],
      ['open, now', 'Open'],
      ['closed, now', 'Resume'],
    ],
  );
  assert.equal(startAction('closed', true), 'Open');
});

test('those that wait come first, then the latest, four in all', () => {
  const times = [1, 5, 3, 2, 4];
  assert.deepEqual(
    latestFirst(
      times,
      (time) => time === 1,
      (time) => time,
    ),
    [1, 5, 4, 3],
  );
});
