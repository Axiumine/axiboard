// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git.ts: what the other git tests leave: the version, a worktree report that fails, a git that is too old for
// worktree list -z, a file's diff before the first commit, staging every line of a file, a patch that does not
// apply, untracked files that cannot go to the Trash, and a path under a file.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const git = require(srcPaths.file('git'));
const model = require(srcPaths.file('public/git-diff-model'));

const dirs = [];
const realPath = process.env.PATH;
afterEach(() => {
  process.env.PATH = realPath;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix = 'axiboard-git-cov-') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

async function makeRepo({ commit = true, files = { 'f.txt': 'one\ntwo\nthree\n' } } = {}) {
  const repo = tmp();
  await git.run(['init', '-q', '-b', 'main'], repo);
  await git.run(['config', 'user.email', 'test@example.com'], repo);
  await git.run(['config', 'user.name', 'Test'], repo);
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(path.join(repo, name), content);
  }
  if (commit) {
    await git.run(['add', '-A'], repo);
    await git.run(['commit', '-q', '-m', 'init'], repo);
  }
  return repo;
}

/** Puts a `git` of this script first on the PATH; `exec "$REAL_GIT"` runs the real one. */
function fakeGit(script) {
  const bin = tmp('axiboard-fake-git-');
  const real = realPath
    .split(path.delimiter)
    .map((dir) => path.join(dir, 'git'))
    .find((file) => fs.existsSync(file));
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nREAL_GIT='${real}'\n${script}\n`, { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${realPath}`;
}

test('the version of git is read, and a computer with no git answers null', async () => {
  assert.match(await git.version(), /^git version \d/);
  process.env.PATH = tmp('axiboard-no-git-');
  assert.equal(await git.version(), null);
});

test('a worktree report that git refuses is rejected with its words', async () => {
  const notRepo = tmp();
  await assert.rejects(git.worktreeRepair(notRepo), /not a git repository/);
  await assert.rejects(git.worktreePrune(notRepo), /not a git repository/);
});

test('a git older than 2.36 is named when it cannot list worktrees with -z; any other failure is passed on', async () => {
  const repo = await makeRepo();
  fakeGit('echo "usage: git worktree list [-v | --porcelain [-z]]" >&2\nexit 129');
  await assert.rejects(git.worktreeList(repo), /Listing worktrees needs git 2\.36 or newer/);
  fakeGit('echo "fatal: disk on fire" >&2\nexit 128');
  await assert.rejects(git.worktreeList(repo), /disk on fire/);
  process.env.PATH = realPath;
  const [main] = await git.worktreeList(repo);
  assert.equal(main.path, repo);
});

test('the last commit of a repository without commits is null', async () => {
  const repo = await makeRepo({ commit: false });
  assert.equal(await git.lastCommit(repo), null);
  const filled = await makeRepo();
  assert.equal((await git.lastCommit(filled)).subject, 'init');
});

test('the diff of a file before the first commit is the staged one plus the unstaged one', async () => {
  const repo = await makeRepo({ commit: false, files: {} });
  fs.writeFileSync(path.join(repo, 'new.txt'), 'staged\n');
  await git.run(['add', 'new.txt'], repo);
  fs.appendFileSync(path.join(repo, 'new.txt'), 'unstaged\n');
  const result = await git.fileDiff(repo, 'new.txt');
  assert.equal(result.path, 'new.txt');
  assert.match(result.diff, /\+staged/);
  assert.match(result.diff, /\+unstaged/);
  assert.equal(result.truncated, false);
});

function pickAll(diff) {
  const parsed = model.parseUnifiedDiff(diff);
  return model.changedLineIndices(parsed);
}

test('staging every changed line of a file stages the file whole, and so does unstaging them', async () => {
  const repo = await makeRepo();
  fs.writeFileSync(path.join(repo, 'f.txt'), 'one\nTWO\nthree\nfour\n');
  const unstaged = await git.sideDiff(repo, 'f.txt', 'unstaged');
  assert.deepEqual(await git.stageLines(repo, 'f.txt', 'unstaged', unstaged.diffId, pickAll(unstaged.diff)), { whole: true });
  assert.equal(await git.runRaw(['show', ':f.txt'], repo), 'one\nTWO\nthree\nfour\n');
  const staged = await git.sideDiff(repo, 'f.txt', 'staged');
  assert.deepEqual(await git.stageLines(repo, 'f.txt', 'staged', staged.diffId, pickAll(staged.diff)), { whole: true });
  assert.equal(await git.runRaw(['show', ':f.txt'], repo), 'one\ntwo\nthree\n');
});

test('picked lines that git cannot apply say so, and name the side', async () => {
  const repo = await makeRepo({ files: { 'f.txt': 'a\nb\nc\nd\ne\nf\ng\nh\n' } });
  fs.writeFileSync(path.join(repo, 'f.txt'), 'A\nb\nc\nd\ne\nf\ng\nH\n');
  const diff = await git.sideDiff(repo, 'f.txt', 'unstaged');
  const first = pickAll(diff.diff).slice(0, 2);
  fakeGit('if [ "$1" = apply ]; then echo "error: patch does not apply" >&2; exit 1; fi\nexec "$REAL_GIT" "$@"');
  await assert.rejects(git.stageLines(repo, 'f.txt', 'unstaged', diff.diffId, first), /Could not stage these lines: error: patch does not apply/);
  process.env.PATH = realPath;
  await git.stageLines(repo, 'f.txt', 'unstaged', diff.diffId, first);
  const staged = await git.sideDiff(repo, 'f.txt', 'staged');
  fakeGit('if [ "$1" = apply ]; then echo "error: patch does not apply" >&2; exit 1; fi\nexec "$REAL_GIT" "$@"');
  await assert.rejects(git.stageLines(repo, 'f.txt', 'staged', staged.diffId, [pickAll(staged.diff)[0]]), /Could not unstage these lines/);
});

test('an untracked file that cannot go to the Trash is reported as failed, the others still go', async () => {
  const repo = await makeRepo({ files: { 'keep.txt': 'x\n' } });
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  fs.writeFileSync(path.join(repo, 'b.txt'), 'b\n');
  fs.writeFileSync(path.join(repo, 'c.txt'), 'c\n');
  const trash = async (abs) => {
    if (abs.endsWith('a.txt')) throw new Error('permission denied');
    if (abs.endsWith('b.txt')) throw new Error('');
    fs.rmSync(abs);
  };
  const result = await git.discardFiles(repo, null, { trash });
  assert.deepEqual(result, {
    restored: 0,
    trashed: 1,
    failed: [
      { path: 'a.txt', error: 'permission denied' },
      { path: 'b.txt', error: 'Error' },
    ],
    left: [],
  });
  assert.equal(fs.existsSync(path.join(repo, 'c.txt')), false);
});

test('a file under a plain file cannot be edited, and the error is the file system own', async () => {
  const repo = await makeRepo();
  await assert.rejects(git.readEditableFile(repo, 'f.txt/inside'), (error) => error.code === 'ENOTDIR');
  await assert.rejects(git.readEditableFile(repo, 'gone.txt'), (error) => error.code === 'MISSING');
});
