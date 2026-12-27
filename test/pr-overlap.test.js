// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The open pull requests that change the same files (src/common/pr-overlap.ts): two by two, and those of one of them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { overlapOf, overlapPairs } = require(paths.file('src/common/pr-overlap'));

const pull = (number, files, cut = false) => ({ number, title: `T${number}`, url: `u${number}`, files, cut });

test('every two that share a file, the lower number first, with how many they share', () => {
  const pairs = overlapPairs([pull(3, ['b', 'c', 'c']), pull(1, ['a', 'b', 'c']), pull(2, ['a', 'z']), pull(4, [])]);
  assert.deepEqual(
    pairs.map(({ first, second, files }) => [first.number, second.number, files]),
    [
      [1, 2, 1],
      [1, 3, 2],
    ],
  );
  assert.deepEqual(overlapPairs([]), []);
});

test('those that share a file with one, with the shared files alone, and whether something was not compared', () => {
  const own = { files: ['a', 'b'], cut: false };
  const others = [pull(2, ['b', 'x']), pull(3, ['y'])];
  assert.deepEqual(overlapOf(own, others, false), { ok: true, items: [{ number: 2, title: 'T2', url: 'u2', files: ['b'] }], incomplete: false });
  assert.deepEqual(
    [overlapOf(own, others, true), overlapOf({ ...own, cut: true }, others, false), overlapOf(own, [pull(3, ['y'], true)], false)].map(({ incomplete }) => incomplete),
    [true, true, true],
  );
});
