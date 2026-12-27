// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/window-restore.ts that test/window-restore.test.js leaves out: a window whose place cannot be read.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { describeOpenWindows } = require(srcPaths.file('window-restore'));

test('a window that cannot say where it is is kept without a place', () => {
  const broken = {
    isDestroyed: () => false,
    isMinimized: () => false,
    getBounds: () => {
      throw new Error('Object has been destroyed');
    },
    getNormalBounds: () => {
      throw new Error('Object has been destroyed');
    },
  };
  assert.deepEqual(describeOpenWindows(new Map([['stats', broken]]), new Map()), [{ kind: 'stats', bounds: null }]);
  assert.deepEqual(describeOpenWindows(new Map(), new Map([['p1\nfiles', broken]])), [{ kind: 'project', projectId: 'p1', tab: 'files', bounds: null }]);
});

test('with no windows, or only windows that are gone, nothing is kept', () => {
  assert.deepEqual(describeOpenWindows(null, null), []);
  assert.deepEqual(describeOpenWindows(undefined, undefined), []);
  const gone = { isDestroyed: () => true };
  assert.deepEqual(
    describeOpenWindows(
      new Map([
        ['stats', null],
        ['git', gone],
      ]),
      new Map([
        ['p1\nfiles', null],
        ['p2\nfiles', gone],
      ]),
    ),
    [],
  );
});
