// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// local.sh, which may hold secrets, is kept out of Mercurial's commits as out of Git's.
'use strict';
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { skip, hg, write, read, exists, tempDir, commit, makeRepo, fakeHg, skipPosix } = require('../testing/hg-fixtures');

const local = require(srcPaths.file('src/main/local-ignore'));
const git = require(srcPaths.file('src/main/git'));
const { keepProjectHgignore } = require(srcPaths.file('src/main/hg-folders'));

const untracked = (repo) => hg(repo, ['status', '-un']).split('\n').filter(Boolean).sort();

test('a file of a Mercurial folder is excluded in this clone only, once', { skip }, async (t) => {
  const repo = makeRepo(t);
  write(repo, { 'sub/local.sh': 'S=1\n', 'local.sh': 'S=2\n' });
  const sub = path.join(repo, 'sub');
  assert.equal(await local.isIgnored(sub, 'local.sh'), false);
  const first = await local.excludeLocally(sub, 'local.sh');
  assert.deepEqual(first, { pattern: 'rootglob:sub/local.sh', file: path.join(repo, '.hg', 'axiboard-ignore') });
  await local.excludeLocally(sub, 'local.sh');
  assert.equal(read(repo, '.hg/axiboard-ignore'), 'rootglob:sub/local.sh\n');
  assert.equal(await local.isIgnored(sub, 'local.sh'), true);
  assert.deepEqual(untracked(repo), ['local.sh']);
  fs.writeFileSync(path.join(repo, '.hg', 'axiboard-ignore'), 'rootglob:sub/local.sh');
  await local.excludeLocally(repo, 'local.sh');
  assert.deepEqual(untracked(repo), []);
  assert.equal(read(repo, '.hg/hgrc').match(/ignore\.axiboard/g).length, 1);
});

test('a tracked file is not ignored, and a folder outside any repository has no answer', { skip }, async (t) => {
  const repo = makeRepo(t, { 'local.sh': 'x\n' });
  commit(repo, 'ignore it afterwards', { '.hgignore': 'rootglob:local.sh\n' });
  assert.equal(await local.isIgnored(repo, 'local.sh'), false);
  assert.equal(await local.isIgnored(tempDir(t), 'local.sh'), null);
});

test('a folder that is both needs both to ignore the file', { skip }, async (t) => {
  const repo = makeRepo(t);
  await git.run(['init', '-q'], repo);
  write(repo, { 'local.sh': 'S=1\n' });
  await local.excludeLocally(repo, 'local.sh');
  assert.equal(await local.isIgnored(repo, 'local.sh'), true);
  assert.equal(exists(repo, '.git/info/exclude'), true);
  fs.rmSync(path.join(repo, '.hg', 'hgrc'));
  assert.equal(await local.isIgnored(repo, 'local.sh'), false);
});

test('a Mercurial that cannot answer gives no answer, and an unreadable list is not written over', { skip: skipPosix }, async (t) => {
  const repo = makeRepo(t);
  fs.mkdirSync(path.join(repo, '.hg', 'axiboard-ignore'));
  await assert.rejects(local.excludeLocally(repo, 'local.sh'), /EISDIR/);
  fakeHg(t, 'exit 255');
  assert.equal(await local.isIgnored(repo, 'local.sh'), null);
});

test('a project folder under Mercurial leaves out its local files and the repositories inside it', { skip }, (t) => {
  const root = makeRepo(t);
  write(root, { '.hgignore': 'syntax: glob\n*.log\n' });
  const db = {
    getProject: (id) => ({ id, root }),
    listProjectFolders: () => [{ path: path.join(root, 'clone [1]') }, { path: path.join(root, 'repos', 'x') }, { path: path.dirname(root) }, { path: root }],
  };
  keepProjectHgignore(db, 'p1');
  const written = read(root, '.hgignore');
  assert.match(written, /^# axiboard:managed start.*\nrootglob:local\.sh\nrootglob:local\.env\.sh\nrootglob:repos\nrootglob:clone \\\[1\\\]\n# axiboard:managed end\n\nsyntax: glob\n\*\.log\n$/);
  write(root, { 'local.sh': '1', 'repos/x/f': '1', 'clone [1]/f': '1', 'a.log': '1', 'kept.txt': '1' });
  assert.deepEqual(untracked(root), ['.hgignore', 'kept.txt']);
  keepProjectHgignore(db, 'p1');
  assert.equal(read(root, '.hgignore'), written);
  // A block without its end loses only its first line.
  write(root, { '.hgignore': written.replace('# axiboard:managed end\n', '') });
  assert.equal(local.ensureHgignore(root, ['local.sh']), true);
  fs.rmSync(path.join(root, '.hgignore'));
  assert.equal(local.ensureHgignore(root, ['local.sh']), true);
});

test('a folder that is no repository of its own, and a .hgignore that is a link, are left alone', { skip: skipPosix }, (t) => {
  const plain = tempDir(t);
  assert.equal(local.ensureHgignore(plain, ['local.sh']), false);
  keepProjectHgignore({ getProject: () => null, listProjectFolders: () => [] }, 'none');
  const repo = makeRepo(t);
  commit(repo, 'x', { 'target': '' });
  fs.symlinkSync(path.join(repo, 'target'), path.join(repo, '.hgignore'));
  assert.equal(local.ensureHgignore(repo, ['local.sh']), false);
});
