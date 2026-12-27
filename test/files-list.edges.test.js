// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

// The Files tab's list (views/files/files-list.ts) where its inputs do not agree: storage that refuses, a neighbour or a file
// the whole list does not have, a range with no row clicked before.
const { saveFilesFilter, pinnedShownStep, selectionAfterClick } = require(srcPaths.file('src/renderer/views/files/files-list'));

test('a filter that cannot be stored is not stored, and nothing is said', () => {
  assert.doesNotThrow(() =>
    saveFilesFilter(
      {
        getItem: () => null,
        setItem: () => {
          throw new Error('full');
        },
      },
      'opened',
    ),
  );
  assert.doesNotThrow(() => saveFilesFilter(null, 'opened'));
});

test('a pinned file moves among those in sight only when the whole list has it and its neighbour', () => {
  const all = ['a', 'b', 'c', 'd'];
  assert.equal(pinnedShownStep(all, ['a', 'c'], 'a', 1), 2, 'passes the next one in sight, hidden ones included');
  assert.equal(pinnedShownStep(all, ['a', 'x'], 'a', 1), null, 'the neighbour is not in the whole list');
  assert.equal(pinnedShownStep(all, ['x', 'b'], 'x', 1), null, 'the file is not in the whole list');
  assert.equal(pinnedShownStep(all, ['a', 'b'], 'a', -1), null, 'nowhere to go');
});

test('a range with no row clicked before takes the one clicked, and it is the new anchor', () => {
  const result = selectionAfterClick({ selected: new Set(), order: ['a', 'b', 'c'], anchor: null, clicked: 'b', range: true });
  assert.deepEqual([...result.selected], ['b']);
  assert.equal(result.anchor, 'b');
  const lost = selectionAfterClick({ selected: new Set(), order: ['a', 'b'], anchor: 'gone', clicked: 'b', range: true });
  assert.deepEqual([...lost.selected], ['b']);
  assert.equal(lost.anchor, 'b');
});
