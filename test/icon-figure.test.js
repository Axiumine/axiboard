// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The number in the lower part of an icon (shared/src/icon-figure.ts), and the
// share of the memory the Task Manager's icon shows.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { FIGURE, figureShape, ramShare } = require(paths.file('shared/src/icon-figure'));

test('a short number leaves the icon at its sides, the same at both', () => {
  const one = figureShape('3');
  const two = figureShape('12');
  assert.equal(one.fitted, false);
  assert.equal(two.fitted, false);
  assert.ok(one.side > two.side && two.side > 0);
  assert.ok(one.side < 0.5);
});

test('a long one takes the whole width, squeezed to the box', () => {
  for (const text of ['1.11.0', '100%', '10/12', '1.11.0-test.1']) assert.deepEqual(figureShape(text), { fitted: true, side: 0 }, text);
});

test('one that just fits is not squeezed, and the icon gives way to all of it', () => {
  assert.deepEqual(figureShape('19%'), { fitted: false, side: 0 });
});

test('the number stays in the box', () => {
  assert.ok(FIGURE.baseline <= FIGURE.box);
  assert.ok(FIGURE.top < FIGURE.baseline - FIGURE.fontSize * 0.7);
});

test('the share of the memory Axiboard and its sessions use', () => {
  const GB = 1024 ** 3;
  assert.equal(ramShare({ totalMemBytes: 64 * GB, app: { rssBytes: 2 * GB }, owners: [{ kind: 'session', id: 'a', rssBytes: 10 * GB }] }), '19%');
  assert.equal(ramShare({ totalMemBytes: 64 * GB, axiboard: { rssBytes: GB, processCount: 3 }, owners: [] }), '1.6%');
  assert.equal(ramShare({ owners: [] }), '');
  assert.equal(ramShare(null), '');
});
