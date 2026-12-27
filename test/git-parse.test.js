// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-parse.ts: what `git status --porcelain=v1 -z` and `git diff --shortstat` print, as data.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { parsePorcelain, parseShortStat } = require(srcPaths.file('git-parse'));

test('every kind of status entry is told, a rename with the path it came from', () => {
  const output = [' M a.txt', 'A  b.txt', ' D c.txt', '?? d/', 'UU e.txt', 'R  new.txt', 'old.txt', 'C  copy.txt', 'src.txt', 'MM f.txt', ''].join('\0');
  assert.deepEqual(
    parsePorcelain(output).map((change) => [change.path, change.oldPath, change.status, change.staged]),
    [
      ['a.txt', null, 'modified', false],
      ['b.txt', null, 'added', true],
      ['c.txt', null, 'deleted', false],
      ['d/', null, 'untracked', false],
      ['e.txt', null, 'conflicted', true],
      ['new.txt', 'old.txt', 'renamed', true],
      ['copy.txt', 'src.txt', 'renamed', true],
      ['f.txt', null, 'modified', true],
    ],
  );
  assert.deepEqual(parsePorcelain(' M a.txt\0')[0], { path: 'a.txt', oldPath: null, code: ' M', status: 'modified', indexStatus: ' ', worktreeStatus: 'M', staged: false });
});

test('nothing, a record too short to be an entry and a rename without its source are not an error', () => {
  assert.deepEqual(parsePorcelain(''), []);
  assert.deepEqual(parsePorcelain(null), []);
  assert.deepEqual(parsePorcelain(undefined), []);
  assert.deepEqual(parsePorcelain('M\0 M\0'), []);
  assert.deepEqual(
    parsePorcelain('R  lone.txt').map((change) => [change.path, change.oldPath]),
    [['lone.txt', null]],
  );
});

test('the lines added and removed are read from the short stat, whichever is there', () => {
  assert.deepEqual(parseShortStat(' 3 files changed, 12 insertions(+), 4 deletions(-)\n'), { insertions: 12, deletions: 4 });
  assert.deepEqual(parseShortStat(' 1 file changed, 1 insertion(+)'), { insertions: 1, deletions: 0 });
  assert.deepEqual(parseShortStat(' 1 file changed, 2 deletions(-)'), { insertions: 0, deletions: 2 });
  assert.deepEqual(parseShortStat('12 insertions(+), 3 deletions(-)'), { insertions: 12, deletions: 3 });
  assert.deepEqual(parseShortStat(''), { insertions: 0, deletions: 0 });
  assert.deepEqual(parseShortStat(null), { insertions: 0, deletions: 0 });
});
