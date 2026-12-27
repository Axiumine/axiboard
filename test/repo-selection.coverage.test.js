// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs shared/src/repo-selection.ts itself (the other tests run its classic copy).
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeRepoSelection, selectOnlyRepo, toggleRepoInSelection, isMultiRepo, carryRepoSelection, mergeRepoLists, repoPagePlan } = require(srcPaths.file('shared/src/repo-selection.ts'));

test('normalizeRepoSelection drops unknown paths, keeps the project order and picks a primary', () => {
  assert.deepEqual(normalizeRepoSelection([], { primary: 'a', paths: ['a'] }), { primary: null, paths: [] });
  assert.deepEqual(normalizeRepoSelection(null), { primary: null, paths: [] });
  assert.deepEqual(normalizeRepoSelection(['a', 'b', 'c'], { primary: 'c', paths: ['b', 'zzz'] }), { primary: 'c', paths: ['b', 'c'] });
  assert.deepEqual(normalizeRepoSelection(['a', 'b'], { primary: 'zzz', paths: ['b'] }), { primary: 'b', paths: ['b'] });
  assert.deepEqual(normalizeRepoSelection(['a', 'b'], { primary: 'a', paths: ['b'] }), { primary: 'a', paths: ['a', 'b'] });
  assert.deepEqual(normalizeRepoSelection(['a', 'b'], { paths: ['b'] }), { primary: 'b', paths: ['b'] });
  assert.deepEqual(normalizeRepoSelection(['a', 'b']), { primary: 'a', paths: ['a'] }, 'no selection: the first repository');
  assert.deepEqual(normalizeRepoSelection(['a', 'b'], null), { primary: 'a', paths: ['a'] });
  assert.deepEqual(normalizeRepoSelection(['a', 'b'], { primary: 'b', paths: ['zzz'] }), { primary: 'b', paths: ['b'] });
  assert.deepEqual(normalizeRepoSelection(['a', 'a', '', 7], { paths: [3, '', 'a'] }), { primary: 'a', paths: ['a'] }, 'non-strings are ignored');
});

test('selectOnlyRepo is the one repository, as primary', () => {
  assert.deepEqual(selectOnlyRepo('x'), { primary: 'x', paths: ['x'] });
});

test('toggleRepoInSelection adds, removes and keeps the last one', () => {
  assert.deepEqual(toggleRepoInSelection({ primary: 'a', paths: ['a'] }, 'a'), { primary: 'a', paths: ['a'] }, 'the last one stays');
  assert.deepEqual(toggleRepoInSelection({ paths: ['a'] }, 'a'), { primary: 'a', paths: ['a'] }, 'no primary: the repository itself');
  assert.deepEqual(toggleRepoInSelection({ primary: 'a', paths: ['a', 'b'] }, 'a'), { primary: 'b', paths: ['b'] }, 'the primary goes: the first left');
  assert.deepEqual(toggleRepoInSelection({ primary: 'c', paths: ['a', 'b'] }, 'a'), { primary: 'b', paths: ['b'] }, 'a primary outside the rest');
  assert.deepEqual(toggleRepoInSelection({ primary: 'b', paths: ['a', 'b', 'c'] }, 'a'), { primary: 'b', paths: ['b', 'c'] }, 'another primary stays');
  assert.deepEqual(toggleRepoInSelection({ primary: 'a', paths: ['a'] }, 'c', ['c', 'b', 'a']), { primary: 'a', paths: ['c', 'a'] }, 'added in the project order');
  assert.deepEqual(toggleRepoInSelection({ primary: 'a', paths: ['a'] }, 'z', ['a', 'b']), { primary: 'a', paths: ['a', 'z'] }, 'unknown at the end');
  assert.deepEqual(toggleRepoInSelection({ paths: ['a'] }, 'b'), { primary: 'b', paths: ['a', 'b'] }, 'no available list: appended');
  assert.deepEqual(toggleRepoInSelection(null, 'a'), { primary: 'a', paths: ['a'] });
  assert.deepEqual(toggleRepoInSelection(undefined, 'a', undefined), { primary: 'a', paths: ['a'] });
});

test('isMultiRepo is true for two paths or more', () => {
  assert.equal(isMultiRepo({ paths: ['a', 'b'] }), true);
  assert.equal(isMultiRepo({ paths: ['a'] }), false);
  assert.equal(isMultiRepo({ primary: 'a' }), false);
  assert.equal(isMultiRepo(null), false);
  assert.equal(isMultiRepo(), false);
});

test('carryRepoSelection hands a repository to another view', () => {
  assert.deepEqual(carryRepoSelection({ primary: 'a', paths: ['a', 'b'] }, null), { primary: 'a', paths: ['a', 'b'] });
  assert.deepEqual(carryRepoSelection({ paths: ['a'] }, undefined), { primary: null, paths: ['a'] });
  assert.deepEqual(carryRepoSelection(null, ''), { primary: null, paths: [] });
  assert.deepEqual(carryRepoSelection(undefined, null), { primary: null, paths: [] });
  assert.deepEqual(carryRepoSelection({ primary: 'a', paths: ['a', 'b'] }, 'b'), { primary: 'b', paths: ['a', 'b'] });
  assert.deepEqual(carryRepoSelection({ primary: 'a', paths: ['a', 'b'] }, 'z'), { primary: 'z', paths: ['z'] });
  assert.deepEqual(carryRepoSelection(null, 'z'), { primary: 'z', paths: ['z'] });
});

const rankOf = (item) => item;

test('mergeRepoLists takes the highest head, the earlier list on a tie, and stops at a list that has more', () => {
  const merged = mergeRepoLists(
    [
      { key: 'a', items: [9, 5, 1] },
      { key: 'b', items: [9, 6, 2] },
    ],
    rankOf,
  );
  assert.deepEqual(
    merged.merged.map((m) => `${m.key}${m.item}`),
    ['a9', 'b9', 'b6', 'a5', 'b2', 'a1'],
  );
  assert.deepEqual(merged.held, { a: 0, b: 0 });
  assert.equal(merged.hasMore, false);

  const stopped = mergeRepoLists(
    [
      { key: 'a', items: [9, 8], hasMore: true },
      { key: 'b', items: [7, 6] },
    ],
    rankOf,
  );
  assert.deepEqual(
    stopped.merged.map((m) => m.item),
    [9, 8],
    'a ran out with more to load: b waits',
  );
  assert.deepEqual(stopped.held, { a: 0, b: 2 });
  assert.equal(stopped.hasMore, true);

  const used = mergeRepoLists(
    [
      { key: 'a', items: [], hasMore: false },
      { key: 'b', items: [3] },
    ],
    rankOf,
  );
  assert.deepEqual(used.merged, [{ key: 'b', item: 3 }], 'an empty list with nothing more is skipped');
  assert.equal(used.hasMore, false);
});

test('mergeRepoLists reads a bad rank as the lowest and a missing list or items as empty', () => {
  const ranked = mergeRepoLists(
    [
      { key: 'a', items: ['x', 'y'] },
      { key: 'b', items: [1] },
    ],
    (item) => ({ x: NaN, y: Infinity })[item] ?? item,
  );
  assert.deepEqual(
    ranked.merged.map((m) => `${m.key}${m.item}`),
    ['b1', 'ax', 'ay'],
    'NaN is the lowest, a list stays in order',
  );
  const top = mergeRepoLists(
    [
      { key: 'a', items: [1] },
      { key: 'b', items: [Infinity] },
    ],
    rankOf,
  );
  assert.equal(top.merged[0].key, 'b', 'Infinity is the highest');
  assert.deepEqual(mergeRepoLists(undefined, rankOf), { merged: [], held: {}, hasMore: false });
  const noItems = mergeRepoLists([{ key: 'a' }], rankOf);
  assert.deepEqual(noItems, { merged: [], held: { a: 0 }, hasMore: false });
});

test('repoPagePlan asks the lists that have more and hold few items not shown', () => {
  const lists = [{ key: 'a', hasMore: true }, { key: 'b', hasMore: true }, { key: 'c' }];
  assert.deepEqual(repoPagePlan(lists, { a: 0, b: 5, c: 0 }, 3), ['a']);
  assert.deepEqual(repoPagePlan(lists, { a: 0, b: 0 }), ['a', 'b'], 'want defaults to 1');
  assert.deepEqual(repoPagePlan(lists, null, 0), ['a', 'b'], 'no held map: nothing held');
  assert.deepEqual(repoPagePlan(lists, { a: 1 }, 1), ['b']);
  assert.deepEqual(repoPagePlan(undefined, {}, 2), []);
});
