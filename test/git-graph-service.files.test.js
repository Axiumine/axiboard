// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-service.ts, the files of a diff: the working-tree side of a file is held to what the viewer shows (a file that is too
// big or not text is not sent to the merge view).
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const service = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';
const dirs = [];

afterEach(() => {
  mock.restoreAll();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ggs-files-')));
  dirs.push(dir);
  return dir;
}

function makeRepo() {
  const repo = tmp();
  const git = (...args) => spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), '# hello\n');
  git('add', 'README.md');
  git('commit', '-q', '-m', 'init');
  return repo;
}

function setup() {
  const rows = new Map();
  service.init({
    db: {
      getSetting: (key) => rows.get(key) ?? null,
      setSetting: (key, value) => {
        rows.set(key, value);
      },
    },
    log: { info() {}, error() {} },
    git: realGit,
  });
}

async function commitFile(repo, name, content) {
  fs.writeFileSync(path.join(repo, name), content);
  spawnSync(GIT, ['add', name], { cwd: repo });
  spawnSync(GIT, ['commit', '-q', '-m', name], { cwd: repo });
}

test('the working tree side of a diff is read for a text file, empty for a file that is gone or a folder', { skip }, async () => {
  setup();
  const repo = makeRepo();
  await commitFile(repo, 'a.txt', 'one\n');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\n');
  assert.deepEqual(await service.getGitGraphFileDiffBetween(repo, 'HEAD', null, 'a.txt'), { ok: true, oldContent: 'one\n', newContent: 'one\ntwo\n' });
  fs.rmSync(path.join(repo, 'a.txt'));
  assert.equal((await service.getGitGraphFileDiffBetween(repo, 'HEAD', null, 'a.txt')).newContent, '');
  fs.mkdirSync(path.join(repo, 'a.txt'));
  assert.equal((await service.getGitGraphFileDiffBetween(repo, 'HEAD', null, 'a.txt')).newContent, '');
});

test('a file of the working tree that is too big or not text is not sent to the merge view: the view shows its words', { skip }, async () => {
  setup();
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, 'big.txt'), 'x'.repeat(2 * 1024 * 1024 + 1));
  fs.writeFileSync(path.join(repo, 'blob.dat'), Buffer.from([65, 0, 66]));
  fs.writeFileSync(path.join(repo, 'image.png'), 'not really a picture');
  const answer = (file) => service.getGitGraphFileDiffBetween(repo, 'HEAD', null, file);
  assert.deepEqual(await answer('big.txt'), { ok: false, error: 'File is too large to preview' });
  assert.deepEqual(await answer('blob.dat'), { ok: false, error: 'File type cannot be previewed' });
  assert.deepEqual(await answer('image.png'), { ok: false, error: 'File type cannot be previewed' });
});

test('the side of a diff at a revision is not held to the working tree limit', { skip }, async () => {
  setup();
  const repo = makeRepo();
  await commitFile(repo, 'b.txt', 'two\n');
  const answer = await service.getGitGraphFileDiffBetween(repo, 'HEAD~1', 'HEAD', 'b.txt');
  assert.deepEqual(answer, { ok: true, oldContent: '', newContent: 'two\n' });
});

test('a file of a version too long to be read is refused in words, not shown as empty', { skip }, async () => {
  setup();
  const repo = makeRepo();
  // More than the 4 MB git's answer is given.
  await commitFile(repo, 'huge.txt', `${'x'.repeat(59)}\n`.repeat(80000));
  await commitFile(repo, 'huge.txt', 'short\n');
  const refused = { ok: false, error: 'File is too large to preview' };
  assert.deepEqual(await service.getGitGraphFileDiffBetween(repo, 'HEAD~1', 'HEAD', 'huge.txt'), refused);
  assert.deepEqual(await service.getGitGraphFileDiffBetween(repo, 'HEAD', 'HEAD~1', 'huge.txt'), refused);
  await assert.rejects(service.getGitGraphFileAtRevision(repo, 'HEAD~1', 'huge.txt'), { message: 'File is too large to preview' });
  await assert.rejects(service.getGitGraphFileAtRevision(repo, 'HEAD', 'gone.txt'), /gone\.txt/);
});
