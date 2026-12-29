// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { queueGroups, sinceText } = require('../shared/src/merge-queue-model.ts');

const item = (id, state, extra = {}) => ({ id, title: id, state, sender: null, sessionId: null, since: null, blockedBy: null, failure: null, ...extra });

test('groups the entries by where they are, the last landed first', () => {
  const failure = { reason: 'conflict', summary: '', gate: null, failedTest: null, files: [], hasLog: false, retry: true };
  const groups = queueGroups([item('a', 'landed'), item('b', 'queued'), item('c', 'rejected', { failure }), item('d', 'verifying'), item('e', 'landed'), item('f', 'rejected')]);
  assert.deepEqual(Object.fromEntries(Object.entries(groups).map(([name, list]) => [name, list.map((one) => one.id)])), { rejected: ['c'], verifying: ['d'], queued: ['b'], landed: ['e', 'a'] });
});

test('says since when an entry is in its state, or nothing', () => {
  const now = Date.parse('2026-05-01T10:00:00Z');
  assert.equal(sinceText(item('a', 'queued'), now), '');
  assert.match(sinceText(item('a', 'queued', { since: now - 180_000 }), now), /3/);
});
