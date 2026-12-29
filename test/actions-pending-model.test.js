// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/actions-pending-model.ts: why a job waits, the columns of a row and how long it has waited.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { COLUMNS, DEFAULT_COLUMNS, REASONS, reasonInfo, toggleColumn, waitedFor } = require('../shared/src/actions-pending-model.ts');

test('a reason is said in words, and one this version does not know by its own key', () => {
  assert.deepEqual(reasonInfo('runners_offline'), { text: 'Runners offline', bucket: 'failure', hint: 'Runners with its labels exist, none is online.', stuck: true });
  assert.equal(reasonInfo('no_runner').stuck, true);
  assert.equal(reasonInfo('waiting_approval').bucket, 'waiting');
  assert.deepEqual(reasonInfo('a_new_one'), { text: 'a_new_one', bucket: 'neutral', hint: '', stuck: false });
  assert.deepEqual(
    Object.keys(REASONS).filter((reason) => reasonInfo(reason).stuck),
    ['runners_offline', 'no_runner'],
  );
});

test('the columns shown at first are those marked so, in the order of the table', () => {
  assert.deepEqual(DEFAULT_COLUMNS, ['waiting', 'reason', 'workflow', 'job', 'branch', 'event', 'actor', 'labels', 'link']);
  assert.deepEqual(
    COLUMNS.filter((column) => !column.shown).map((column) => column.label),
    ['State', 'Title', 'Repository', 'Owner'],
  );
});

test('a column is hidden, shown again in its place, and the last one stays', () => {
  assert.deepEqual(toggleColumn(['waiting', 'job'], 'job'), ['waiting']);
  assert.deepEqual(toggleColumn(['waiting', 'link'], 'state'), ['waiting', 'state', 'link']);
  assert.deepEqual(toggleColumn(['waiting'], 'waiting'), ['waiting']);
});

test('how long a job has waited, in the largest units that say it', () => {
  const since = '2026-01-01T00:00:00.000Z';
  const after = (seconds) => Date.parse(since) + seconds * 1000;
  assert.equal(waitedFor(since, after(-30)), '0s');
  assert.equal(waitedFor(since, after(59)), '59s');
  assert.equal(waitedFor(since, after(60)), '1m');
  assert.equal(waitedFor(since, after(59 * 60 + 59)), '59m');
  assert.equal(waitedFor(since, after(2 * 3600 + 3 * 60)), '2h 3m');
  assert.equal(waitedFor(since, after(25 * 3600)), '1d 1h');
});
