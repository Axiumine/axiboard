// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// file-timeline.ts: what the history of a file makes of the lines git prints
// that are not the usual ones, and of the requests that name no usable path or
// commit, in a real repository.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require(srcPaths.file('git'));
const { parseLog, getFileTimeline, getFileTimelineDiff, getFileAtCommit } = require(srcPaths.file('file-timeline'));

const RS = '\x1e';
const HASH = 'a'.repeat(40);
const head = (...fields) => [HASH, '', 'Ada', 'ada@example.com', '1700000000', ...fields].join('\x00');

async function repo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-timeline-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => run(['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', '-c', 'commit.gpgsign=false', ...args], dir);
  await git('init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'a.md'), 'one\n');
  await git('add', '.');
  await git('commit', '-q', '-m', 'Docs');
  return { dir, git };
}

test('a record whose first line is no commit is skipped, and a status line with no name or no status is read as it can be', () => {
  const entries = parseLog([`${RS}\nM\tskipped.txt`, `${RS}not-a-hash\x00\x00Ada\x00a@b\x001\x00x\nM\tskipped.txt`, `${RS}${head('No name')}\nM`, `${RS}${head('No status')}\n\tfile.txt`, `${RS}${head('Copy', 'of it')}\nC75\told.txt\tnew.txt`, `${RS}${head('Only blank lines')}\n\n  \n`].join(''));
  assert.deepEqual(
    entries.map((e) => [e.subject, e.status, e.path, e.oldPath]),
    [
      ['No name', 'M', null, null],
      ['No status', 'M', 'file.txt', null],
      ['Copy\x00of it', 'C', 'new.txt', 'old.txt'],
      ['Only blank lines', 'M', null, null],
    ],
  );
  assert.equal(entries[0].shortHash, 'aaaaaaa');
  assert.deepEqual(entries[0].parents, []);
});

test('the timeline of the repository itself is the history of the whole folder', async (t) => {
  const { dir } = await repo(t);
  const timeline = await getFileTimeline(dir, '');
  assert.equal(timeline.repoPath, '');
  assert.equal(timeline.isDirectory, true);
  assert.deepEqual(
    timeline.entries.map((e) => [e.subject, e.path]),
    [['Docs', '']],
  );
});

test('a log that fails for a reason other than having no commits is not hidden, and a status that fails only drops the uncommitted mark', async (t) => {
  const { dir, git } = await repo(t);
  fs.writeFileSync(path.join(dir, 'docs', 'a.md'), 'two\n');
  fs.writeFileSync(path.join(dir, '.git', 'index'), 'not an index');
  const timeline = await getFileTimeline(dir, 'docs/a.md');
  assert.equal(timeline.uncommitted, false);
  assert.deepEqual(
    timeline.entries.map((e) => e.subject),
    ['Docs'],
  );
  const commit = await git('rev-parse', 'HEAD');
  fs.rmSync(path.join(dir, '.git', 'objects', commit.slice(0, 2), commit.slice(2)), { force: true });
  await assert.rejects(getFileTimeline(dir, 'docs/a.md'));
});

test('a path that is not text, or holds a null character, names no file of the repository', async (t) => {
  const { dir, git } = await repo(t);
  const commit = await git('rev-parse', 'HEAD');
  await assert.rejects(getFileTimelineDiff(dir, 'docs/a.md', commit, { repoPath: 5 }), /Invalid path/);
  await assert.rejects(getFileTimelineDiff(dir, 'docs/a.md', commit, { repoPath: 'docs/a.md', oldPath: 'docs/\0a.md' }), /Invalid path/);
  await assert.rejects(getFileAtCommit(dir, 'docs/a.md', commit, 'docs/\0a.md'), /Invalid path/);
});

test('the working copy of a folder has no text to read, and a commit that is not a hash is refused', async (t) => {
  const { dir, git } = await repo(t);
  const folder = await getFileTimelineDiff(dir, 'docs', null);
  assert.deepEqual([folder.newContent, folder.path], ['', 'docs']);
  await assert.rejects(getFileTimelineDiff(dir, 'docs/a.md', 7), /Invalid commit/);
  await assert.rejects(getFileAtCommit(dir, 'docs/a.md', 7), /Invalid commit/);
  const commit = await git('rev-parse', 'HEAD');
  const whole = await getFileAtCommit(dir, 'docs/a.md', commit);
  assert.deepEqual([whole.content, whole.path], ['one\n', 'docs/a.md']);
});

test('a file outside any repository has no diff and no past', async (t) => {
  const plain = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-plain-cov-')));
  t.after(() => fs.rmSync(plain, { recursive: true, force: true }));
  fs.writeFileSync(path.join(plain, 'notes.md'), 'x');
  await assert.rejects(getFileTimelineDiff(plain, 'notes.md', null), /not in a Git repository/);
  await assert.rejects(getFileAtCommit(plain, 'notes.md', HASH), /not in a Git repository/);
});
