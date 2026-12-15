// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The TypeScript source of pinned-order, loaded as it is (the other tests run its classic copy).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { compareByRank, moveId, dropIndex } = require('../shared/src/pinned-order.ts');

const byTime = (a, b) => b.time - a.time;
const sortedIds = (items) => [...items].sort(compareByRank((i) => i.rank, byTime)).map((i) => i.id);

test('ranked items come first by rank, the others after them by the fallback', () => {
  const items = [
    { id: 'none', time: 1, rank: null },
    { id: 'second', time: 2, rank: 1 },
    { id: 'newer', time: 9, rank: undefined },
    { id: 'first', time: 3, rank: 0 },
  ];
  assert.deepEqual(sortedIds(items), ['first', 'second', 'newer', 'none']);
});

test('a rank that is not a finite number counts as no rank, and a tie falls back', () => {
  const items = [
    { id: 'nan', time: 1, rank: NaN },
    { id: 'inf', time: 5, rank: Infinity },
    { id: 'text', time: 3, rank: '0' },
    { id: 'a', time: 2, rank: 4 },
    { id: 'b', time: 7, rank: 4 },
  ];
  assert.deepEqual(sortedIds(items), ['b', 'a', 'inf', 'text', 'nan']);
});

test('moveId moves an id to an index counted in the current list, clamped to its ends', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.deepEqual(moveId(ids, 'a', 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveId(ids, 'd', 0), ['d', 'a', 'b', 'c']);
  assert.deepEqual(moveId(ids, 'b', 99), ['a', 'c', 'd', 'b']);
  assert.deepEqual(moveId(ids, 'c', -5), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids, ['a', 'b', 'c', 'd'], 'the given list is left as it was');
});

test('moveId gives back the same array when the id is missing or does not move', () => {
  const ids = ['a', 'b', 'c'];
  assert.equal(moveId(ids, 'zzz', 1), ids);
  assert.equal(moveId(ids, 'b', 1), ids);
  assert.equal(moveId(ids, 'b', 1.9), ids, 'a fraction is cut');
  assert.equal(moveId(ids, 'b', NaN), ids, 'no usable index leaves it where it is');
  assert.equal(moveId(ids, 'b', 'x'), ids);
  assert.deepEqual(moveId(ids, 'a', '2'), ['b', 'c', 'a'], 'a numeric text is read as a number');
});

test('dropIndex says where a dragged row lands, before or after its target', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.equal(dropIndex(ids, 'a', 'c', false), 1);
  assert.equal(dropIndex(ids, 'a', 'c', true), 2);
  assert.equal(dropIndex(ids, 'd', 'b', false), 1);
  assert.equal(dropIndex(ids, 'd', 'b', true), 2);
});

test('dropIndex is null when nothing moves', () => {
  const ids = ['a', 'b', 'c'];
  assert.equal(dropIndex(ids, 'a', 'a', true), null, 'dropped on itself');
  assert.equal(dropIndex(ids, 'x', 'a', false), null, 'unknown dragged id');
  assert.equal(dropIndex(ids, 'a', 'x', false), null, 'unknown target id');
  assert.equal(dropIndex(ids, 'a', 'b', false), null, 'just before the next one it already is first');
  assert.equal(dropIndex(ids, 'b', 'a', true), null, 'just after the previous one it already is there');
});
