// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git.ts: the branches that test/git.test.js and test/git.coverage.test.js leave out of its readers and parsers: the words of a
// git that fails with none, worktrees, branches, the commit and stash lists, the state of a checkout, the untracked
// files that are counted, and the diffs and staging of lines and files.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const git = require(srcPaths.file('git'));

const dirs = [];
const realPath = process.env.PATH;
const realPlatform = process.platform;
afterEach(() => {
  mock.restoreAll();
  process.env.PATH = realPath;
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix = 'axiboard-git-cov2-') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

async function makeRepo({ commit = true, files = { 'f.txt': 'one\ntwo\nthree\n' } } = {}) {
  const repo = tmp();
  await git.run(['init', '-q', '-b', 'main'], repo);
  await git.run(['config', 'user.email', 'test@example.com'], repo);
  await git.run(['config', 'user.name', 'Test'], repo);
  await git.run(['config', 'commit.gpgsign', 'false'], repo);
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

const write = (repo, name, text) => fs.writeFileSync(path.join(repo, name), text);
const setPlatform = (value) => Object.defineProperty(process, 'platform', { value, configurable: true });

test('a git that fails with no words of its own is named by its command, and keeps its exit code', async () => {
  mock.method(cp, 'execFile', (file, args, options, done) => done(Object.assign(new Error(''), { code: 7 }), '', ''));
  await assert.rejects(git.run(['status'], '/nowhere'), (error) => error.message === 'git status failed' && error.code === 7 && error.stderr === '');
  mock.restoreAll();
  mock.method(cp, 'execFile', (file, args, options, done) => done(Object.assign(new Error('spawn git EACCES'), { code: 'EACCES' }), '', ''));
  await assert.rejects(git.run(['status'], '/nowhere'), { message: 'spawn git EACCES', code: 'EACCES' });
});

test('a worktree list is read whatever its records end with, and a field before the first record is skipped', () => {
  const list = git.parseWorktreeList('HEAD stray\0worktree /a\0HEAD 1\0branch refs/heads/x\0\0worktree /b\0HEAD 2\0detached\0worktree /c');
  assert.deepEqual(
    list.map((w) => [w.path, w.head, w.branch, w.detached, w.isMain]),
    [
      ['/a', '1', 'x', false, true],
      ['/b', '2', '', true, false],
      ['/c', '', '', false, false],
    ],
  );
});

test('a worktree is moved with force, and removed though git cannot prune afterwards', async () => {
  const repo = await makeRepo();
  const wt = path.join(tmp(), 'wt');
  await git.run(['worktree', 'add', '-q', '-b', 'side', wt], repo);
  const moved = path.join(tmp(), 'moved');
  await git.worktreeMove(repo, wt, moved, { force: true });
  assert.equal(fs.existsSync(moved), true);
  fakeGit('if [ "$1" = worktree ] && [ "$2" = prune ]; then echo no >&2; exit 1; fi\nexec "$REAL_GIT" "$@"');
  await git.worktreeRemove(repo, moved);
  assert.equal(fs.existsSync(moved), false);
});

test('a remote branch of a remote that is not listed names the remote by its first folder', async () => {
  const repo = await makeRepo();
  await git.run(['update-ref', 'refs/remotes/ghost/feature', 'HEAD'], repo);
  assert.deepEqual(
    (await git.listBranches(repo)).remote.map((b) => [b.name, b.remote]),
    [['ghost/feature', 'ghost']],
  );
});

test('no branch is merged into a commit that has none of them, and a repository with no main or master has no default branch', async () => {
  const repo = await makeRepo();
  const orphan = await git.run(['commit-tree', 'HEAD^{tree}', '-m', 'orphan'], repo);
  assert.deepEqual(await git.mergedBranches(repo, orphan), []);
  await git.run(['branch', '-m', 'trunk'], repo);
  assert.equal(await git.defaultBranch(repo), '');
});

test('the last commit has its subject, an empty one when there is none, and null when git says nothing', async () => {
  const repo = await makeRepo();
  await git.run(['commit', '-q', '--allow-empty', '--allow-empty-message', '-m', ''], repo);
  assert.equal((await git.lastCommit(repo)).subject, '');
  fakeGit('exit 0');
  assert.equal(await git.lastCommit(repo), null);
});

test('a log line with no subject or stat, a repository with no commit and a limit of nothing are read as they are', async () => {
  assert.deepEqual(
    git.parseLogWithStat('\x1eaaa\u0000aa\u0000An\u0000100').map((c) => [c.hash, c.subject, c.files, c.time]),
    [['aaa', '', 0, 100000]],
  );
  assert.equal((await git.unpushedCommits(await makeRepo({ commit: false }))).kind, 'none');
  const unpushed = await git.unpushedCommits(await makeRepo(), { fallbackBase: 'main', limit: 0 });
  assert.deepEqual([unpushed.kind, unpushed.base, unpushed.total], ['local', 'main', 0]);
});

test('a rename with no source and a path in conflict are read from the status', () => {
  const changes = git.parsePorcelain('R  new.txt\0\0UU both.txt\0');
  assert.deepEqual(
    changes.map((c) => [c.path, c.oldPath, c.status]),
    [
      ['new.txt', null, 'renamed'],
      ['both.txt', null, 'conflicted'],
    ],
  );
});

test('a checkout says which operation is in progress, that it is detached, and a plain folder is no repository', async () => {
  assert.deepEqual(await git.snapshot(tmp()), { git: false });
  const repo = await makeRepo();
  for (const [name, operation] of [
    ['rebase-merge', 'rebase'],
    ['rebase-apply', 'rebase'],
    ['MERGE_HEAD', 'merge'],
    ['CHERRY_PICK_HEAD', 'cherry-pick'],
    ['REVERT_HEAD', 'revert'],
    ['BISECT_LOG', 'bisect'],
  ]) {
    const marker = path.join(repo, '.git', name);
    fs.writeFileSync(marker, '');
    assert.equal((await git.snapshot(repo, { commitLimit: 0 })).operation, operation, name);
    fs.rmSync(marker);
  }
  assert.equal((await git.snapshot(repo)).operation, null);
  await git.run(['checkout', '-q', '--detach'], repo);
  const detached = await git.snapshot(repo);
  assert.deepEqual([detached.detached, detached.branch], [true, '']);
  fakeGit('if [ "$1" = rev-parse ] && [ "$2" = --git-dir ]; then exit 1; fi\nexec "$REAL_GIT" "$@"');
  assert.equal((await git.snapshot(repo)).operation, null);
});

test('the lines of untracked files are counted for text only: not binary, not too big, not a folder, not a link that leads nowhere', async () => {
  const repo = await makeRepo();
  write(repo, 'no-newline.txt', 'a\nb');
  write(repo, 'newline.txt', 'a\nb\n');
  write(repo, 'empty.txt', '');
  fs.writeFileSync(path.join(repo, 'bin.dat'), Buffer.from([1, 0, 2]));
  write(repo, 'huge.txt', 'a\n'.repeat(1024 * 1024 + 1));
  await git.run(['init', '-q', path.join(repo, 'inner')], repo);
  if (process.platform !== 'win32') fs.symlinkSync('nowhere', path.join(repo, 'dangling'));
  assert.equal((await git.snapshot(repo)).stats.insertions, 4);
});

test('an untracked path that leads out of the checkout is not counted', async () => {
  const repo = await makeRepo();
  fakeGit('if [ "$1" = status ]; then printf "?? ../outside.txt\\0"; exit 0; fi\nexec "$REAL_GIT" "$@"');
  const snapshot = await git.snapshot(repo);
  assert.deepEqual([snapshot.changes.length, snapshot.stats.insertions], [1, 0]);
});

test('a file with no name, or a name with a NUL, is no file of the checkout', () => {
  assert.throws(() => git.safeRelativePath('/r', ''), /File path is required/);
});

test('on Windows the null device is NUL, in the diff of an untracked file and in its side diff', async () => {
  const repo = await makeRepo();
  write(repo, 'new.txt', 'n\n');
  fakeGit('if [ "$1" = diff ]; then echo "ran with $*"; exit 1; fi\nexec "$REAL_GIT" "$@"');
  setPlatform('win32');
  assert.match((await git.fileDiff(repo, 'new.txt')).diff, / -- NUL /);
  assert.match((await git.sideDiff(repo, 'new.txt', 'unstaged')).diff, / -- NUL new\.txt/);
});

test('a diff over 256 KB is cut and says so, and its lines cannot be staged in parts', async () => {
  const repo = await makeRepo();
  write(repo, 'big.txt', 'x\n'.repeat(150000));
  const file = await git.fileDiff(repo, 'big.txt');
  assert.equal(file.truncated, true);
  const side = await git.sideDiff(repo, 'big.txt', 'unstaged');
  assert.equal(side.truncated, true);
  await assert.rejects(git.stageLines(repo, 'big.txt', 'unstaged', side.diffId, [1]), /too long to stage in parts/);
});

test('a diff longer than the room git has for its answer is shown cut, on each side and against HEAD', async () => {
  const repo = await makeRepo();
  // Some 6 MB of diff: more than the 4 MB git's answer is given.
  write(repo, 'huge.txt', `${'x'.repeat(59)}\n`.repeat(100000));
  for (const read of [() => git.fileDiff(repo, 'huge.txt'), () => git.sideDiff(repo, 'huge.txt', 'unstaged')]) {
    const answer = await read();
    assert.equal(answer.truncated, true);
    assert.match(answer.diff, /^diff --git [\s\S]*\n… diff truncated by Axiboard …\n$/);
  }
  const side = await git.sideDiff(repo, 'huge.txt', 'unstaged');
  await assert.rejects(git.stageLines(repo, 'huge.txt', 'unstaged', side.diffId, [7]), /too long to stage in parts/);
  await git.run(['add', 'huge.txt'], repo);
  for (const read of [() => git.fileDiff(repo, 'huge.txt'), () => git.sideDiff(repo, 'huge.txt', 'staged')]) assert.equal((await read()).truncated, true);
  await git.run(['commit', '-qm', 'huge'], repo);
  write(repo, 'huge.txt', `${'y'.repeat(59)}\n`.repeat(100000));
  assert.equal((await git.sideDiff(repo, 'huge.txt', 'unstaged')).truncated, true);
});

test('a staged rename lists both of its paths in its diff', async () => {
  const repo = await makeRepo();
  await git.run(['mv', 'f.txt', 'g.txt'], repo);
  const side = await git.sideDiff(repo, 'g.txt', 'staged');
  assert.equal(side.change.oldPath, 'f.txt');
  assert.match(side.diff, /rename from f\.txt/);
});

test('every changed line of a renamed file that is not staged yet stages the file under both of its names', async () => {
  const repo = await makeRepo();
  fs.renameSync(path.join(repo, 'f.txt'), path.join(repo, 'g.txt'));
  await git.run(['add', '-N', 'g.txt'], repo);
  const side = await git.sideDiff(repo, 'g.txt', 'unstaged');
  assert.equal(side.change.oldPath, 'f.txt');
  const changed = side.diff
    .split('\n')
    .map((line, i) => [line, i])
    .filter(([line]) => /^\+[^+]/.test(line))
    .map(([, i]) => i);
  assert.deepEqual(await git.stageLines(repo, 'g.txt', 'unstaged', side.diffId, changed), { whole: true });
  assert.equal(await git.run(['diff', '--cached', '--name-status'], repo), 'R100\tf.txt\tg.txt');
});

test('lines that are not picked, or a change that has no lines to pick, are refused', async () => {
  const repo = await makeRepo({ files: { 'f.txt': 'one\ntwo\n', 'bin.dat': 'a\0b' } });
  write(repo, 'f.txt', 'one\nTWO\n');
  write(repo, 'bin.dat', 'a\0c');
  const text = await git.sideDiff(repo, 'f.txt', 'unstaged');
  await assert.rejects(git.stageLines(repo, 'f.txt', 'unstaged', text.diffId, 'none'), /Pick the lines to stage first/);
  const binary = await git.sideDiff(repo, 'bin.dat', 'unstaged');
  await assert.rejects(git.stageLines(repo, 'bin.dat', 'unstaged', binary.diffId, [1]), /can only be staged as a whole file/);
});

test('staging needs files with a name, and before the first commit unstaging every file empties the index', async () => {
  const repo = await makeRepo();
  await assert.rejects(git.stageFiles(repo, [], true), /No files to stage/);
  await assert.rejects(git.stageFiles(repo, 'f.txt', true), /No files to stage/);
  await assert.rejects(git.stageFiles(repo, [''], true), /File path is required/);
  await assert.rejects(git.stageFiles(repo, ['a\0b'], true), /File path is required/);
  const fresh = await makeRepo({ commit: false });
  await git.stageFiles(fresh, null, true);
  assert.equal(await git.run(['diff', '--cached', '--name-only'], fresh), 'f.txt');
  await git.stageFiles(fresh, null, false);
  assert.equal(await git.run(['diff', '--cached', '--name-only'], fresh), '');
});

test('discarding needs files, and an untracked one needs a way to the Trash; a git that cannot restore says which command', async () => {
  const repo = await makeRepo();
  await assert.rejects(git.discardFiles(repo, []), /No files to discard/);
  write(repo, 'u.txt', 'u\n');
  await assert.rejects(git.discardFiles(repo, ['u.txt']), /cannot be moved to the Trash here/);
  write(repo, 'f.txt', 'changed\n');
  fakeGit('case "$*" in *restore*) exit 5;; esac\nexec "$REAL_GIT" "$@"');
  await assert.rejects(git.discardFiles(repo, ['f.txt']), (error) => error.message === 'git --literal-pathspecs failed' && error.code === 5);
});
