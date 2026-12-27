// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of git-graph-service.coverage.test.js.

const test = require('node:test');
const { mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { skip, setPlatform, setup, makeRepo, service, fakeWatch, rm, gitIn, sleep, realGit } = require('./helpers/git-graph-service-coverage-world');
const { waitUntil } = require('../testing/wait-until');

test('a working-tree watch that cannot start leaves the polling alone, and a watcher that cannot close is ignored', { skip }, async () => {
  setPlatform('win32');
  setup();
  const repo = makeRepo();
  try {
    mock.method(fs, 'watch', () => {
      throw new Error('unsupported');
    });
    await service.ensureRepoWatch(repo);
    service.stopRepoWatch(repo);
    mock.restoreAll();
    const { watcher } = fakeWatch();
    watcher.close = () => {
      throw new Error('already closed');
    };
    await service.ensureRepoWatch(repo);
    watcher.emit('error', new Error('boom'));
    service.stopRepoWatch(repo);
  } finally {
    rm(repo);
  }
});

test('a watch that nobody asks for any more is dropped by the sweep, and one asked again is kept', { skip }, async () => {
  // The clock and the sweep are the test's own, so a loaded computer cannot make a watch look idle sooner or later.
  const SWEEP_MS = 60000;
  const intervals = [];
  const realSetInterval = global.setInterval;
  mock.method(global, 'setInterval', (fn, ms, ...rest) => {
    intervals.push({ fn, ms });
    return realSetInterval(fn, ms, ...rest);
  });
  const { events } = setup({ repoWatchIdleSweepMs: SWEEP_MS, repoWatchIdleMaxMs: 150 });
  const kept = makeRepo();
  const idle = makeRepo();
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  try {
    await service.ensureRepoWatch(idle);
    await service.ensureRepoWatch(kept);
    mock.timers.tick(100);
    await service.ensureRepoWatch(kept); // asked again: its idle time starts over
    mock.timers.tick(100); // idle for 200 ms, the kept one for 100: the limit is 150
    intervals.find((interval) => interval.ms === SWEEP_MS).fn();
  } finally {
    mock.timers.reset();
  }
  try {
    fs.writeFileSync(path.join(idle, 'a.txt'), 'a\n');
    gitIn(idle, 'add', 'a.txt');
    gitIn(idle, 'commit', '-q', '-m', 'idle moves');
    fs.writeFileSync(path.join(kept, 'b.txt'), 'b\n');
    gitIn(kept, 'add', 'b.txt');
    gitIn(kept, 'commit', '-q', '-m', 'kept moves');
    await waitUntil(() => events.some((e) => e.channel === 'git-graph-repo-changed' && e.args[0] === kept), { timeout: 5000, interval: 10 });
    await sleep(50);
    const changed = (repo) => events.filter((e) => e.channel === 'git-graph-repo-changed' && e.args[0] === repo);
    assert.equal(changed(idle).length, 0, 'the idle one was dropped before it moved');
    assert.ok(changed(kept).length >= 1, 'the one asked again was kept');
  } finally {
    rm(kept);
    rm(idle);
  }
});

// The sweep test above leaves a short idle limit in the service: the watches below need a long one.
const calm = { repoWatchIdleSweepMs: 60000, repoWatchIdleMaxMs: 600000 };

test('a watcher that is still open when its watch stops is closed, and stopping a watch that was never started is nothing', { skip }, async () => {
  setPlatform('darwin');
  setup(calm);
  const { watcher } = fakeWatch();
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    service.stopRepoWatch(repo);
    assert.equal(watcher.closed, 1);
    service.stopRepoWatch(repo);
    service.stopRepoWatch(path.join(repo, 'never-watched'));
    assert.equal(watcher.closed, 1);
    watcher.close = () => {
      throw new Error('already closed');
    };
    await service.ensureRepoWatch(repo);
    assert.doesNotThrow(() => service.stopRepoWatch(repo));
  } finally {
    rm(repo);
  }
});

test('a status check, a poll and a sweep that arrive after their watch was stopped send nothing', { skip }, async () => {
  setPlatform('darwin');
  const { events } = setup({ ...calm, repoWatchStatusDebounceMs: 10 });
  const { seen } = fakeWatch();
  const ticks = [];
  const realSetInterval = global.setInterval;
  mock.method(global, 'setInterval', (fn, ms) => {
    ticks.push(fn);
    return realSetInterval(fn, ms);
  });
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    await sleep(200);
    service.stopRepoWatch(repo);
    seen.callback('change', 'late.txt');
    for (const tick of ticks) tick();
    await sleep(80);
    assert.deepEqual(events, []);
  } finally {
    rm(repo);
  }
});

test('a status that cannot be read is no change of the working tree', { skip }, async () => {
  setPlatform('darwin');
  const { events } = setup({
    ...calm,
    repoWatchStatusDebounceMs: 10,
    git: {
      ...realGit,
      runRaw: async () => {
        throw new Error('no status');
      },
    },
  });
  const { seen } = fakeWatch();
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    seen.callback('change', 'draft.txt');
    await sleep(120);
    assert.deepEqual(
      events.filter((e) => e.args[1]?.workingTree),
      [],
    );
  } finally {
    rm(repo);
  }
});

test('a window that cannot be told of a change does not stop the watch, for a ref or for the working tree', { skip }, async () => {
  setPlatform('darwin');
  const attempts = [];
  setup({
    ...calm,
    repoWatchStatusDebounceMs: 10,
    send: (...args) => {
      attempts.push(args);
      throw new Error('window is gone');
    },
  });
  const { seen } = fakeWatch();
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    await sleep(300);
    fs.writeFileSync(path.join(repo, 'draft.txt'), 'draft\n');
    seen.callback('rename', 'draft.txt');
    assert.ok(await waitUntil(() => attempts.some((a) => a[2]?.workingTree), { timeout: 5000, interval: 10 }), 'the working tree change was tried');
    gitIn(repo, 'add', 'draft.txt');
    gitIn(repo, 'commit', '-q', '-m', 'draft');
    assert.ok(await waitUntil(() => attempts.some((a) => a.length === 2), { timeout: 5000, interval: 10 }), 'the ref change was tried');
  } finally {
    rm(repo);
  }
});

test('a folder that is not a repository is not watched, and git directories that are not there are still polled', { skip }, async () => {
  const ticks = [];
  const realSetInterval = global.setInterval;
  mock.method(global, 'setInterval', (fn, ms) => {
    ticks.push(fn);
    return realSetInterval(fn, ms);
  });
  const missing = path.join(os.tmpdir(), `axiboard-gg-missing-${process.pid}`);
  setup({
    ...calm,
    git: {
      ...realGit,
      gitCommonDir: async () => {
        throw new Error('not a repository');
      },
    },
  });
  assert.equal(await service.ensureRepoWatch(missing), undefined);
  assert.equal(ticks.length, 0);
  setup({ ...calm, git: { ...realGit, gitCommonDir: async () => path.join(missing, 'common'), run: async () => path.join(missing, 'gitdir') } });
  await service.ensureRepoWatch(missing);
  assert.ok(ticks.length >= 1);
  service.stopRepoWatch(missing);
});

test('a repository with more refs than the poll reads still reports a change of its HEAD', { skip }, async () => {
  const common = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gg-refs-'));
  const { events } = setup({ ...calm, git: { ...realGit, gitCommonDir: async () => common, run: async () => common } });
  try {
    fs.mkdirSync(path.join(common, 'refs', 'heads'), { recursive: true });
    for (let i = 0; i < 20001; i += 1) fs.writeFileSync(path.join(common, 'refs', 'heads', `r${i}`), '');
    fs.writeFileSync(path.join(common, 'HEAD'), 'ref: refs/heads/r0\n');
    await service.ensureRepoWatch(common);
    await sleep(100);
    fs.writeFileSync(path.join(common, 'HEAD'), 'ref: refs/heads/r1\n', { flag: 'w' });
    fs.utimesSync(path.join(common, 'HEAD'), new Date(), new Date(Date.now() + 5000));
    assert.ok(await waitUntil(() => events.some((e) => e.channel === 'git-graph-repo-changed'), { timeout: 5000, interval: 10 }), 'the change of HEAD was reported');
  } finally {
    service.stopRepoWatch(common);
    rm(common);
  }
});
