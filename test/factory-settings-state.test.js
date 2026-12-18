// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the engine keeps in a project's settings besides the user's choices (src/common/factory/settings.ts): the pause, the
// moment the user last looked and the count of failed jobs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { defaultFactorySettings, normalizeFactorySettings } = require(paths.file('src/common/factory/settings'));

const WHEN = '2026-12-18T10:00:00.000Z';

test('the pause, the last look and the count of failed jobs are kept when they are valid', () => {
  const settings = normalizeFactorySettings({ paused: true, seenAt: WHEN, failedInARow: 2 });
  assert.deepEqual([settings.paused, settings.seenAt, settings.failedInARow], [true, WHEN, 2]);
  assert.deepEqual(normalizeFactorySettings(settings), settings);
});

test('they are left out when they say nothing: not paused, never looked, no failed job', () => {
  for (const given of [{}, { paused: false, seenAt: 'yesterday', failedInARow: 0 }, { paused: 'yes', seenAt: 5, failedInARow: 'many' }, { failedInARow: -3 }]) {
    assert.deepEqual(normalizeFactorySettings(given), { ...defaultFactorySettings(), autonomy: 'assisted' }, JSON.stringify(given));
  }
});

test('the count of failed jobs is a whole number, and stays small', () => {
  assert.equal(normalizeFactorySettings({ failedInARow: 2.6 }).failedInARow, 3);
  assert.equal(normalizeFactorySettings({ failedInARow: 5000 }).failedInARow, 99);
});

test('the reason of a pause is kept while the project is paused, cut short, and only then', () => {
  assert.equal(normalizeFactorySettings({ paused: true, pausedWhy: 'Stop all was pressed.' }).pausedWhy, 'Stop all was pressed.');
  assert.equal(normalizeFactorySettings({ paused: true, pausedWhy: 'x'.repeat(500) }).pausedWhy?.length, 200);
  for (const given of [{ pausedWhy: 'why' }, { paused: true, pausedWhy: 5 }, { paused: true, pausedWhy: '  ' }]) {
    assert.equal('pausedWhy' in normalizeFactorySettings(given), false, JSON.stringify(given));
  }
});
