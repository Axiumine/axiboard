// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The places outside the Git tab that read a Mercurial repository too: a file's Timeline, the web link of a
// repository and the repositories found for a new project.
'use strict';
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { skip, skipPosix, hg, write, tempDir, commit, makeRepo, fakeHg } = require('../testing/hg-fixtures');

const timeline = require(srcPaths.file('src/main/file-timeline'));
const webUrl = require(srcPaths.file('src/main/repo-web-url'));
const { findRepositories } = require(srcPaths.file('src/main/repo-scan'));
const { readFolderFiles } = require(srcPaths.file('src/main/file-name-search'));
const { hgTracks, keepOutOfHg } = require(srcPaths.file('src/main/local-ignore'));

test("a file's Timeline follows a rename, with the file before and after", { skip }, async (t) => {
  const repo = makeRepo(t, { 'a.txt': 'one\n', 'other.txt': 'o\n' });
  hg(repo, ['mv', 'a.txt', 'b.txt']);
  commit(repo, 'rename');
  commit(repo, 'change', { 'b.txt': 'two\n' });
  hg(repo, ['cp', 'b.txt', 'c.txt']);
  commit(repo, 'copy');
  hg(repo, ['rm', 'c.txt']);
  commit(repo, 'remove');
  write(repo, { 'b.txt': 'three\n' });

  const result = await timeline.getFileTimeline(repo, 'b.txt');
  assert.equal(result.repoPath, 'b.txt');
  assert.equal(result.uncommitted, true);
  assert.deepEqual(
    result.entries.map((e) => [e.subject, e.status, e.path, e.oldPath]),
    [
      ['change', 'M', 'b.txt', null],
      ['rename', 'R', 'b.txt', 'a.txt'],
      ['init', 'A', 'a.txt', null],
    ],
  );
  const [change, rename, init] = result.entries;
  assert.deepEqual(change.parents, [rename.hash]);
  assert.deepEqual(init.parents, []);

  assert.deepEqual(await timeline.getFileTimelineDiff(repo, 'b.txt', null), { ok: true, oldContent: 'two\n', newContent: 'three\n', path: 'b.txt' });
  assert.deepEqual(await timeline.getFileTimelineDiff(repo, 'b.txt', rename.hash, { repoPath: 'b.txt', oldPath: 'a.txt' }), { ok: true, oldContent: 'one\n', newContent: 'one\n', path: 'b.txt' });
  assert.deepEqual(await timeline.getFileTimelineDiff(repo, 'b.txt', init.hash, { repoPath: 'a.txt' }), { ok: true, oldContent: '', newContent: 'one\n', path: 'a.txt' });
  assert.deepEqual(await timeline.getFileAtCommit(repo, 'b.txt', init.hash, 'a.txt'), { ok: true, content: 'one\n', path: 'a.txt' });
  fs.rmSync(path.join(repo, 'b.txt'));
  write(repo, { 'b.txt': '' });
  await assert.rejects(timeline.getFileTimelineDiff(repo, 'b.txt', 'zz'), /Invalid commit/);
  await assert.rejects(timeline.getFileAtCommit(repo, 'b.txt', 'zz'), /Invalid commit/);
  await assert.rejects(timeline.getFileAtCommit(repo, 'b.txt', init.hash, '../x'), /Invalid path/);

  const copied = await timeline.getFileTimeline(repo, '.');
  assert.equal(copied.isDirectory, true);
  assert.equal(
    copied.entries.every((e) => e.path === ''),
    true,
  );
});

test('a copied file, a removed one and a new one have their Timeline', { skip }, async (t) => {
  const repo = makeRepo(t, { 'a.txt': 'one\n' });
  hg(repo, ['cp', 'a.txt', 'c.txt']);
  commit(repo, 'copy');
  write(repo, { 'new.txt': 'n\n' });
  const copy = await timeline.getFileTimeline(repo, 'c.txt');
  assert.deepEqual(
    copy.entries.map((e) => [e.status, e.oldPath]),
    [
      ['C', 'a.txt'],
      ['A', null],
    ],
  );
  const fresh = await timeline.getFileTimeline(repo, 'new.txt');
  assert.deepEqual([fresh.entries, fresh.uncommitted], [[], true]);
  const gone = await timeline.getFileTimelineDiff(repo, 'new.txt', null, { repoPath: 'gone.txt' });
  assert.deepEqual([gone.oldContent, gone.newContent], ['', '']);
});

test('outside any repository there is no Timeline', async (t) => {
  const dir = tempDir(t);
  write(dir, { 'a.txt': 'x' });
  assert.deepEqual(await timeline.getFileTimeline(dir, 'a.txt'), { ok: true, repoRoot: null, entries: [] });
  await assert.rejects(timeline.getFileTimelineDiff(dir, 'a.txt', null), /not in a Git repository/);
});

test("a Mercurial repository's web page is its default path's", { skip }, async (t) => {
  const repo = makeRepo(t);
  assert.deepEqual(await webUrl.folderWebUrl(repo), { ok: true, url: null });
  // The credential is put together here: a remote that carries one is what is tried.
  write(repo, { '.hg/hgrc': `[paths]\nmirror = https://mirror.example.com/r\ndefault = https://${['someone', 'pw'].join(':')}@hg.example.com/team/r\n` });
  assert.deepEqual(await webUrl.folderWebUrl(repo), { ok: true, url: 'https://hg.example.com/team/r' });
});

test('a new project finds Mercurial repositories, and takes a share for its source', { skip }, async (t) => {
  const root = tempDir(t);
  for (const name of ['one', 'broken/.hg-not', 'two']) fs.mkdirSync(path.join(root, name), { recursive: true });
  hg(path.join(root, 'one'), ['init']);
  commit(path.join(root, 'one'), 'init', { f: '1' });
  hg(root, ['--config=extensions.share=', 'share', 'one', 'one-share']);
  write(root, { 'two/.hg': 'a file, not a repository' });
  const found = await findRepositories(root);
  assert.deepEqual(
    found.repos.map((r) => [r.rel, r.kind]),
    [['one', 'clone']],
  );
  // A share of a repository outside the folder is listed, as a checkout.
  const alone = tempDir(t);
  hg(root, ['--config=extensions.share=', 'share', 'one', path.join(alone, 'share')]);
  assert.deepEqual(
    (await findRepositories(alone)).repos.map((r) => [r.rel, r.kind]),
    [['share', 'checkout']],
  );
});

test('file search lists what Mercurial would commit, and the ignored files when asked', { skip }, async (t) => {
  const repo = makeRepo(t, { 'a.txt': '1', '.hgignore': 'rootglob:*.log\n' });
  write(repo, { 'sub/new.txt': '1', 'x.log': '1' });
  assert.deepEqual((await readFolderFiles(repo)).sort(), ['.hgignore', 'a.txt', 'sub/new.txt']);
  assert.deepEqual((await readFolderFiles(repo, { ignored: true })).sort(), ['.hgignore', 'a.txt', 'sub/new.txt', 'x.log']);
  assert.deepEqual(await readFolderFiles(path.join(repo, 'sub')), ['new.txt']);
  fs.writeFileSync(path.join(repo, '.hg', 'requires'), 'something-unknown\n');
  assert.deepEqual((await readFolderFiles(path.join(repo, 'sub'))).sort(), ['new.txt']);
});

test("a .cbmignore stays out of Mercurial's changes, and a tracked one is left alone", { skip }, async (t) => {
  const repo = makeRepo(t, { 'a.txt': '1' });
  write(repo, { '.cbmignore': 'x\n' });
  assert.equal(await hgTracks(repo, '.cbmignore'), false);
  await keepOutOfHg(repo, '.cbmignore');
  await keepOutOfHg(repo, '.cbmignore');
  assert.equal(hg(repo, ['status']), '');
  commit(repo, 'tracked', { kept: '1' });
  assert.equal(await hgTracks(repo, 'kept'), true);
  const plain = tempDir(t);
  assert.equal(await hgTracks(plain, 'kept'), false);
  await keepOutOfHg(plain, 'kept');
  assert.equal(fs.existsSync(path.join(plain, '.hg')), false);
  fs.writeFileSync(path.join(repo, '.hg', 'requires'), 'something-unknown\n');
  assert.equal(await hgTracks(repo, 'kept'), false);
});

test("a removed file's Timeline ends at its removal, and an unreadable repository is an error", { skip }, async (t) => {
  const repo = makeRepo(t, { 'a.txt': 'one\n', 'keep.txt': '1' });
  fs.mkdirSync(path.join(repo, 'gone'));
  hg(repo, ['rm', 'a.txt']);
  commit(repo, 'remove');
  write(repo, { 'a.txt': 'again\n' });
  const removed = await timeline.getFileTimeline(repo, 'a.txt');
  assert.equal(removed.entries[0].status, 'D');
  const first = removed.entries.at(-1).hash;
  assert.equal((await timeline.getFileAtCommit(repo, 'a.txt', first)).content, 'one\n');
  write(repo, { 'new.txt': 'n' });
  assert.equal((await timeline.getFileTimelineDiff(repo, 'new.txt', null)).oldContent, '');
  fs.writeFileSync(path.join(repo, '.hg', 'requires'), 'something-unknown\n');
  await assert.rejects(timeline.getFileTimeline(repo, 'keep.txt'));
});

test('a file Mercurial will not follow has no past, unless it is one it tracks', { skip: skipPosix }, async (t) => {
  const repo = makeRepo(t, { 'a.txt': '1' });
  write(repo, { 'new.txt': 'n' });
  // Some versions of hg abort where others only warn.
  fakeHg(t, 'case "$*" in *--follow*) exit 255;; esac\n"$REAL_HG" "$@"');
  assert.deepEqual((await timeline.getFileTimeline(repo, 'new.txt')).entries, []);
  await assert.rejects(timeline.getFileTimeline(repo, 'a.txt'));
});
