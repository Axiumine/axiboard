// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-uncommitted.ts: the Uncommitted Changes row over a git the test plays: the lines of tracked and untracked
// changes, a status too long for the buffer, and a git that does not answer. And the files of a comparison with the working
// tree, whose untracked files are counted the same way.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { buildUncommitted, workingTreeStatus } = require(srcPaths.file('git-graph-uncommitted'));
const realGit = require(srcPaths.file('git'));

const { parsePorcelain } = realGit;
const service = require(srcPaths.file('git-graph-service'));

// The git the repositories are made with: one at a fixed place, not looked up on the PATH.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-uncommitted-')));
  dirs.push(dir);
  return dir;
}

/** A git whose status is `status` and whose diff is `numstat` (or throws it, when it is an error). */
function git({ status, numstat = '', withRunRaw = true }) {
  const calls = [];
  const answer = async (args) => {
    calls.push(args);
    if (args.includes('status')) return status;
    if (numstat instanceof Error) throw numstat;
    return numstat;
  };
  return { calls, run: answer, ...(withRunRaw && { runRaw: answer }), parsePorcelain };
}

test('a clean working tree has no row', async () => {
  assert.equal(await buildUncommitted(git({ status: '' }), '/r'), null);
});

test('the lines of tracked changes come from the diff, with a rename read at its new name and a binary file with none', async () => {
  const numstat = ['3\t1\ta.txt', '-\t-\tb.bin', '1\t1\told.txt => moved.txt', '5\t5\t', '', 'x\ty\tz.txt'].join('\n');
  const status = ' M a.txt\0 M b.bin\0R  moved.txt\0old.txt\0UU both.txt\0A  staged.txt\0';
  const row = await buildUncommitted(git({ status, numstat }), '/r');
  assert.deepEqual(
    row.changes.map((c) => [c.path, c.insertions, c.deletions]),
    [
      ['a.txt', 3, 1],
      ['b.bin', 0, 0],
      ['moved.txt', 1, 1],
      ['both.txt', 0, 0],
      ['staged.txt', 0, 0],
    ],
  );
  assert.equal(row.changeCount, 5);
  assert.equal(row.stagedCount, 2, 'a conflict is not staged until it is resolved');
});

test('an untracked file has the lines of its text, and none when it is binary or too big', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'new.txt'), 'one\ntwo\nthree\n');
  fs.writeFileSync(path.join(dir, 'new.bin'), Buffer.from([0, 1, 2]));
  const row = await buildUncommitted(git({ status: '?? new.txt\0?? new.bin\0?? gone.txt\0', numstat: new Error('no HEAD') }), dir);
  assert.deepEqual(
    row.changes.map((c) => [c.path, c.status, c.insertions]),
    [
      ['new.txt', 'untracked', 3],
      ['new.bin', 'untracked', 0],
      ['gone.txt', 'untracked', 0],
    ],
  );
});

test('an untracked file the diff already knows is not counted again', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'known.txt'), 'a\nb\n');
  const row = await buildUncommitted(git({ status: '?? known.txt\0', numstat: '7\t0\tknown.txt\n' }), dir);
  assert.equal(row.changes[0].insertions, 7);
});

test('a diff that fails because there is no HEAD yet is no failure, but a git that does not answer is one', async () => {
  const row = await buildUncommitted(git({ status: 'A  a.txt\0', numstat: new Error('fatal: bad revision HEAD') }), '/r');
  assert.equal(row.changeCount, 1);
  const stalled = Object.assign(new Error('git diff did not answer within 60 s'), { code: 'ETIMEDOUT' });
  await assert.rejects(buildUncommitted(git({ status: 'A  a.txt\0', numstat: stalled }), '/r'), /did not answer/);
});

test('the status is read with the large buffer, again with the untracked folders as one entry when it does not fit, and by run when there is no runRaw', async () => {
  const overflow = Object.assign(new Error('maxBuffer'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  const calls = [];
  const runRaw = async (args, cwd, options) => {
    calls.push([args.at(-1), cwd, options.maxBuffer]);
    if (args.at(-1) === '--untracked-files=all') throw overflow;
    return '?? build/\0';
  };
  const fake = { run: async () => '', parsePorcelain, runRaw };
  assert.equal(await workingTreeStatus(fake, '/r'), '?? build/\0');
  assert.deepEqual(calls, [
    ['--untracked-files=all', '/r', 16 * 1024 * 1024],
    ['--untracked-files=normal', '/r', 16 * 1024 * 1024],
  ]);
  const plain = git({ status: ' M a\0', withRunRaw: false });
  assert.equal(await workingTreeStatus(plain, '/r'), ' M a\0');
  assert.equal(plain.calls[0].includes('--untracked-files=all'), true);
});

test('a file with no lines to count in an untracked list is listed with none, and a text file with its lines', { skip }, async () => {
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
  const repo = folder();
  const run = (...args) => spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
  run('init', '-q', '-b', 'main');
  run('-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'init');
  fs.writeFileSync(path.join(repo, 'text.txt'), 'one\ntwo\n');
  fs.writeFileSync(path.join(repo, 'blob.bin'), Buffer.from([1, 0, 2]));
  const head = run('rev-parse', 'HEAD').stdout.trim();
  const { files } = await service.getGitGraphCompareDetail(repo, head, null);
  assert.deepEqual(files.map((file) => [file.path, file.status, file.insertions]).sort(), [
    ['blob.bin', 'untracked', 0],
    ['text.txt', 'untracked', 2],
  ]);
});
