// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fx = require('../testing/hg-fixtures');

const { stageFiles, stageLines, discardFiles, ignorePaths } = require(srcPaths.file('hg-changes'));
const { hgStatus, hgChosen } = require(srcPaths.file('hg-status'));

const listed = async (repo) => (await hgStatus(repo)).map((c) => `${c.code} ${c.path}`);
const chosen = (repo) => [...hgChosen(repo)].sort();
/** A Trash that only removes, and remembers. */
const bin = () => {
  const taken = [];
  return {
    taken,
    trash: async (abs) => {
      taken.push(path.basename(abs));
      fs.rmSync(abs);
    },
  };
};

test('files and folders are chosen for the next commit and taken out of it', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { a: '1\n', 'd/b': '1\n', old: 'o\n' });
  fx.write(repo, { a: '2\n', 'd/b': '2\n', 'd/new': 'n\n', 'we[i]rd *': 'w\n' });
  fx.hg(repo, ['rename', 'old', 'renamed']);
  await stageFiles(repo, ['d'], true);
  assert.deepEqual(chosen(repo), ['d/b', 'd/new']);
  await stageFiles(path.join(repo, 'd'), ['old', 'we[i]rd *'], true);
  assert.deepEqual(chosen(repo), ['d/b', 'd/new', 'renamed', 'we[i]rd *']);
  await stageFiles(repo, ['d/b', 'missing'], false);
  assert.deepEqual(chosen(repo), ['d/new', 'renamed', 'we[i]rd *']);
  await stageFiles(repo, null, true);
  assert.deepEqual(chosen(repo), ['a', 'd/b', 'd/new', 'renamed', 'we[i]rd *']);
  await stageFiles(repo, null, false);
  assert.deepEqual(chosen(repo), []);
  await assert.rejects(stageFiles(repo, [], true), /No files to stage/);
  await assert.rejects(stageFiles(repo, ['missing'], true), /not currently changed/);
  await assert.rejects(stageFiles(repo, ['../x'], true), /outside the repository/);
});

test('choosing a file in conflict marks it resolved', { skip: fx.skip }, async (t) => {
  const repo = fx.mergingRepo(t);
  await stageFiles(repo, ['f.txt'], true);
  assert.equal(fx.hg(repo, ['resolve', '--list']), 'R f.txt\n');
  assert.ok(chosen(repo).includes('f.txt'));
});

test('lines cannot be picked', async () => {
  await assert.rejects(stageLines('/x', 'f', 'unstaged', 'id', [1]), /Mercurial commits whole files/);
});

test('discard puts tracked files back and trashes the untracked ones, leaving what is chosen', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { a: '1\n', gone: 'g\n', kept: '1\n', 'd/b': '1\n' });
  fx.write(repo, { a: '2\n', kept: '2\n', 'n/e/w': 'n\n', added: 'a\n' });
  fx.hg(repo, ['add', 'added']);
  fs.rmSync(path.join(repo, 'gone'));
  await stageFiles(repo, ['kept'], true);
  const { taken, trash } = bin();
  assert.deepEqual(await discardFiles(repo, null, { trash }), { restored: 3, trashed: 1, failed: [], left: [] });
  assert.deepEqual(taken, ['w']);
  assert.equal(fx.exists(repo, 'n'), false);
  assert.equal(fx.read(repo, 'a'), '1\n');
  assert.equal(fx.read(repo, 'gone'), 'g\n');
  assert.equal(fx.read(repo, 'added'), 'a\n');
  assert.deepEqual(await listed(repo), ['M  kept', '?? added']);
});

test('discard of chosen paths only, without a Trash when nothing needs one', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { 'd/a': '1\n', 'd/b': '1\n', c: '1\n' });
  fx.write(repo, { 'd/a': '2\n', 'd/b': '2\n', c: '2\n' });
  assert.equal((await discardFiles(repo, ['d', 'd/a'])).restored, 2);
  assert.deepEqual(await listed(repo), [' M c']);
  await assert.rejects(discardFiles(repo, ['d']), /no changes to discard/);
  await assert.rejects(discardFiles(repo, []), /No files to discard/);
});

test('a removed file still on disk goes to the Trash before it is written over', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { forgot: 'f\n', old: 'o\n', folder: 'x\n' });
  fx.hg(repo, ['forget', 'forgot']);
  fx.write(repo, { forgot: 'edited\n' });
  fx.hg(repo, ['rename', 'old', 'new']);
  fx.write(repo, { old: 'another\n' });
  await assert.rejects(discardFiles(repo, null), /cannot be moved to the Trash/);
  assert.equal(fx.read(repo, 'forgot'), 'edited\n');
  const { taken, trash } = bin();
  assert.deepEqual(await discardFiles(repo, ['forgot', 'new'], { trash }), { restored: 2, trashed: 0, failed: [], left: [] });
  assert.deepEqual(taken.sort(), ['forgot', 'old']);
  assert.equal(fx.read(repo, 'forgot'), 'f\n');
  assert.equal(fx.read(repo, 'old'), 'o\n');
  fx.hg(repo, ['remove', 'folder']);
  fx.write(repo, { 'folder/inside': 'i\n' });
  assert.equal((await discardFiles(repo, null, { trash })).restored, 1);
  assert.equal(fx.read(repo, 'folder'), 'x\n');
});

test('what the Trash refuses is reported and left as it is', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { forgot: 'f\n' });
  fx.hg(repo, ['forget', 'forgot']);
  fx.write(repo, { forgot: 'edited\n', 'd/new': 'n\n', 'd/other': 'o\n' });
  const trash = async (abs) => {
    if (!abs.endsWith('other')) throw new Error('no Trash');
    fs.rmSync(abs);
  };
  const result = await discardFiles(repo, null, { trash });
  assert.deepEqual(result, {
    restored: 0,
    trashed: 1,
    left: [],
    failed: [
      { path: 'forgot', error: 'no Trash' },
      { path: 'd/new', error: 'no Trash' },
    ],
  });
  assert.equal(fx.read(repo, 'forgot'), 'edited\n');
});

test('during a merge only untracked files can be discarded', { skip: fx.skip }, async (t) => {
  const repo = fx.mergingRepo(t);
  fx.write(repo, { extra: 'e\n' });
  const { taken, trash } = bin();
  await assert.rejects(discardFiles(repo, ['o.txt'], { trash }), /A merge is in progress/);
  assert.equal(fx.read(repo, 'o.txt'), 'o2\n');
  assert.equal((await discardFiles(repo, ['extra'], { trash })).trashed, 1);
  assert.deepEqual(taken, ['extra']);
});

test('ignored paths are read as their own names, never twice', { skip: fx.skipPosix }, async (t) => {
  const repo = fx.makeRepo(t);
  const names = ['a*b?[1]{2}', '#hash', 'back\\slash', 'trail ', 'we\\#'];
  fx.write(repo, Object.fromEntries([...names, 'build/x', 'axxb', 'sub/build/y'].map((n) => [n, 'x\n'])));
  const { patterns, untracked } = await ignorePaths(repo, [...names, 'build/', 'build']);
  assert.equal(untracked, 0);
  assert.equal(patterns.length, 6);
  assert.deepEqual(await listed(repo), ['?? .hgignore', '?? axxb', '?? sub/build/y']);
  assert.deepEqual((await ignorePaths(repo, ['build'])).patterns, []);
});

test('lines go after what .hgignore has', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  fx.write(repo, { '.hgignore': 'syntax: glob\r\nrootglob:a\r\n*.o' });
  assert.deepEqual((await ignorePaths(repo, ['a', 'b'])).patterns, ['rootglob:b']);
  assert.equal(fx.read(repo, '.hgignore'), 'syntax: glob\r\nrootglob:a\r\n*.o\nrootglob:b\n');
  await assert.rejects(ignorePaths(repo, []), /No files to add/);
  await assert.rejects(ignorePaths(repo, ['a\nb']), /line break/);
  fs.rmSync(path.join(repo, '.hgignore'));
  fs.mkdirSync(path.join(repo, '.hgignore'));
  await assert.rejects(ignorePaths(repo, ['c']), { code: 'EISDIR' });
});

test('with untrack, what is tracked is forgotten and its removal chosen', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { 'd/a': '1\n', 'd/b': '2\n' });
  fx.write(repo, { 'd/new': 'n\n', free: 'f\n' });
  assert.deepEqual(await ignorePaths(repo, ['free'], { untrack: true }), { patterns: ['rootglob:free'], untracked: 0 });
  assert.deepEqual(await ignorePaths(repo, ['d'], { untrack: true }), { patterns: ['rootglob:d'], untracked: 2 });
  assert.deepEqual(await listed(repo), ['D  d/a', 'D  d/b', '?? .hgignore']);
  assert.equal(fx.exists(repo, 'd/a'), true);
});
