// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph.ts, the watch of a Mercurial repository: git's change event when the graph moves or the status does,
// one watch per folder, one status at a time, and the sweep of the watches nobody looks at.
const srcPaths = require('../testing/paths');
const { test, after, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const EventEmitter = require('node:events');
const fs = require('fs');
const path = require('path');
const { skip, hg, newRepo, folder, write, commit, cleanup } = require('../testing/hg-graph-repo');
const { waitUntil } = require('../testing/wait-until');

const graph = require(srcPaths.file('hg-graph'));

const CHANNEL = 'git-graph-repo-changed';
const realPlatform = process.platform;
const setPlatform = (value) => Object.defineProperty(process, 'platform', { value, configurable: true });

after(cleanup);
afterEach(() => {
  graph.stopAllRepoWatches();
  setPlatform(realPlatform);
  mock.restoreAll();
});

function setup(extra = {}) {
  const events = [];
  const infos = [];
  graph.init({
    send: (...args) => events.push(args),
    log: { info: (...args) => infos.push(args) },
    repoWatchPollMs: 20,
    repoWatchDebounceMs: 10,
    repoWatchStatusDebounceMs: 10,
    // Linux's slow beat, out of the way of the tests that count statuses.
    repoWatchStatusBeatMs: 600_000,
    repoWatchIdleSweepMs: 60_000,
    repoWatchIdleMaxMs: 600_000,
    ...extra,
  });
  return { events, infos };
}

/** hg as it is, counting the `hg status` calls; `answer` may take one over. */
function statusCalls(answer) {
  const real = cp.execFile;
  const calls = { started: 0, finished: 0 };
  mock.method(cp, 'execFile', (file, args, options, done) => {
    if (!args.includes('status')) return real(file, args, options, done);
    calls.started += 1;
    const finish = (...result) => {
      calls.finished += 1;
      done(...result);
    };
    return answer ? answer(() => real(file, args, options, finish), finish) : real(file, args, options, finish);
  });
  return calls;
}

/** The functions given to a timer of `ms`, kept to be called by hand. */
function timersOf(name, ms) {
  const found = [];
  const real = global[name];
  mock.method(global, name, (fn, delay, ...rest) => {
    if (delay === ms) found.push(fn);
    return real(fn, delay, ...rest);
  });
  return found;
}

const quiet = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
const touch = (file, seconds) => fs.utimesSync(file, seconds, seconds);

function repoWithCommit() {
  const dir = newRepo();
  commit(dir, 'first', { files: { a: '1\n' } });
  return dir;
}

async function watched(dir, calls) {
  await graph.ensureRepoWatch(dir);
  await waitUntil(() => calls.finished > 0);
  await quiet(50);
}

test('a commit and an update send the change event; an add sends the working tree one', { skip }, async () => {
  const { events } = setup();
  const dir = repoWithCommit();
  const calls = statusCalls();
  await watched(dir, calls);
  assert.deepEqual(events, []);
  write(dir, 'b', '2\n');
  hg(dir, 'add', 'b');
  await waitUntil(() => events.length > 0);
  assert.deepEqual(events, [[CHANNEL, dir, { workingTree: true }]]);
  events.length = 0;
  hg(dir, 'commit', '--message', 'second');
  await waitUntil(() => events.some((event) => event.length === 2));
  assert.deepEqual(
    events.find((event) => event.length === 2),
    [CHANNEL, dir],
  );
  await quiet();
  events.length = 0;
  hg(dir, 'update', '--quiet', '0');
  await waitUntil(() => events.some((event) => event.length === 2));
  await quiet();
  events.length = 0;
  hg(dir, 'bookmark', 'mark');
  // A working tree event still on its way from the update may come first.
  await waitUntil(() => events.some((event) => event.length === 2));
  assert.deepEqual(
    events.find((event) => event.length === 2),
    [CHANNEL, dir],
  );
});

test('a dirstate written again with the same status sends nothing', { skip }, async () => {
  const { events } = setup();
  const dir = repoWithCommit();
  const calls = statusCalls();
  await watched(dir, calls);
  const before = calls.finished;
  touch(path.join(dir, '.hg', 'dirstate'), 12345);
  await waitUntil(() => calls.finished > before);
  await quiet(50);
  assert.deepEqual(events, []);
});

test('one watch per folder; no watch without a repository; a stopped one polls no more', { skip }, async () => {
  const { events } = setup();
  const polls = timersOf('setInterval', 20);
  await graph.ensureRepoWatch(folder());
  assert.equal(polls.length, 0);
  const dir = repoWithCommit();
  await graph.ensureRepoWatch(dir);
  await graph.ensureRepoWatch(dir);
  await graph.ensureRepoWatch(repoWithCommit());
  assert.equal(polls.length, 2);
  graph.stopAllRepoWatches();
  graph.stopAllRepoWatches();
  write(dir, 'b', '2\n');
  hg(dir, 'addremove', '--quiet');
  hg(dir, 'commit', '--message', 'unseen');
  polls[0]();
  await quiet();
  assert.deepEqual(events, []);
});

test('a watch nobody asks for is swept', { skip }, async () => {
  setup({ repoWatchIdleSweepMs: 61_000, repoWatchIdleMaxMs: 1000 });
  const sweeps = timersOf('setInterval', 61_000);
  const polls = timersOf('setInterval', 20);
  const dir = repoWithCommit();
  let now = 1_000_000;
  mock.method(Date, 'now', () => now);
  await graph.ensureRepoWatch(dir);
  now += 900;
  sweeps[0]();
  await graph.ensureRepoWatch(dir);
  assert.equal(polls.length, 1, 'still watched');
  now += 1100;
  sweeps[0]();
  await graph.ensureRepoWatch(dir);
  assert.equal(polls.length, 2, 'swept, so watched anew');
});

test('a status that fails is logged; a send that fails is passed over', { skip }, async () => {
  const dir = repoWithCommit();
  let sends = 0;
  const { infos } = setup({
    send: () => {
      sends += 1;
      throw new Error('window gone');
    },
  });
  let broken = true;
  const calls = statusCalls((run, finish) => {
    if (!broken) return run();
    process.nextTick(finish, Object.assign(new Error('broken'), { code: 255 }), '', 'abort: broken');
    return undefined;
  });
  await graph.ensureRepoWatch(dir);
  await waitUntil(() => infos.length > 0);
  assert.equal(infos[0][0], '[hg-graph] working tree status failed');
  broken = false;
  touch(path.join(dir, '.hg', 'dirstate'), 111);
  await waitUntil(() => calls.finished === 2);
  await quiet(50);
  write(dir, 'b', '2\n');
  hg(dir, 'add', 'b');
  // The send itself, not a count of status calls: how many run before it depends on the computer's load.
  await waitUntil(() => sends > 0);
  assert.equal(infos.length, 1);
});

test('one status at a time: what comes while it runs asks for one more; a stopped watch says nothing', { skip }, async () => {
  const { events } = setup();
  const statusTimers = timersOf('setTimeout', 10);
  const dir = repoWithCommit();
  const held = [];
  const calls = statusCalls((run) => {
    held.push(run);
  });
  await graph.ensureRepoWatch(dir);
  await waitUntil(() => held.length === 1);
  touch(path.join(dir, '.hg', 'dirstate'), 222);
  await waitUntil(() => statusTimers.length > 0);
  await quiet(50);
  assert.equal(calls.started, 1);
  held.shift()();
  await waitUntil(() => held.length === 1);
  held.shift()();
  await waitUntil(() => calls.finished === 2);
  await quiet(50);
  touch(path.join(dir, '.hg', 'dirstate'), 333);
  await waitUntil(() => held.length === 1);
  const ask = statusTimers.at(-1);
  graph.stopAllRepoWatches();
  held.shift()();
  ask();
  await waitUntil(() => calls.finished === 3);
  await quiet(50);
  assert.equal(calls.started, 3);
  assert.deepEqual(events, []);
});

test('a shared repository sees the commits of the one it shares from', { skip }, async () => {
  const { events } = setup();
  const source = repoWithCommit();
  hg(source, 'bookmark', 'mark');
  const shared = `${folder()}-share`;
  hg(source, '--config=extensions.share=', 'share', '--quiet', '--bookmarks', source, shared);
  await graph.ensureRepoWatch(shared);
  commit(source, 'second', { files: { a: '2\n' } });
  await waitUntil(() => events.length > 0);
  assert.deepEqual(events[0], [CHANNEL, shared]);
});

test('an update is seen in either format of the dirstate, and without one', { skip }, async () => {
  const { events } = setup();
  const dir = newRepo('format.use-dirstate-v2=yes', 'storage.dirstate-v2.slow-path=allow');
  write(dir, '.hg/hgrc', '[storage]\ndirstate-v2.slow-path = allow\n');
  const first = commit(dir, 'first', { files: { a: '1\n' } });
  commit(dir, 'second', { files: { a: '2\n' } });
  await graph.ensureRepoWatch(dir);
  assert.equal(
    fs
      .readFileSync(path.join(dir, '.hg', 'dirstate'))
      .subarray(0, 11)
      .toString(),
    'dirstate-v2',
  );
  hg(dir, 'update', '--quiet', first);
  await waitUntil(() => events.some((event) => event.length === 2));
  assert.ok(events.some((event) => event.length === 2));
  const bare = newRepo();
  events.length = 0;
  await graph.ensureRepoWatch(bare);
  commit(bare, 'first', { files: { a: '1\n' } });
  await waitUntil(() => events.some((event) => event[1] === bare));
  assert.ok(events.some((event) => event[1] === bare));
});

/** fs.watch as a stand-in that keeps what it was given. */
function fakeTreeWatch() {
  const made = [];
  mock.method(fs, 'watch', (dir, options, listener) => {
    const watcher = new EventEmitter();
    watcher.closed = 0;
    watcher.close = () => {
      watcher.closed += 1;
    };
    made.push({ dir, options, listener, watcher });
    return watcher;
  });
  return made;
}

test('where a tree can be watched, an edit asks for the status; what .hg writes does not', { skip }, async () => {
  // No poll in this test: only the tree watch asks for the status.
  const { events } = setup({ repoWatchPollMs: 60_000 });
  setPlatform('darwin');
  const made = fakeTreeWatch();
  const dir = repoWithCommit();
  const calls = statusCalls();
  await watched(dir, calls);
  assert.equal(made[0].options.recursive, true);
  const { listener } = made[0];
  const before = calls.started;
  for (const name of ['.hg', '.hg/dirstate', '.hg\\dirstate']) listener('change', name);
  await quiet(60);
  assert.equal(calls.started, before);
  write(dir, 'a', 'edited\n');
  listener('change', 'a');
  await waitUntil(() => events.length > 0);
  assert.deepEqual(events, [[CHANNEL, dir, { workingTree: true }]]);
  graph.stopAllRepoWatches();
  assert.equal(made[0].watcher.closed, 1);
});

test('a tree watch that errs or cannot start leaves the polling', { skip }, async () => {
  setup();
  setPlatform('win32');
  const made = fakeTreeWatch();
  const dir = repoWithCommit();
  await graph.ensureRepoWatch(dir);
  made[0].watcher.emit('error', new Error('lost'));
  graph.stopAllRepoWatches();
  assert.equal(made[0].watcher.closed, 1, 'closed once, by the error');
  mock.method(fs, 'watch', () => {
    throw new Error('no watch here');
  });
  await graph.ensureRepoWatch(dir);
  graph.stopAllRepoWatches();
});

test('with nothing wired, the watch runs and says nothing', { skip }, async () => {
  graph.init({ repoWatchPollMs: 20, repoWatchDebounceMs: 10 });
  const dir = repoWithCommit();
  const calls = statusCalls();
  await watched(dir, calls);
  const before = calls.finished;
  commit(dir, 'second', { files: { a: '2\n' } });
  await waitUntil(() => calls.finished > before && calls.finished === calls.started);
  await quiet();
});

test('who asks for a watch for a while has it that long, unless somebody asked for longer', { skip }, async () => {
  let now = 1_000_000;
  mock.method(Date, 'now', () => now);
  setup();
  const polls = timersOf('setInterval', 20);
  const sweeps = timersOf('setTimeout', 7001);
  const dir = repoWithCommit();
  await graph.ensureRepoWatch(dir, 7000);
  await graph.ensureRepoWatch(dir, 3000);
  for (const [time, starts] of [
    [1_007_000, 1],
    [1_010_001, 2],
  ]) {
    now = time;
    sweeps[0]();
    await graph.ensureRepoWatch(dir, 3000);
    assert.equal(polls.length, starts, `at ${time}`);
  }
});

test('on Linux, with no watch of the tree, an edit is found on the slow beat, one status at a time', { skip }, async () => {
  const { events } = setup({ repoWatchPollMs: 60_000, repoWatchStatusBeatMs: 15 });
  setPlatform('linux');
  const made = fakeTreeWatch();
  const dir = repoWithCommit();
  const calls = statusCalls();
  await watched(dir, calls);
  assert.equal(made.length, 0, 'no watch of the tree');
  write(dir, 'a', 'edited\n');
  await waitUntil(() => events.length > 0);
  assert.deepEqual(events, [[CHANNEL, dir, { workingTree: true }]]);
  assert.ok(calls.started - calls.finished <= 1, 'never two at once');
  graph.stopAllRepoWatches();
  // A beat under way ends and asks for no other one.
  await waitUntil(() => calls.started === calls.finished);
  const after = calls.started;
  await quiet(100);
  assert.equal(calls.started, after);
});
