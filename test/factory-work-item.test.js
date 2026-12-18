// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require(srcPaths.file('src/common/factory/work-item.ts'));

test('workItemKey joins the source and the id', () => {
  assert.equal(W.workItemKey('plan', 'ph-1'), 'plan:ph-1');
  assert.equal(W.workItemKey('issue', '42'), 'issue:42');
});

test('parseWorkItemKey reads a key back, an id may hold a colon', () => {
  assert.deepEqual(W.parseWorkItemKey('todo:abc'), { source: 'todo', id: 'abc' });
  assert.deepEqual(W.parseWorkItemKey('plan:a:b'), { source: 'plan', id: 'a:b' });
  assert.deepEqual(W.parseWorkItemKey(W.workItemKey('issue', '7')), { source: 'issue', id: '7' });
});

test('parseWorkItemKey refuses what is not a key', () => {
  for (const key of ['', 'plan', 'plan:', ':x', 'other:1', 'issue-1']) assert.equal(W.parseWorkItemKey(key), null, key);
});

test('jobId pads the sequence and keeps four ascii words', () => {
  assert.equal(W.jobId(7, 'Add CSV export!'), '007-add-csv-export');
  assert.equal(W.jobId(12, 'Fix the broken calendar reminder scheduling'), '012-fix-the-broken-calendar');
  assert.equal(W.jobId(1234, 'One'), '1234-one');
});

test('jobId folds accents and drops symbols', () => {
  assert.equal(W.jobId(3, 'Più  città: «niño» --- Zoë'), '003-piu-citta-nino-zoe');
});

test('jobId of a title with no word is untitled', () => {
  assert.equal(W.jobId(5, '!!! ???'), '005-untitled');
  assert.equal(W.jobId(5, ''), '005-untitled');
});

test('jobId cuts a very long word, with no dash at the end', () => {
  assert.equal(W.jobId(1, 'a'.repeat(100)), `001-${'a'.repeat(40)}`);
  const cutAtDash = `${'a'.repeat(39)} bbb`;
  assert.equal(W.jobId(1, cutAtDash), `001-${'a'.repeat(39)}`);
});
