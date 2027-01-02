// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of the app's own merge queue engine (src/main/merge-queue/native): its lock, its files, the
// configuration it reads, the checks it runs and the worktrees it takes away.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ownGitConfig, git, makeRepo, commit } = require('../testing/merge-queue-repo');
ownGitConfig();

const { runGit } = require('../src/main/factory/git-run');
const { isLocked, lock, tryLock } = require('../src/main/merge-queue/native/lock');
const { readEvents, readState, setAsideCut, updateState } = require('../src/main/merge-queue/native/store');
const { findConfig, parseConfig } = require('../src/main/merge-queue/native/config');
const { defaultPrograms, endChecks, runCheck } = require('../src/main/merge-queue/native/check-run');
const { openRepo, say } = require('../src/main/merge-queue/native/repo');
const { makeScratch, removeScratch } = require('../src/main/merge-queue/native/scratch');

const temporary = (t) => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mq-parts-')));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const node = (script) => `"${process.execPath}" -e "${script}"`;
const check = (command, extra = {}) => ({ command, cwd: os.tmpdir(), timeoutMs: 60_000, signal: undefined, ...extra });
/** A process id that was one and is no more. */
const deadPid = () => cp.spawnSync(process.execPath, ['-e', '']).pid;

test('one holds the lock at a time; an owner that died or went quiet does not count', async (t) => {
  const folder = path.join(temporary(t), 'lock');
  assert.equal(isLocked(folder), false);
  const held = tryLock(folder);
  assert.equal(tryLock(folder), null);
  assert.equal(isLocked(folder), true);
  await assert.rejects(lock(folder, 60), { code: 'busy' });
  held.release();
  assert.equal(isLocked(folder), false);

  const dead = path.join(folder, `${deadPid()}-a`);
  fs.writeFileSync(dead, '');
  const quiet = path.join(folder, `${process.pid}-b`);
  fs.writeFileSync(quiet, '');
  fs.utimesSync(quiet, new Date(0), new Date(0));
  (await lock(folder)).release();
  assert.deepEqual(fs.readdirSync(folder), []);

  // A process of another user is alive too.
  t.mock.method(process, 'kill', () => {
    throw Object.assign(new Error('not yours'), { code: 'EPERM' });
  });
  fs.writeFileSync(path.join(folder, '1-c'), '');
  assert.equal(tryLock(folder), null);
  // One that goes while it is looked at does not count.
  t.mock.method(fs, 'statSync', () => {
    throw new Error('gone');
  });
  assert.equal(isLocked(folder), false);
});

test('the holder touches its file, and does not mind when the folder has gone', async (t) => {
  const folder = path.join(temporary(t), 'lock');
  const held = tryLock(folder, 10);
  const file = path.join(folder, fs.readdirSync(folder)[0]);
  fs.utimesSync(file, new Date(0), new Date(0));
  await wait(60);
  assert.ok(fs.statSync(file).mtimeMs > 0);
  fs.rmSync(folder, { recursive: true });
  await wait(30);
  held.release();
});

test('the state is written whole, only when it changes; a broken one is said', async (t) => {
  const dir = temporary(t);
  const file = path.join(dir, 'state.json');
  assert.equal(readState(dir).paused, false);
  await updateState(dir, () => {});
  assert.equal(fs.existsSync(file), false);
  await updateState(dir, (state) => {
    state.batches = 1;
  });
  const before = fs.statSync(file).mtimeMs;
  await updateState(dir, () => {});
  assert.equal(fs.statSync(file).mtimeMs, before);

  // Another program holds the file for a moment, then for good, then the disk is full.
  const rename = fs.renameSync;
  let refusals = 2;
  let code = 'EPERM';
  const mocked = t.mock.method(fs, 'renameSync', (from, to) => {
    if (refusals-- > 0) throw Object.assign(new Error('refused'), { code });
    rename(from, to);
  });
  await updateState(dir, (state) => {
    state.paused = true;
  });
  assert.equal(readState(dir).paused, true);
  for (const [times, kind] of [
    [1000, 'EBUSY'],
    [1, 'ENOSPC'],
  ]) {
    [refusals, code] = [times, kind];
    await assert.rejects(
      updateState(dir, (state) => {
        state.paused = false;
      }),
      /refused/,
    );
  }
  mocked.mock.restore();

  for (const broken of ['{', '{"version":2,"entries":[]}', '{"version":1}', 'null']) {
    fs.writeFileSync(file, broken);
    assert.throws(() => readState(dir), { code: 'failed' }, broken);
  }
  fs.rmSync(file);
  fs.mkdirSync(file);
  assert.throws(() => readState(dir), { code: 'EISDIR' });
});

test('the state reaches the disk before it takes the place of the old one', async (t) => {
  const dir = temporary(t);
  const calls = [];
  const { fsyncSync, renameSync } = fs;
  t.mock.method(fs, 'fsyncSync', (file) => {
    calls.push('sync');
    fsyncSync(file);
  });
  t.mock.method(fs, 'renameSync', (from, to) => {
    calls.push('rename');
    renameSync(from, to);
  });
  await updateState(dir, (state) => {
    state.paused = true;
  });
  assert.deepEqual(calls, ['sync', 'rename']);
});

test('a cut state that another operation has set aside meanwhile is not set aside again', async (t) => {
  const dir = temporary(t);
  await setAsideCut(dir);
  fs.writeFileSync(path.join(dir, 'state.json'), '{');
  await Promise.all([setAsideCut(dir), setAsideCut(dir)]);
  assert.equal(readEvents(dir).length, 1);
  assert.equal(fs.readdirSync(dir).filter((name) => name.startsWith('state.unreadable-')).length, 1);
});

test('the events lose their older half when they grow too big, and a cut line is left out', async (t) => {
  const dir = temporary(t);
  const add = (count, detail) =>
    updateState(dir, (_state, emit) => {
      for (let i = 0; i < count; i++) emit({ kind: 'submitted', entryId: `${detail[0]}${i}`, detail });
    });
  await add(1, 'a'.repeat(1000));
  await add(400, 'b'.repeat(1000));
  await add(200, 'c'.repeat(1000));
  const events = readEvents(dir);
  assert.ok(events.length > 200 && events.length < 500, String(events.length));
  assert.equal(events.at(-1).entryId, 'c199');
  assert.ok(fs.statSync(path.join(dir, 'events.jsonl')).size < 512 * 1024);
  fs.appendFileSync(path.join(dir, 'events.jsonl'), '{"kind":1}\n{"at":2}\n{"ki');
  assert.equal(readEvents(dir).length, events.length);
});

test('old entries that are over are forgotten, a cancelled one only when nothing waits for it', async (t) => {
  const dir = temporary(t);
  const entry = (id, extra) => ({ id, state: 'landed', reason: null, after: [], finishedAt: 1, ...extra });
  await updateState(dir, (state) => {
    state.entries = [...Array.from({ length: 205 }, (_, i) => entry(`l${i}`, { finishedAt: i })), entry('gone', { state: 'rejected', reason: 'cancelled' }), entry('waited', { state: 'rejected', reason: 'cancelled' }), entry('child', { state: 'queued', after: ['waited'] })];
  });
  const ids = readState(dir).entries.map((one) => one.id);
  assert.equal(ids.length, 202);
  assert.deepEqual([ids.includes('l0'), ids.includes('l5'), ids.includes('gone'), ids.includes('waited')], [false, true, false, true]);

  // An abandoned one that something still waits for is not forgotten either: it would count as landed.
  await updateState(dir, (state) => {
    state.entries.push(entry('old', { state: 'rejected', reason: 'abandoned', finishedAt: -1 }), entry('next', { state: 'queued', after: ['old'] }));
  });
  assert.ok(readState(dir).entries.some((one) => one.id === 'old'));
});

test('the check and the settings are read from the .mq.toml, or why they cannot be', () => {
  const gate = '[[gates]]\nname = "g"\nrun = "r"\n';
  assert.deepEqual(parseConfig(gate), {
    strategy: 'cherry-pick',
    approve: false,
    batchSize: 4,
    adaptive: true,
    ownerTtlMs: 1800000,
    gates: [{ name: 'g', run: 'r', timeoutMs: 1800000 }],
  });
  const full = parseConfig(`[queue]\nstrategy = "merge"\npush_policy = "approve"\nbatch_size = 2.5\nadaptive_batch = false\nowner_ttl_secs = 5\n${gate}timeout_secs = 3\n`);
  assert.deepEqual([full.strategy, full.approve, full.batchSize, full.adaptive, full.ownerTtlMs, full.gates[0].timeoutMs], ['merge', true, 2, false, 5000, 3000]);
  assert.throws(() => parseConfig(null), { code: 'not-configured' });
  for (const text of ['[queue', '[queue]\n', 'gates = []\n', 'gates = 1\n', '[[gates]]\nname = "g"\n', '[[gates]]\nrun = "r"\n', '[[gates]]\nname = "g"\nrun = " "\n']) {
    assert.throws(() => parseConfig(text), { code: 'invalid-config' }, text);
  }
});

test('the target and the trusted configuration are found', async () => {
  const repo = makeRepo();
  const opened = await openRepo(runGit, repo.root);
  assert.deepEqual(await findConfig(opened), { target: 'main', text: null });
  // A local file says where to land; the one committed there is trusted over it.
  fs.writeFileSync(path.join(repo.root, '.mq.toml'), '[queue]\ntarget_branch = "side"\n');
  assert.deepEqual(await findConfig(opened), { target: 'side', text: '[queue]\ntarget_branch = "side"\n' });
  fs.rmSync(path.join(repo.root, '.mq.toml'));
  commit(repo.root, { '.mq.toml': '[queue]\n' }, 'config');
  git(repo.root, 'push', '--quiet', 'origin', 'main');
  assert.deepEqual(await findConfig(opened), { target: 'main', text: '[queue]\n' });
  const nowhere = { ...opened, git: async () => ({ code: 1, stdout: '', stderr: '' }) };
  // Without git's answers only the local file is left.
  assert.deepEqual(await findConfig(nowhere), { target: '', text: '[queue]\n' });
  await assert.rejects(say(nowhere.git, repo.root, ['-c', 'a=b', 'push']), { code: 'failed', message: 'git push failed: ' });
  await assert.rejects(openRepo(runGit, os.tmpdir()), { code: 'not-a-repo' });
});

test('a check says how it ended, and keeps the end of its output', async () => {
  const begun = [];
  const programs = { ...defaultPrograms(), started: (pid) => begun.push(pid) };
  const passed = await runCheck(programs, check(node('console.log(process.env.NO_COLOR, process.env.MQ_SESSION)'), {}));
  assert.deepEqual([passed.code, passed.timedOut, passed.stopped, passed.log.trim()], [0, false, false, '1 undefined']);
  const failed = await runCheck(programs, check(node('console.error(7); process.exit(3)')));
  assert.deepEqual([failed.code, failed.log.trim()], [3, '7']);
  assert.ok(begun.length === 2 && begun.every((pid) => pid > 0));
  const long = await runCheck(programs, check(node('process.stdout.write(Buffer.alloc(1500000, 97).toString())')));
  assert.equal(long.log.length, 1024 * 1024);
});

test('a check without a PATH still gets one', { skip: process.platform === 'win32' && 'sh syntax' }, async () => {
  const done = await runCheck(defaultPrograms('linux', {}), check('echo "$PATH"'));
  assert.ok(done.log.trim().length > 0);
});

test('a check that is out of time or stopped goes with what it started', async () => {
  const programs = { ...defaultPrograms(), graceMs: 200 };
  const slow = node('setTimeout(() => {}, 60000)');
  assert.equal((await runCheck(programs, check(slow, { timeoutMs: 200 }))).timedOut, true);
  const controller = new AbortController();
  const running = runCheck(programs, check(slow, { signal: controller.signal }));
  controller.abort();
  assert.equal((await running).stopped, true);
  assert.equal((await runCheck(programs, check(slow, { signal: controller.signal }))).stopped, true);
  const left = runCheck(programs, check(slow));
  endChecks();
  assert.notEqual((await left).code, 0);
});

test('what a check leaves in the background does not hold the queue', { skip: process.platform === 'win32' && 'sh syntax' }, async () => {
  const started = Date.now();
  const done = await runCheck(defaultPrograms(), check('sleep 30 & echo left'));
  assert.deepEqual([done.code, done.log.trim()], [0, 'left']);
  assert.ok(Date.now() - started < 10000);
});

test('on Windows the check goes to the command processor, and is ended with its tree', async () => {
  const spawned = [];
  const spawn = (file, args, options) => {
    const child = Object.assign(new EventEmitter(), { pid: undefined, kill: () => true });
    spawned.push({ file, args, options, child });
    return child;
  };
  const programs = { platform: 'win32', env: { Path: 'C:\\bin' }, spawn, graceMs: 10 };
  const running = runCheck(programs, check('a && b'));
  const [{ file, args, options, child }] = spawned;
  assert.deepEqual([file, args, options.windowsVerbatimArguments, options.detached], ['cmd.exe', ['/d', '/s', '/c', '"a && b"'], true, false]);
  assert.deepEqual([options.env.Path, options.env.PATH], ['C:\\bin', undefined]);
  endChecks();
  child.emit('error', new Error('no such program'));
  child.emit('close');
  const ended = await running;
  assert.deepEqual([ended.code, ended.log], [null, '\nno such program']);

  const other = runCheck({ ...programs, env: { ComSpec: 'other.exe' } }, check('c', { timeoutMs: 5 }));
  assert.equal(spawned[1].file, 'other.exe');
  assert.equal((await other).timedOut, true);
});

test('a worktree of a drain that died is taken away; one that will not go waits', async (t) => {
  const repo = await openRepo(runGit, makeRepo().root);
  await removeScratch(repo);
  const made = await makeScratch(repo, 'HEAD');
  const half = path.join(repo.dir, 'work-half');
  fs.mkdirSync(half);
  await removeScratch(repo);
  assert.deepEqual([fs.existsSync(made), fs.existsSync(half)], [false, false]);
  fs.mkdirSync(half);
  t.mock.method(fs, 'rmSync', () => {
    throw Object.assign(new Error('held'), { code: 'EBUSY' });
  });
  await removeScratch(repo);
  assert.equal(fs.existsSync(half), true);
  t.mock.restoreAll();
  await removeScratch(repo);
  assert.equal(fs.existsSync(half), false);
});
