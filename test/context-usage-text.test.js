// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { contextLevel, contextShare, contextShort, contextText, contextTokens } = require('../shared/src/context-usage-text.ts');

test('a count of tokens is short, and never reads as a thousand thousands', () => {
  const written = [0, 950, 1000, 1540, 9999, 10_000, 142_345, 999_499, 999_500, 1_240_000].map(contextTokens);
  assert.deepEqual(written, ['0', '950', '1k', '1.5k', '10k', '10k', '142k', '999k', '1M', '1.2M']);
});

test('where there is no room the count says what it counts', () => {
  assert.equal(contextShort({ tokens: 142_000, window: null }), '142k ctx');
  assert.equal(contextShort({ tokens: 142_000, window: 258_000 }), '55% ctx');
});

test('without the size of the window only the number is said: no share is guessed', () => {
  assert.equal(contextShare({ tokens: 142_000, window: null }), null);
  assert.equal(contextText({ tokens: 142_000, window: null }), 'Context: 142k tokens');
  assert.equal(contextText({ tokens: 142_000, window: 0 }), 'Context: 142k tokens');
});

test('with the size of the window the share is said, never over 100%', () => {
  assert.equal(contextText({ tokens: 142_000, window: 258_000 }), 'Context: 142k of 258k tokens (55%)');
  assert.equal(contextShare({ tokens: 300_000, window: 258_000 }), 100);
});

test('it warns from 75% and again from 90%', () => {
  assert.deepEqual([0, 74, 75, 89, 90, 100].map(contextLevel), ['ok', 'ok', 'warn', 'warn', 'full', 'full']);
});
