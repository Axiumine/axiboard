// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Words the desktop and the companion apps share: the sections of the activity's history, the copies of memory.md, and
// how often a skill was used.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const activity = require(srcPaths.file('shared/src/activity-text.ts'));
const catalog = require(srcPaths.file('shared/src/command-catalog-model.ts'));

test('a section of the history says what it needs when that is off', () => {
  const settings = (more = {}) => ({ index: true, review: true, ...more });
  assert.equal(activity.historyUnavailable('summary', null), null, 'nothing is known yet: everything is on');
  assert.equal(activity.historyUnavailable('prd', settings({ index: false })), null);
  assert.match(activity.historyUnavailable('summary', settings({ index: false })), /index of the actions/);
  assert.match(activity.historyUnavailable('signals', settings({ review: false })), /^Needs ".+", which is off\.$/);
  assert.equal(activity.historyUnavailable('signals', settings()), null);
  assert.equal(activity.historyUnavailable('sessions', settings()), null);
});

test('bringing back a copy of memory.md says what is lost, or that the file is not there', () => {
  assert.match(activity.restoreMemoryText(null, 1, 'today'), /^memory\.md is not there\. Bring back the copy of today \(1 line\)\?$/);
  assert.match(activity.restoreMemoryText(12, 10, 'today'), /^Replace memory\.md \(12 lines\) with the copy of today \(10 lines\)\?/);
});

test('how often a skill was used, and when last', () => {
  const now = Date.UTC(2026, 11, 23, 12);
  const ago = (ms) => catalog.usageText({ count: 2, lastUsedAt: now - ms }, now);
  assert.equal(catalog.usageText(undefined, now), 'Not tracked');
  assert.equal(catalog.usageText({ count: 0 }, now), 'Not used');
  assert.equal(catalog.usageText({ count: 1 }, now), 'Used 1 time');
  assert.equal(ago(5_000), 'Used 2 times · last just now');
  assert.equal(ago(60_000), 'Used 2 times · last 1 minute ago');
  assert.equal(ago(3 * 3_600_000), 'Used 2 times · last 3 hours ago');
  assert.equal(ago(24 * 3_600_000), 'Used 2 times · last 1 day ago');
});
