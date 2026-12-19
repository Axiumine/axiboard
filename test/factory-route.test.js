// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { routeReviewers } = require(srcPaths.file('src/common/factory/route.ts'));

test('low and medium risk: one code reviewer on sonnet', () => {
  assert.deepEqual(routeReviewers('low', []), { code: 'sonnet' });
  assert.deepEqual(routeReviewers('medium', []), { code: 'sonnet' });
});

test('high risk: the code reviewer is opus', () => {
  assert.deepEqual(routeReviewers('high', []), { code: 'opus' });
});

test('a ui surface adds the ux and ui reviewers on sonnet', () => {
  assert.deepEqual(routeReviewers('medium', ['ui']), { code: 'sonnet', ux: 'sonnet', ui: 'sonnet' });
});

test('a security surface adds a security reviewer on opus', () => {
  assert.deepEqual(routeReviewers('low', ['security']), { code: 'sonnet', security: 'opus' });
});

test('both surfaces add all four, and nothing is haiku', () => {
  const all = routeReviewers('high', ['ui', 'security']);
  assert.deepEqual(all, { code: 'opus', security: 'opus', ux: 'sonnet', ui: 'sonnet' });
  for (const risk of ['low', 'medium', 'high']) {
    for (const surfaces of [[], ['ui'], ['security'], ['ui', 'security']]) {
      assert.ok(!Object.values(routeReviewers(risk, surfaces)).includes('haiku'));
    }
  }
});
