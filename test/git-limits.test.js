// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git.ts when git does not answer or answers too much: a git that stalls on a read ends in an error that says so (the Git tab
// shows it instead of spinning) and not in "no repository" or an empty list, a status longer than the old buffer is read, a
// folder with a huge untracked tree does not stop the tab.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const git = require(srcPaths.file('git'));
const changeActions = require('../shared/src/git-change-actions.ts');

// The git the repositories are made with: one at a fixed place, not looked up on the PATH.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';
const dirs = [];
afterEach(() => {
  mock.restoreAll();
  mock.timers.reset();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-limits-')));
  dirs.push(dir);
  return dir;
}

/**
 * Stands in for git: `answer(args)` is the stdout of a command that ends, or null for one that never answers. The children
 * it returns record what was done to them. Their calls and the children are given back.
 */
function standInGit(answer) {
  const calls = [];
  const children = [];
  mock.method(cp, 'execFile', (file, args, options, done) => {
    calls.push(args);
    const child = {
      killed: 0,
      stdin: { end() {} },
      kill() {
        child.killed += 1;
      },
    };
    children.push(child);
    const out = answer(args);
    if (out !== null) done(null, out, '');
    return child;
  });
  return { calls, children };
}

const turn = () => new Promise((resolve) => setImmediate(resolve));
async function untilStarted(calls, name) {
  while (!calls.some((args) => args.includes(name))) await turn();
}

test('a git that stalls on the first question is an error that says so, not a folder that is no repository', async () => {
  const { calls, children } = standInGit(() => null);
  mock.timers.enable({ apis: ['setTimeout'] });
  const pending = git.snapshot('/r');
  const caught = assert.rejects(pending, /^Error: git rev-parse did not answer within 60 s$/);
  mock.timers.tick(60000);
  await caught;
  assert.equal(children[0].killed, 1, 'the stalled git was killed');
  assert.equal(calls.length, 1);
});

test('a git that stalls on one of the reads of the snapshot fails it, not an empty list of commits', async () => {
  const { calls, children } = standInGit((args) => {
    if (args.includes('--is-inside-work-tree')) return 'true\n';
    return args[0] === 'log' ? null : '';
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  const pending = git.snapshot('/r');
  const caught = assert.rejects(pending, /git log did not answer within 300 s/);
  await untilStarted(calls, 'log');
  mock.timers.tick(300000);
  await caught;
  assert.equal(children.filter((child) => child.killed).length, 1, 'only the stalled one was killed');
});

test('where "no" is an answer, a git that does not answer is a no as before', async () => {
  const { calls } = standInGit(() => null);
  mock.timers.enable({ apis: ['setTimeout'] });
  const answers = Promise.all([git.isGitRepo('/r'), git.version(), git.isIgnored('/r', 'a.txt'), git.lastCommit('/r')]);
  await untilStarted(calls, 'check-ignore');
  mock.timers.tick(300000);
  assert.deepEqual(await answers, [false, null, null, null]);
});

test('a read that is a best effort still fails when git does not answer, so a list is never empty by a stall', async () => {
  const { calls } = standInGit(() => null);
  mock.timers.enable({ apis: ['setTimeout'] });
  const caught = assert.rejects(git.logWithParents('/r'), /git log did not answer/);
  await untilStarted(calls, 'log');
  mock.timers.tick(300000);
  await caught;
});

// A status whose answer is longer than the 4 MB every other command gets: 5600 untracked files, each a path of about 900 characters.
test('a checkout with a huge untracked tree has a snapshot, with no count of the lines of its files', { skip: skip || (process.platform === 'win32' && 'paths too long for Windows') }, async () => {
  const repo = tmp();
  spawnSync(GIT, ['init', '-q', '-b', 'main'], { cwd: repo });
  const deep = path.join(repo, ...['a', 'b', 'c'].map((letter) => letter.repeat(200)));
  fs.mkdirSync(deep, { recursive: true });
  for (let i = 0; i < 5600; i += 1) fs.writeFileSync(path.join(deep, `${String(i).padStart(5, '0')}${'f'.repeat(240)}`), 'one\n');
  const shown = await git.snapshot(repo);
  assert.equal(shown.git, true);
  assert.equal(shown.changes.length, 5600);
  assert.ok(shown.changes.every((change) => change.status === 'untracked'));
  assert.deepEqual(shown.stats, { insertions: 0, deletions: 0 });
});

test('with more untracked files than even the large buffer holds, the snapshot lists the untracked folders', async () => {
  const overflow = Object.assign(new Error('stdout maxBuffer length exceeded'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  const calls = [];
  mock.method(cp, 'execFile', (file, args, options, done) => {
    calls.push(args);
    if (args.includes('--is-inside-work-tree')) done(null, 'true\n', '');
    else if (args.includes('--untracked-files=all')) done(overflow, '', '');
    else if (args[0] === 'status') done(null, '?? build/\0', '');
    else done(null, '', '');
    return { stdin: { end() {} }, kill() {} };
  });
  const shown = await git.snapshot('/r');
  assert.deepEqual(
    shown.changes.map((change) => [change.path, change.status]),
    [['build/', 'untracked']],
  );
  assert.deepEqual(
    calls.filter((args) => args[0] === 'status').map((args) => args.at(-1)),
    ['--untracked-files=all', '--untracked-files=normal'],
  );
});

/**
 * A repository with a changed file, and a new folder that holds a file of its own and one that .gitignore leaves out; its
 * status is too long for the buffer. `inside` puts both under a tracked folder of that name: a/x.txt and a/newdir/.
 */
function repoWithBigStatus(inside = '') {
  const repo = tmp();
  const sh = (...args) => spawnSync(GIT, args, { cwd: repo });
  sh('init', '-q', '-b', 'main');
  sh('config', 'user.email', 'test@example.com');
  sh('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, '.gitignore'), '*.log\n');
  fs.mkdirSync(path.join(repo, inside), { recursive: true });
  fs.writeFileSync(path.join(repo, inside, 'a.txt'), 'a\n');
  sh('add', '-A');
  sh('commit', '-q', '-m', 'init');
  fs.writeFileSync(path.join(repo, inside, 'a.txt'), 'changed\n');
  fs.mkdirSync(path.join(repo, inside, 'build'));
  fs.writeFileSync(path.join(repo, inside, 'build', 'out.txt'), 'out\n');
  fs.writeFileSync(path.join(repo, inside, 'build', 'keep.log'), 'ignored, and worth keeping\n');
  const real = cp.execFile;
  const overflow = Object.assign(new Error('stdout maxBuffer length exceeded'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  mock.method(cp, 'execFile', (file, args, options, done) => (args.includes('--untracked-files=all') ? done(overflow, '', '') : real(file, args, options, done)));
  return repo;
}

const trashing = () => {
  const trashed = [];
  return {
    trashed,
    trash: async (abs) => {
      trashed.push(abs);
    },
  };
};

const LEFT_ONE = '1 folder with too many new files to list is left as it is.';

test('"discard all" puts the changed files back and leaves a folder of new files as it is when the list could not name its files', { skip }, async () => {
  const repo = repoWithBigStatus();
  const { trashed, trash } = trashing();
  const result = await git.discardFiles(repo, null, { trash });
  assert.deepEqual({ ...result, failed: [...result.failed], left: [...result.left] }, { restored: 1, trashed: 0, failed: [], left: ['build/'] });
  assert.deepEqual(trashed, [], 'nothing went to the Trash');
  assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'a\n', 'the changed file was put back');
  assert.equal(fs.readFileSync(path.join(repo, 'build', 'keep.log'), 'utf8'), 'ignored, and worth keeping\n');
  assert.equal(fs.readFileSync(path.join(repo, 'build', 'out.txt'), 'utf8'), 'out\n');
  // Nothing but the folder is left to discard: it says so, and touches nothing.
  await assert.rejects(git.discardFiles(repo, null, { trash }), new RegExp(`There are no changes to discard here\\. ${LEFT_ONE}`));
  await assert.rejects(git.discardFiles(repo, ['build'], { trash }), new RegExp(LEFT_ONE));
  assert.deepEqual(trashed, []);
  assert.equal(fs.readFileSync(path.join(repo, 'build', 'keep.log'), 'utf8'), 'ignored, and worth keeping\n');
});

test('a folder with a changed file and a new folder is discarded up to the new folder, which is named as left', { skip }, async () => {
  const repo = repoWithBigStatus('a');
  const { trashed, trash } = trashing();
  const snapshot = await git.snapshot(repo);
  assert.equal(snapshot.untrackedFolded, true);
  assert.deepEqual(snapshot.changes.map((change) => change.path).sort(), ['a/a.txt', 'a/build/']);
  // What the window and the phone ask, then send: the changed file, and the folder it leaves.
  const plan = changeActions.discardPlan(snapshot.changes, { path: 'a', dir: true }, snapshot.untrackedFolded);
  assert.deepEqual(plan.paths, ['a/a.txt']);
  assert.equal(plan.question.detail, `1 file goes back to the last staged or committed version; this cannot be undone. ${LEFT_ONE}`);
  const sent = await git.discardFiles(repo, plan.paths, { trash });
  assert.deepEqual({ ...sent, failed: [...sent.failed], left: [...sent.left] }, { restored: 1, trashed: 0, failed: [], left: [] });
  fs.writeFileSync(path.join(repo, 'a', 'a.txt'), 'changed again\n');
  // The folder itself, as a request from an older phone: the same answer, and the folder is named.
  const result = await git.discardFiles(repo, ['a'], { trash });
  assert.deepEqual({ ...result, failed: [...result.failed], left: [...result.left] }, { restored: 1, trashed: 0, failed: [], left: ['a/build/'] });
  assert.equal(fs.readFileSync(path.join(repo, 'a', 'a.txt'), 'utf8'), 'a\n');
  assert.equal(fs.readFileSync(path.join(repo, 'a', 'build', 'keep.log'), 'utf8'), 'ignored, and worth keeping\n');
  assert.deepEqual(trashed, []);
});

test('an older phone that asks for the folder entry itself among the files gets the files discarded and the folder left', { skip }, async () => {
  const repo = repoWithBigStatus();
  const { trashed, trash } = trashing();
  const result = await git.discardFiles(repo, ['a.txt', 'build/'], { trash });
  assert.deepEqual({ ...result, failed: [...result.failed], left: [...result.left] }, { restored: 1, trashed: 0, failed: [], left: ['build/'] });
  assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'a\n');
  assert.equal(fs.readFileSync(path.join(repo, 'build', 'keep.log'), 'utf8'), 'ignored, and worth keeping\n');
  assert.deepEqual(trashed, []);
});

test('a changed file is still discarded when the list is made of folders, and a folder entry is still ignored once agreed to', { skip }, async () => {
  const repo = repoWithBigStatus();
  const { trashed, trash } = trashing();
  const result = await git.discardFiles(repo, ['a.txt'], { trash });
  assert.deepEqual({ ...result, failed: [...result.failed], left: [...result.left] }, { restored: 1, trashed: 0, failed: [], left: [] });
  assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'a\n');
  assert.deepEqual(trashed, []);
  assert.deepEqual(await git.ignorePaths(repo, ['build/'], { folders: ['build/'] }), { patterns: ['/build/'], untracked: 0 });
});

test('a folder that git lists as one entry with every file named, a repository inside it, is still taken whole', { skip }, async () => {
  const repo = tmp();
  spawnSync(GIT, ['init', '-q', '-b', 'main'], { cwd: repo });
  fs.mkdirSync(path.join(repo, 'inner'));
  spawnSync(GIT, ['init', '-q', '-b', 'main'], { cwd: path.join(repo, 'inner') });
  fs.writeFileSync(path.join(repo, 'inner', 'f.txt'), 'f\n');
  const { trashed, trash } = trashing();
  const result = await git.discardFiles(repo, null, { trash });
  assert.equal(result.trashed, 1);
  assert.deepEqual(trashed, [path.join(repo, 'inner')]);
});
