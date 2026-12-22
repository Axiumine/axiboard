// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fx = require('../testing/hg-fixtures');

const repoModule = require(srcPaths.file('hg-repo'));
const { rootOf, repoPath, repoPaths, withPatterns, parentCopy, pathsOf, workingDir } = repoModule;

test('a path of the page stays inside the repository and out of .hg', (t) => {
  const root = fx.tempDir(t);
  assert.throws(() => rootOf(root), /not in a Mercurial repository/);
  assert.equal(repoPath(root, 'a/b/'), 'a/b');
  assert.equal(repoPath(root, path.join(root, '..a')), '..a');
  for (const bad of [null, '', 'a\0']) assert.throws(() => repoPath(root, bad), /File path is required/);
  for (const bad of ['.', '..', '../x', path.dirname(root), '.hg', '.hg/hgrc', 'sub/.HG/hgrc', '.hg./hgrc']) {
    assert.throws(() => repoPath(root, bad), /outside the repository/, bad);
  }
  assert.deepEqual(repoPaths(root, ['a', 'b'], 'none'), ['a', 'b']);
  for (const bad of [null, []]) assert.throws(() => repoPaths(root, bad, 'No files here'), /No files here/);
});

test('the paths go to hg through a list file that is removed, never an empty one', async () => {
  let list = '';
  const given = await withPatterns(['a b', '-x'], async (pattern) => {
    list = pattern.slice('listfile0:'.length);
    return fs.readFileSync(list, 'utf8');
  });
  assert.equal(given, 'path:a b\0path:-x');
  assert.equal(fs.existsSync(list), false);
  await assert.rejects(withPatterns([], async () => ''), /No files/);
});

test('a rename is two paths', () => {
  assert.deepEqual(pathsOf({ status: 'renamed', path: 'b', oldPath: 'a' }), ['a', 'b']);
  assert.deepEqual(pathsOf({ status: 'added', path: 'b', oldPath: 'a' }), ['b']);
});

test('the parent’s copy and the parents of the working directory', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, {});
  assert.deepEqual(await workingDir(repo), { branch: 'default', head: '', merging: false });
  assert.equal(await parentCopy(repo, 'f'), '');
  fx.commit(repo, 'init', { f: ' kept \n\n' });
  assert.equal(await parentCopy(repo, 'f'), ' kept \n\n');
  assert.equal((await workingDir(fx.mergingRepo(t))).merging, true);
});
