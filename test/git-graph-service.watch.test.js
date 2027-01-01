// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-service.ts, the watch of a repository when git is slow or the same folder is asked for twice: one watch for a
// folder asked for twice at once, one status of the working tree at a time, and a status that fails told in the log.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const service = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));
const { waitUntil } = require('../testing/wait-until');

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';
const realPlatform = process.platform;
const setPlatform = (value) => Object.defineProperty(process, 'platform', { value, configurable: true });
const dirs = [];

afterEach(() => {
  service.stopAllRepoWatches();
  setPlatform(realPlatform);
  mock.restoreAll();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ggs-watch-')));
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

function setup(extra = {}) {
  const infos = [];
  const events = [];
  const rows = new Map();
  const db = {
    getSetting: (key) => rows.get(key) ?? null,
    setSetting: (key, value) => {
      rows.set(key, value);
    },
  };
  service.init({ db, log: { info: (...a) => infos.push(a), error() {} }, send: (channel, ...args) => events.push({ channel, args }), git: realGit, repoWatchPollMs: 20, repoWatchIdleSweepMs: 60000, repoWatchIdleMaxMs: 600000, ...extra });
  return { infos, events };
}

const intervalsOf = (ms) => {
  const found = [];
  const real = global.setInterval;
  mock.method(global, 'setInterval', (fn, delay, ...rest) => {
    if (delay === ms) found.push(fn);
    return real(fn, delay, ...rest);
  });
  return found;
};

test('a folder asked for twice while its first ask is still starting has one watch, with one poll timer', { skip }, async () => {
  let starts = 0;
  setup({
    git: {
      ...realGit,
      gitCommonDir: (dir) => {
        starts += 1;
        return realGit.gitCommonDir(dir);
      },
    },
  });
  const polls = intervalsOf(20);
  const repo = makeRepo();
  await Promise.all([service.ensureRepoWatch(repo), service.ensureRepoWatch(repo), service.ensureRepoWatch(repo)]);
  assert.deepEqual([starts, polls.length], [1, 1], 'the asks that come while it starts are one start');
  await service.ensureRepoWatch(repo);
  assert.equal(polls.length, 1, 'an ask for a folder that is watched starts nothing');
  service.stopRepoWatch(repo);
});

test('a start that failed is not remembered: the next ask tries again', { skip }, async () => {
  let fail = true;
  const gitCommonDir = async (dir) => {
    if (fail) throw new Error('not a repository yet');
    return realGit.gitCommonDir(dir);
  };
  setup({ git: { ...realGit, gitCommonDir } });
  const polls = intervalsOf(20);
  const repo = makeRepo();
  await service.ensureRepoWatch(repo);
  assert.equal(polls.length, 0);
  fail = false;
  await service.ensureRepoWatch(repo);
  assert.equal(polls.length, 1);
});

/** A fs.watch that gives its callback back instead of watching. */
function fakeWatch() {
  const watcher = Object.assign(new EventEmitter(), { close() {} });
  const seen = { callback: null };
  mock.method(fs, 'watch', (dir, options, callback) => {
    seen.callback = callback;
    return watcher;
  });
  return seen;
}

/** The debounce of the working-tree events, held back: the test runs what it collected, when it likes. */
function holdDebounce(ms) {
  const held = [];
  const realSetTimeout = global.setTimeout;
  mock.method(global, 'setTimeout', (fn, delay, ...rest) => {
    if (delay !== ms) return realSetTimeout(fn, delay, ...rest);
    held.push(fn);
    return realSetTimeout(() => {}, 1);
  });
  return () => held.splice(0).forEach((fn) => fn());
}

/** A git whose status does not end until the test says: `releases` are the statuses under way, `most` how many were at once. */
function slowStatus() {
  const world = { releases: [], running: 0, most: 0 };
  world.runRaw = () => {
    world.running += 1;
    world.most = Math.max(world.most, world.running);
    return new Promise((resolve) =>
      world.releases.push(() => {
        world.running -= 1;
        resolve(`?? file-${world.releases.length}.txt\0`);
      }),
    );
  };
  return world;
}

test('the working tree is read one status at a time: what arrives while one runs asks for one more, not for one each', { skip }, async () => {
  setPlatform('darwin');
  const fire = holdDebounce(4321);
  const slow = slowStatus();
  const { events } = setup({ repoWatchStatusDebounceMs: 4321, git: { ...realGit, runRaw: slow.runRaw } });
  const seen = fakeWatch();
  const repo = makeRepo();
  await service.ensureRepoWatch(repo);
  assert.equal(slow.releases.length, 1, 'the baseline status is under way and does not end');
  for (let i = 0; i < 5; i += 1) {
    seen.callback('change', `a${i}.txt`);
    fire();
  }
  assert.equal(slow.releases.length, 1, 'five events did not start five statuses');
  slow.releases[0]();
  assert.ok(await waitUntil(() => slow.releases.length === 2, { timeout: 5000, interval: 5 }), 'one more status ran after the first');
  slow.releases[1]();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(slow.releases.length, 2, 'and no more than one');
  assert.equal(slow.most, 1, 'never two at once');
  assert.deepEqual(
    events.filter((e) => e.args[1]?.workingTree).map((e) => e.args[0]),
    [repo],
    'the change the later status found was told once',
  );
});

test('a status that was asked for again, and ends after its watch was stopped, is not run again', { skip }, async () => {
  setPlatform('darwin');
  const fire = holdDebounce(4321);
  const slow = slowStatus();
  setup({ repoWatchStatusDebounceMs: 4321, git: { ...realGit, runRaw: slow.runRaw } });
  const seen = fakeWatch();
  const repo = makeRepo();
  await service.ensureRepoWatch(repo);
  seen.callback('change', 'a.txt');
  fire();
  service.stopRepoWatch(repo);
  slow.releases[0]();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(slow.releases.length, 1);
});

test('a status of the working tree that cannot be read is told in the log, not lost', { skip }, async () => {
  setPlatform('darwin');
  const { infos } = setup({
    git: {
      ...realGit,
      runRaw: async () => {
        throw new Error('git did not answer');
      },
    },
  });
  fakeWatch();
  const repo = makeRepo();
  await service.ensureRepoWatch(repo);
  // A git an earlier test started may end only now, in a folder that is gone: that line is not this one's.
  const own = () => infos.filter(([, why]) => why === 'git did not answer');
  assert.ok(await waitUntil(() => own().length > 0, { timeout: 5000, interval: 5 }));
  assert.deepEqual(own()[0], ['[git-graph] working tree status failed', 'git did not answer']);
});

test('who asks for a watch for a while has it that long, unless somebody asked for longer', { skip }, async () => {
  let now = 1_000_000;
  mock.method(Date, 'now', () => now);
  setup();
  const polls = intervalsOf(20);
  const sweeps = [];
  const real = global.setTimeout;
  mock.method(global, 'setTimeout', (fn, delay, ...rest) => {
    if (delay !== 7001 && delay !== 3001) return real(fn, delay, ...rest);
    sweeps.push(fn);
    return real(() => {}, 1);
  });
  const repo = makeRepo();
  /** Whether the repository is still watched after a sweep: an ask for one that is not starts another poll. */
  const isKeptAt = async (time) => {
    now = time;
    sweeps.at(-1)();
    const before = polls.length;
    await service.ensureRepoWatch(repo, 3000);
    return polls.length === before;
  };
  await service.ensureRepoWatch(repo, 7000);
  await service.ensureRepoWatch(repo, 3000);
  assert.equal(sweeps.length, 2, 'each looks once its time is over');
  assert.equal(await isKeptAt(1_007_000), true, 'the longer one holds');
  assert.equal(await isKeptAt(1_010_001), false);
  await service.ensureRepoWatch(repo);
  assert.equal(await isKeptAt(1_600_000), true, 'one that is looked at in the Git tab stays as before');
});

test('on Linux, with no watch of the tree, an edit is found on a slow beat, one status at a time, until the watch stops', { skip }, async () => {
  setPlatform('linux');
  let running = 0;
  let most = 0;
  let reads = 0;
  const runRaw = async (...args) => {
    running += 1;
    most = Math.max(most, running);
    try {
      return await realGit.runRaw(...args);
    } finally {
      running -= 1;
      reads += 1;
    }
  };
  const { events } = setup({ repoWatchPollMs: 60_000, repoWatchStatusBeatMs: 15, git: { ...realGit, runRaw } });
  const watches = mock.method(fs, 'watch', () => {
    throw new Error('the tree is not watched on Linux');
  });
  const repo = makeRepo();
  await service.ensureRepoWatch(repo);
  assert.ok(await waitUntil(() => reads > 0, { timeout: 5000, interval: 5 }), 'the baseline status');
  fs.writeFileSync(path.join(repo, 'draft.txt'), 'draft\n');
  const tree = () => events.filter((e) => e.args[1]?.workingTree);
  assert.ok(await waitUntil(() => tree().length > 0, { timeout: 5000, interval: 5 }), 'the edit was found');
  assert.deepEqual(tree()[0].args, [repo, { workingTree: true }]);
  assert.deepEqual([watches.mock.callCount(), most], [0, 1]);
  service.stopRepoWatch(repo);
  assert.ok(await waitUntil(() => running === 0, { timeout: 5000, interval: 5 }));
  const after = reads;
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(reads, after, 'a stopped watch reads no more');
});
