// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fx = require('../testing/hg-fixtures');

const { hgRootOf, hgChosen, hgChoose, hgStatus, parseStatus } = require(srcPaths.file('hg-status'));

const brief = (changes) => changes.map((c) => [c.code, c.status, c.path, c.oldPath, c.staged]);

test('the root of a repository is found from any folder of it', (t) => {
  const dir = fx.tempDir(t);
  assert.equal(hgRootOf(dir), null);
  fs.mkdirSync(path.join(dir, '.hg'));
  fs.mkdirSync(path.join(dir, 'a', 'b'), { recursive: true });
  assert.equal(hgRootOf(path.join(dir, 'a', 'b')), dir);
  assert.equal(hgRootOf(path.join(dir, 'gone')), dir);
});

test('the chosen files of a repository are added and taken out', () => {
  assert.equal(hgChosen('/nowhere').size, 0);
  hgChoose('/nowhere', ['a', 'b'], true);
  hgChoose('/nowhere', ['a'], false);
  assert.deepEqual([...hgChosen('/nowhere')], ['b']);
  hgChoose('/nowhere', ['b'], false);
  assert.equal(hgChosen('/nowhere').size, 0);
});

test('parseStatus gives an added file its source', () => {
  assert.deepEqual(parseStatus('A new\0  old\0M f\0\0'), [
    { letter: 'A', path: 'new', source: 'old' },
    { letter: 'M', path: 'f', source: null },
  ]);
  assert.deepEqual(parseStatus('  x\0'), [{ letter: ' ', path: 'x', source: null }]);
});

test('every kind of change, unchosen and chosen', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { mod: '1\n', gone: '1\n', removed: '1\n', moved: 'moved\n', copied: 'copied\n' });
  fx.write(repo, { mod: '2\n', added: 'a\n', new: 'n\n' });
  fs.rmSync(path.join(repo, 'gone'));
  fx.hg(repo, ['add', 'added']);
  fx.hg(repo, ['remove', 'removed']);
  fx.hg(repo, ['rename', 'moved', 'there']);
  fx.hg(repo, ['copy', 'copied', 'twin']);
  assert.deepEqual(brief(await hgStatus(repo)), [
    [' M', 'modified', 'mod', null, false],
    [' A', 'added', 'added', null, false],
    [' R', 'renamed', 'there', 'moved', false],
    [' A', 'added', 'twin', 'copied', false],
    [' D', 'deleted', 'removed', null, false],
    [' D', 'deleted', 'gone', null, false],
    ['??', 'untracked', 'new', null, false],
  ]);
  hgChoose(repo, ['mod', 'there', 'gone', 'new', 'stale'], true);
  const chosen = await hgStatus(repo);
  assert.deepEqual(brief(chosen.filter((c) => c.staged)), [
    ['M ', 'modified', 'mod', null, true],
    ['R ', 'renamed', 'there', 'moved', true],
    ['D ', 'deleted', 'gone', null, true],
    ['A ', 'added', 'new', null, true],
  ]);
  assert.deepEqual([...hgChosen(repo)].sort(), ['gone', 'mod', 'new', 'there']);
});

test('a file in conflict is one entry, never chosen', { skip: fx.skip }, async (t) => {
  const repo = fx.mergingRepo(t);
  hgChoose(repo, ['f.txt'], true);
  const [first] = await hgStatus(repo);
  assert.deepEqual(brief([first]), [['UU', 'conflicted', 'f.txt', null, false]]);
});

test('a letter the views have no name for reads as modified', { skip: fx.skipPosix }, async (t) => {
  fx.fakeHg(t, 'case "$*" in *" status "*) printf "C clean\\0";; esac');
  assert.deepEqual(brief(await hgStatus(fx.tempDir(t))), [[' M', 'modified', 'clean', null, false]]);
});
