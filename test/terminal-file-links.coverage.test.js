// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// splitFileLocation (src/main/terminal-file-links.ts) by name: the line and column that end a reference to a file, in the
// forms editors use, and the ones that are not a position.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitFileLocation } = require(srcPaths.file('terminal-file-links'));

test('a reference ends in a line, a line and a column, or the anchor of a range; anything else is all path', () => {
  assert.deepEqual(splitFileLocation('/a/b.ts:12'), { path: '/a/b.ts', line: 12, column: 1 });
  assert.deepEqual(splitFileLocation('/a/b.ts:12:7'), { path: '/a/b.ts', line: 12, column: 7 });
  assert.deepEqual(splitFileLocation('/a/b.ts#L12'), { path: '/a/b.ts', line: 12, column: 1 });
  assert.deepEqual(splitFileLocation('/a/b.ts#L12C3-L20C5'), { path: '/a/b.ts', line: 12, column: 3 });
  assert.deepEqual(splitFileLocation('/a/b.ts#L12-20'), { path: '/a/b.ts', line: 12, column: 1 });
  assert.deepEqual(splitFileLocation('/a/b.ts'), { path: '/a/b.ts' });
  assert.deepEqual(splitFileLocation('/a/b.ts:0'), { path: '/a/b.ts:0' });
  assert.deepEqual(splitFileLocation('/a/b.ts:1:0'), { path: '/a/b.ts:1:0' });
  assert.deepEqual(splitFileLocation(`/a/b.ts:${'9'.repeat(30)}`), { path: `/a/b.ts:${'9'.repeat(30)}` });
});
