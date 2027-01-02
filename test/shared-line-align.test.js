// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/change-marks.ts, alignLines: which old line each new line of a change comes from.
const test = require('node:test');
const assert = require('node:assert/strict');
const { alignLines } = require('../shared/src/change-marks.ts');

test('equal lines stay together, then the most alike; the others are new', () => {
  assert.deepEqual(alignLines(['a', 'b', 'c'], ['a', 'b', 'c']), [0, 1, 2]);
  assert.deepEqual(alignLines(['a', 'b'], ['x', 'a', 'b']), [-1, 0, 1]);
  assert.deepEqual(alignLines(['foo bar'], ['something', 'foo baz']), [-1, 0]);
  assert.deepEqual(alignLines(['x'], ['y', 'z']), [0, -1]);
  assert.deepEqual(alignLines(['  '], ['\t']), [0]);
  assert.deepEqual(alignLines(['abcdef'], ['abcxyz']), [0]);
  assert.deepEqual(alignLines([], ['a']), [-1]);
  assert.deepEqual(alignLines(['a'], []), []);
  assert.deepEqual(alignLines(['one', 'two'], ['two']), [1]);
});

test('a very large change is paired in order', () => {
  const many = Array.from({ length: 300 }, (_, at) => `o${at}`);
  const fewer = Array.from({ length: 200 }, (_, at) => `n${at}`);
  assert.deepEqual(alignLines(many, fewer).slice(0, 3), [0, 1, 2]);
  assert.equal(alignLines(fewer, many).at(-1), -1);
});
