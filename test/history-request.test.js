// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { HISTORY_PERIODS, dayEnd, dayStart, rangeReversed, requestOf, sectionsOf } = require('../shared/src/history-request.ts');

const ALL = { index: true, cost: true, view: true, review: true };
const choice = (over = {}) => ({ ticked: new Set(['prd', 'signals']), period: 'all', from: '', to: '', ...over });

test('the ticked parts that can be had, in the order of the history', () => {
  assert.deepEqual(sectionsOf(choice(), ALL), ['prd', 'signals']);
  assert.deepEqual(sectionsOf(choice(), { ...ALL, review: false }), ['prd']);
});

test('a day starts at its midnight, and ends at the next', () => {
  assert.equal(dayStart('2026-12-18'), new Date(2026, 11, 18).toISOString());
  assert.equal(dayEnd('2026-12-18'), new Date(2026, 11, 19).toISOString());
  assert.equal(dayStart(''), undefined);
});

test('the period makes the start and the end', () => {
  assert.deepEqual(requestOf(choice(), ALL), { sections: ['prd', 'signals'] });
  assert.match(requestOf(choice({ period: 'week' }), ALL).since, /^\d{4}-/);
  assert.match(requestOf(choice({ period: 'month' }), ALL).since, /^\d{4}-/);
  const range = requestOf(choice({ period: 'range', from: '2026-12-01', to: '2026-12-10' }), ALL);
  assert.deepEqual([range.since, range.until], [new Date(2026, 11, 1).toISOString(), new Date(2026, 11, 11).toISOString()]);
  assert.deepEqual(requestOf(choice({ period: 'range' }), ALL), { sections: ['prd', 'signals'] });
  assert.equal(rangeReversed('2026-12-02', '2026-12-01'), true);
  assert.equal(rangeReversed('', '2026-12-01'), false);
  assert.deepEqual(
    HISTORY_PERIODS.map((one) => one.period),
    ['all', 'week', 'month', 'range'],
  );
});
