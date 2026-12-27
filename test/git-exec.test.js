// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-exec.ts: how git is started. A command that only reads has a time limit, and the one that does not answer is killed
// and says so; a command that runs hooks, talks to a remote or copies a tree has none. No git waits for its input, and a
// status with more untracked files than the buffer holds is read again with the untracked folders as one entry each.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { waitUntil } = require('../testing/wait-until');

const exec = require(srcPaths.file('git-exec'));

const dirs = [];
const realPath = process.env.PATH;
afterEach(() => {
  mock.restoreAll();
  mock.timers.reset();
  process.env.PATH = realPath;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-exec-')));
  dirs.push(dir);
  return dir;
}

/** Puts a `git` of this script first on the PATH. */
function fakeGit(script) {
  const bin = tmp();
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${realPath}`;
}

const execute = (args, options) => new Promise((resolve) => exec.execGit(args, tmp(), (err, stdout, stderr) => resolve({ err, stdout, stderr }), options));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const skipWindows = { skip: process.platform === 'win32' && 'a shell script stands in for git' };

test('the commands that only read are the ones with a time limit, whatever options come before their name', () => {
  const reads = [
    ['--version'],
    ['rev-parse', 'HEAD'],
    ['rev-list', '--count', 'HEAD'],
    ['log', '-1'],
    ['show', 'HEAD:a'],
    ['diff', '--cached'],
    ['status', '--porcelain'],
    ['blame', '-L', '1,5', 'a'],
    ['for-each-ref'],
    ['ls-files', '-z'],
    ['cat-file', '--filters', ':a'],
    ['check-ignore', '-q', 'a'],
    ['check-ref-format', '--branch', 'x'],
    ['worktree', 'list', '--porcelain', '-z'],
    ['stash', 'list'],
    ['remote'],
    ['remote', '-v'],
    ['config', '--list', '--includes', '-z'],
    ['config', '--local', '--get', 'user.name'],
    ['config', '-z', '-f', '.gitmodules', '--get-regexp', 'x'],
    ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'],
    ['-c', 'core.quotepath=false', '--no-optional-locks', 'diff', '--numstat'],
    ['-C', '/x', '--literal-pathspecs', 'ls-files'],
  ];
  for (const args of reads) assert.equal(exec.readsLocally(args), true, args.join(' '));
  const others = [
    [],
    ['--no-optional-locks'],
    ['-c', 'a=b'],
    ['commit', '-m', 'x'],
    ['merge', 'x'],
    ['rebase', 'x'],
    ['checkout', 'x'],
    ['fetch'],
    ['pull'],
    ['push'],
    ['clone', 'a', 'b'],
    ['ls-remote', 'origin'],
    ['init'],
    ['add', '-A'],
    ['reset'],
    ['restore', 'a'],
    ['apply', '-'],
    ['branch', '-d', 'x'],
    ['worktree', 'add', 'p'],
    ['worktree', 'remove', 'p'],
    ['worktree'],
    ['stash', 'push'],
    ['remote', 'add', 'a', 'b'],
    ['remote', 'remove', 'a'],
    ['config', 'user.name', 'x'],
    ['symbolic-ref', 'HEAD', 'refs/heads/x'],
    ['--bogus', 'status'],
  ];
  for (const args of others) assert.equal(exec.readsLocally(args), false, args.join(' '));
});

test('a command that only reads and does not answer in time is killed, and the error says git did not answer', skipWindows, async () => {
  const pidFile = path.join(tmp(), 'pid');
  fakeGit(`echo $$ > '${pidFile}'\nexec sleep 30`);
  const { err } = await execute(['status'], { readTimeoutMs: 1000 });
  assert.equal(err.code, exec.TIMEOUT_CODE);
  assert.equal(err.message, 'git status did not answer within 1 s');
  assert.equal(exec.didNotAnswer(err), true);
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.ok(await waitUntil(() => !alive(pid), { timeout: 5000, interval: 10 }), 'the process of the stalled git is gone');
});

test('what is given as input reaches git, also one that ends before reading it', skipWindows, async () => {
  fakeGit('cat');
  assert.equal((await execute(['rev-list', '--stdin'], { input: 'a\nb' })).stdout, 'a\nb');
  fakeGit('exit 3');
  const early = await execute(['rev-list', '--stdin'], { input: 'x'.repeat(1 << 20) });
  assert.equal(early.err.code, 3);
});

test('a command that runs hooks, talks to a remote or copies a tree is not killed by the limit', skipWindows, async () => {
  fakeGit('sleep 0.3\necho done');
  for (const args of [['commit', '-m', 'x'], ['worktree', 'add', 'p'], ['push'], ['fetch'], ['merge', 'x'], ['clone', 'a', 'b']]) {
    const { err, stdout } = await execute(args, { readTimeoutMs: 20 });
    assert.equal(err, null, args[0]);
    assert.equal(stdout.trim(), 'done');
  }
});

test('a command that reads and ends in time is answered once, and its limit is dropped', skipWindows, async () => {
  fakeGit('echo answer');
  const clears = [];
  const realClearTimeout = global.clearTimeout;
  mock.method(global, 'clearTimeout', (timer) => {
    clears.push(timer);
    realClearTimeout(timer);
  });
  const { err, stdout } = await execute(['status']);
  assert.deepEqual([err, stdout.trim()], [null, 'answer']);
  assert.equal(clears.filter(Boolean).length, 1, 'the timer of the limit was cleared');
});

test('a git that fails after the limit was reached is not heard twice', skipWindows, async () => {
  fakeGit('exec sleep 30');
  const heard = [];
  exec.execGit(['status'], tmp(), (err) => heard.push(err.code), { readTimeoutMs: 20 });
  await waitUntil(() => heard.length > 0, { timeout: 5000, interval: 10 });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(heard, [exec.TIMEOUT_CODE]);
});

test('the limit of a quick read is a minute, and run, runRaw and runCapture reject with the error when it is over', skipWindows, async () => {
  fakeGit('exec sleep 30');
  mock.timers.enable({ apis: ['setTimeout'] });
  for (const call of [() => exec.run(['rev-parse', 'HEAD'], tmp()), () => exec.runRaw(['for-each-ref'], tmp()), () => exec.runCapture(['rev-list', 'HEAD'], tmp())]) {
    const pending = call();
    const caught = assert.rejects(pending, (error) => error.code === 'ETIMEDOUT' && /^git [\w-]+ did not answer within 60 s$/.test(error.message));
    mock.timers.tick(exec.GIT_READ_TIMEOUT_MS - 1);
    mock.timers.tick(1);
    await caught;
  }
  assert.equal(exec.GIT_READ_TIMEOUT_MS, 60000);
});

test('a read that goes through a history or a tree has five minutes, which a log --follow, a status and a big diff can need', skipWindows, async () => {
  fakeGit('exec sleep 30');
  mock.timers.enable({ apis: ['setTimeout'] });
  const reads = [
    ['log', '--follow', '--', 'a'],
    ['status', '--porcelain'],
    ['ls-files', '--others'],
    ['diff', 'HEAD'],
    ['show', 'HEAD'],
    ['blame', 'a'],
    ['cat-file', '-p', 'HEAD:a'],
    ['-C', '.', '--no-optional-locks', 'log'],
  ];
  for (const args of reads) {
    let heard = null;
    exec.execGit(args, tmp(), (err) => {
      heard = err;
    });
    mock.timers.tick(exec.GIT_READ_TIMEOUT_MS * 4 + 59_999);
    assert.equal(heard, null, `${args.join(' ')} is still running after four minutes and a bit`);
    mock.timers.tick(1);
    assert.equal(heard.code, exec.TIMEOUT_CODE, args.join(' '));
    assert.match(heard.message, /^git [\w-]+ did not answer within 300 s$/);
  }
  assert.equal(exec.GIT_LONG_READ_TIMEOUT_MS, 300000);
});

test('a git that cannot be started, or that is stood in for and answers at once, is heard as it answers', async () => {
  mock.method(cp, 'execFile', (file, args, options, done) => done(Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' }), '', ''));
  await assert.rejects(exec.run(['status'], '/nowhere'), { message: 'spawn git ENOENT', code: 'ENOENT' });
  mock.restoreAll();
  mock.method(cp, 'execFile', (file, args, options, done) => done(Object.assign(new Error(''), { code: 7 }), '', ''));
  await assert.rejects(exec.run(['status'], '/nowhere'), (error) => error.message === 'git status failed' && error.code === 7 && error.stderr === '');
  mock.restoreAll();
  mock.method(cp, 'execFile', (file, args, options, done) => done(new Error('killed by a signal'), '', ''));
  await assert.rejects(exec.run(['status'], '/nowhere'), (error) => error.message === 'killed by a signal' && !('code' in error));
  mock.restoreAll();
  mock.method(cp, 'execFile', (file, args, options, done) => {
    done(null, ' out \n', '');
    return {
      stdin: { end() {} },
      kill() {
        throw new Error('nothing to kill');
      },
    };
  });
  assert.equal(await exec.run(['status'], '/nowhere'), 'out');
});

test('runCapture keeps both streams, and rejects with what git failed with', skipWindows, async () => {
  fakeGit('echo out\necho err >&2');
  assert.deepEqual(await exec.runCapture(['worktree', 'prune'], tmp()), { stdout: 'out\n', stderr: 'err\n' });
  fakeGit('exit 2');
  await assert.rejects(exec.runCapture(['worktree', 'prune'], tmp()), (error) => error.message === 'Command failed: git worktree prune' && error.code === 2 && error.stderr === '');
});

test('no git waits for input: its standard input is closed, for a read and for a command that is not', skipWindows, async () => {
  fakeGit('cat >/dev/null\necho ended');
  for (const args of [['status'], ['commit']]) {
    const { err, stdout } = await execute(args);
    assert.deepEqual([err, stdout.trim()], [null, 'ended'], args[0]);
  }
});

test('git is never asked for a password at a terminal', skipWindows, async () => {
  fakeGit('echo "$GIT_TERMINAL_PROMPT $GIT_OPTIONAL_LOCKS $LC_ALL"');
  assert.equal(await exec.run(['status'], tmp()), '0 0 C');
});

test("the room of git's answer is 4 MB, or what the call asks for", skipWindows, async () => {
  fakeGit('head -c 5000000 /dev/zero | tr "\\0" a');
  await assert.rejects(exec.runRaw(['status'], tmp()), (error) => error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER');
  assert.equal((await exec.runRaw(['status'], tmp(), { maxBuffer: 6000000 })).length, 5000000);
});

test('runWithInput gives git its input and tells how it failed', skipWindows, async () => {
  fakeGit('if [ "$1" = fail ]; then echo "no way" >&2; exit 3; fi\ncat');
  assert.equal(await exec.runWithInput(['apply'], tmp(), 'the patch'), 'the patch');
  await assert.rejects(exec.runWithInput(['fail'], tmp(), ''), (error) => error.message === 'no way' && error.code === 3 && error.stderr.trim() === 'no way');
  fakeGit('exit 4');
  await assert.rejects(exec.runWithInput(['apply'], tmp(), ''), { message: 'git apply failed', code: 4 });
  process.env.PATH = path.join(tmp(), 'no-git-here');
  await assert.rejects(exec.runWithInput(['apply'], tmp(), 'x'), { code: 'ENOENT' });
});

test('a status that does not fit the buffer is read again with the untracked folders as one entry each', async () => {
  const calls = [];
  const full = ['status', '--porcelain=v1', '-z', '--untracked-files=all'];
  const overflow = Object.assign(new Error('stdout maxBuffer length exceeded'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  const read = async (args, cwd, options) => {
    calls.push([args, cwd, options.maxBuffer]);
    if (args.includes('--untracked-files=all')) throw overflow;
    return '?? dir/\0';
  };
  assert.equal(await exec.readStatus(read, full, '/r'), '?? dir/\0');
  assert.deepEqual(calls, [
    [full, '/r', 16 * 1024 * 1024],
    [['status', '--porcelain=v1', '-z', '--untracked-files=normal'], '/r', 16 * 1024 * 1024],
  ]);
  calls.length = 0;
  assert.equal(
    await exec.readStatus(
      async (args) => {
        calls.push(args);
        return 'all';
      },
      full,
      '/r',
    ),
    'all',
  );
  assert.equal(calls.length, 1, 'a status that fits is read once');
  await assert.rejects(
    exec.readStatus(
      async () => {
        throw new Error('fatal: not a git repository');
      },
      full,
      '/r',
    ),
    /not a git repository/,
  );
  await assert.rejects(
    exec.readStatus(
      async () => {
        throw null;
      },
      full,
      '/r',
    ),
    (error) => error === null,
  );
  await assert.rejects(
    exec.readStatus(
      async () => {
        throw overflow;
      },
      ['status', '-z'],
      '/r',
    ),
    overflow,
  );
});

test('a status says whether its untracked files are named one by one, or each untracked folder is one entry', async () => {
  const full = ['status', '--porcelain=v1', '-z', '--untracked-files=all'];
  const overflow = Object.assign(new Error('stdout maxBuffer length exceeded'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  assert.deepEqual(await exec.readStatusList(async () => '?? a\0', full, '/r'), { text: '?? a\0', whole: true });
  const read = async (args) => (args.includes('--untracked-files=all') ? Promise.reject(overflow) : '?? dir/\0');
  assert.deepEqual(await exec.readStatusList(read, full, '/r'), { text: '?? dir/\0', whole: false });
});
