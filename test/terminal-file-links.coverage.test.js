// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// splitFileLocation (src/main/terminal-file-links.ts) by name: the line and column that end a reference to a file, in the
// forms editors use, and the ones that are not a position.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitFileLocation, parseTerminalFileReference } = require(srcPaths.file('terminal-file-links'));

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

test('a URL that does not parse, one with a query, and a path that is only a position are no file', () => {
  const parse = (reference, platform = 'linux') => parseTerminalFileReference(reference, { platform, home: '/home/me' });
  assert.deepEqual(parse('file://[bad/x'), []);
  assert.deepEqual(parse('file:///work/a.js?x=1'), []);
  assert.deepEqual(parse(':12'), []);
});

test('a file URL for this computer may name it localhost, and a drive written for the other system is no path', () => {
  const parse = (reference, platform) => parseTerminalFileReference(reference, { platform, home: '/home/me' });
  assert.deepEqual(parse('file://localhost/Users/me/a.js:3', 'linux'), [{ filePath: '/Users/me/a.js:3' }, { filePath: '/Users/me/a.js', line: 3, column: 1 }]);
  assert.deepEqual(parse('C:\\work\\a.js', 'linux'), []);
  assert.deepEqual(parse('C:12', 'win32'), []);
});
