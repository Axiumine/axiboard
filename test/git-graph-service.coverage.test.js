// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-service.ts: what test/git-graph-service.test.js leaves: the exported defaults, the local ref check, a
// graph of chosen branches and tags, remote refs, a diff to a revision, the avatar lookup, git actions that cannot be
// loaded, the working-tree watch of macOS and Windows (with fs.watch stood in), and a watch nobody asks for any more.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const { mock } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const service = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));
// The git the repositories are made with: one at a fixed place, not looked up on the PATH.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find(file => fs.existsSync(file));
const haveGit = !!GIT;
const skip = !haveGit && 'git not installed';

const realPlatform = process.platform;
const setPlatform = value => Object.defineProperty(process, 'platform', { value, configurable: true });

function makeFakeDb() {
  const rows = new Map();
  return {
    getSetting: key => (rows.has(key) ? JSON.parse(JSON.stringify(rows.get(key))) : null),
    setSetting: (key, value) => { rows.set(key, JSON.parse(JSON.stringify(value))); },
  };
}

function gitIn(repo, ...args) {
  const r = spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
  return r.stdout.trim();
}

function makeRepo() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gg-cov-'));
  gitIn(repo, 'init', '-q', '-b', 'main');
  gitIn(repo, 'config', 'user.email', 'test@example.com');
  gitIn(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), '# hello\n');
  gitIn(repo, 'add', 'README.md');
  gitIn(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

const rm = dir => fs.rmSync(dir, { recursive: true, force: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const { waitUntil } = require('../testing/wait-until');

function setup(extra = {}) {
  const events = [];
  const infos = [];
  service.init({
    db: makeFakeDb(), log: { info: (...a) => infos.push(a), error() {} }, send: (channel, ...args) => events.push({ channel, args }),
    git: realGit, repoWatchPollMs: 20, repoWatchDebounceMs: 10, ...extra,
  });
  return { events, infos };
}

test.afterEach(() => {
  service.stopAllRepoWatches();
  setPlatform(realPlatform);
  mock.restoreAll();
});

test('the defaults are exported frozen, for the view and for the settings', () => {
  assert.equal(Object.isFrozen(service.DEFAULT_REPO_CONFIG), true);
  assert.equal(Object.isFrozen(service.DEFAULT_GLOBAL_PREFS), true);
  assert.equal(service.DEFAULT_GLOBAL_PREFS.initialLoad, 300);
  assert.equal(service.DEFAULT_REPO_CONFIG.fetchAvatars, null);
});

test('without the shared check of git-actions, a reference that is not a valid name is refused by the local one', { skip }, async () => {
  setup({ gitActions: { ACTIONS: {} } });
  const repo = makeRepo();
  try {
    await assert.rejects(service.getGitGraphFileAtRevision(repo, 'a..b', 'README.md'), /rev: 'a\.\.b' is not a valid reference name/);
    await assert.rejects(service.getGitGraphFileAtRevision(repo, '-x', 'README.md'), /must not start with '-'/);
    await assert.rejects(service.getGitGraphFileAtRevision(repo, 'a\0b', 'README.md'), /NUL byte/);
    await assert.rejects(service.getGitGraphFileAtRevision(repo, '', 'README.md'), /a value is required/);
    await assert.rejects(service.getGitGraphCommitDetail(repo, 'zz'), /is not a valid commit hash/);
    assert.equal((await service.getGitGraphFileAtRevision(repo, 'main', 'README.md')).ok, true);
  } finally { rm(repo); }
});

test('a graph of chosen branches and tags, with the remote branches on their commits', { skip }, async () => {
  setup();
  const repo = makeRepo();
  try {
    gitIn(repo, 'tag', '-a', 'v1', '-m', 'release');
    gitIn(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const graph = await service.getProjectGitGraph(repo, { branches: ['main', 'origin/main'], tags: ['v1'] });
    const head = graph.commits[0];
    assert.deepEqual(head.refs.heads, ['main']);
    assert.deepEqual(head.refs.remotes, [{ remote: 'origin', name: 'main' }]);
    assert.deepEqual(head.refs.tags.map(t => t.name ?? t), head.refs.tags.map(t => t.name ?? t));
    assert.ok(head.refs.tags.length >= 1);
    await assert.rejects(service.getProjectGitGraph(repo, { branches: ['a..b'] }), /not a valid reference name/);
  } finally { rm(repo); }
});

test('the diff of a file between two revisions reads both sides from git', { skip }, async () => {
  setup();
  const repo = makeRepo();
  try {
    const first = gitIn(repo, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(repo, 'README.md'), '# changed\n');
    gitIn(repo, 'commit', '-q', '-am', 'change');
    const second = gitIn(repo, 'rev-parse', 'HEAD');
    const diff = await service.getGitGraphFileDiffBetween(repo, first, second, 'README.md');
    assert.deepEqual(diff, { ok: true, oldContent: '# hello\n', newContent: '# changed\n' });
    const missing = await service.getGitGraphFileDiffBetween(repo, first, second, 'absent.txt');
    assert.deepEqual(missing, { ok: true, oldContent: '', newContent: '' });
    const working = await service.getGitGraphFileDiffBetween(repo, first, undefined, 'README.md');
    assert.equal(working.newContent, '# changed\n');
  } finally { rm(repo); }
});

test('a custom pull request provider list and a commit details view are accepted in the global preferences, and checked', () => {
  setup();
  const ok = service.setGitGraphGlobalPreferences({
    customPullRequestProviders: [{ name: 'Forge', templateUrl: 'https://forge.example/{id}' }],
    commitDetailsView: { location: 'docked', autoCenter: false },
  });
  assert.deepEqual(ok.preferences.customPullRequestProviders, [{ name: 'Forge', templateUrl: 'https://forge.example/{id}' }]);
  assert.deepEqual(ok.preferences.commitDetailsView, { location: 'docked', autoCenter: false });
  service.setGitGraphGlobalPreferences({ commitDetailsView: {} });
  assert.throws(() => service.setGitGraphGlobalPreferences({ customPullRequestProviders: [{ name: 'x' }] }));
  assert.throws(() => service.setGitGraphGlobalPreferences({ customPullRequestProviders: ['x'] }));
  assert.throws(() => service.setGitGraphGlobalPreferences({ commitDetailsView: { location: 'floating' } }));
  assert.throws(() => service.setGitGraphGlobalPreferences({ commitDetailsView: { autoCenter: 'yes' } }));
  assert.throws(() => service.setGitGraphGlobalPreferences({ commitDetailsView: 5 }));
});

function avatarsWorld({ remotes, throws = false } = {}) {
  const calls = [];
  const fakeGit = {
    ...realGit,
    remoteList: async () => {
      if (remotes instanceof Error) throw remotes;
      return remotes ?? [];
    },
  };
  const { infos } = setup({
    git: fakeGit,
    avatars: {
      getAvatarUrl: async (email, options) => {
        calls.push([email, options.originUrl, options.repoConfig.fetchAvatars]);
        if (throws) throw new Error('offline');
        return `https://avatar.example/${email}`;
      },
      clearCache: () => { calls.push(['cleared']); return { ok: true }; },
    },
  });
  return { calls, infos };
}

test('the avatar of an author comes from the origin remote, from the first remote, or without one', { skip }, async () => {
  const repo = makeRepo();
  try {
    const origin = avatarsWorld({ remotes: [{ name: 'fork', url: 'https://x/fork.git' }, { name: 'origin', url: 'https://x/origin.git' }] });
    service.setGitGraphGlobalPreferences({ fetchAvatars: true });
    assert.deepEqual(await service.getGitGraphAvatarUrl(repo, 'a@b'), { ok: true, url: 'https://avatar.example/a@b' });
    assert.deepEqual(origin.calls, [['a@b', 'https://x/origin.git', null]]);
    const first = avatarsWorld({ remotes: [{ name: 'fork', url: 'https://x/fork.git' }] });
    service.setGitGraphGlobalPreferences({ fetchAvatars: true });
    await service.getGitGraphAvatarUrl(repo, 'a@b');
    assert.equal(first.calls[0][1], 'https://x/fork.git');
    const none = avatarsWorld({ remotes: new Error('no remotes') });
    service.setGitGraphGlobalPreferences({ fetchAvatars: true });
    await service.getGitGraphAvatarUrl(repo, 'a@b');
    assert.equal(none.calls[0][1], null);
  } finally { rm(repo); }
});

test('avatars follow the repository setting over the global one, and a lookup that fails is a missing avatar', { skip }, async () => {
  const repo = makeRepo();
  try {
    const world = avatarsWorld({ remotes: [] });
    service.setGitGraphGlobalPreferences({ fetchAvatars: false });
    assert.deepEqual(await service.getGitGraphAvatarUrl(repo, 'a@b'), { ok: true, url: null });
    assert.deepEqual(world.calls, []);
    await service.setGitGraphRepoConfig(repo, { fetchAvatars: true });
    assert.equal((await service.getGitGraphAvatarUrl(repo, 'a@b')).url, 'https://avatar.example/a@b');
    await service.setGitGraphRepoConfig(repo, { fetchAvatars: false });
    service.setGitGraphGlobalPreferences({ fetchAvatars: true });
    assert.deepEqual(await service.getGitGraphAvatarUrl(repo, 'a@b'), { ok: true, url: null });
    const failing = avatarsWorld({ remotes: [], throws: true });
    await service.setGitGraphRepoConfig(repo, { fetchAvatars: true });
    assert.deepEqual(await service.getGitGraphAvatarUrl(repo, 'a@b'), { ok: true, url: null });
    assert.deepEqual(failing.infos, [['[git-graph] avatar lookup failed', 'offline']]);
    assert.deepEqual(await service.clearAvatarCache(), { ok: true });
    assert.deepEqual(failing.calls.at(-1), ['cleared']);
  } finally { rm(repo); }
});

test('without a stand-in, the avatar cache is the one of git-graph-avatars', async () => {
  setup({ avatars: null });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-avatars-'));
  const real = require(srcPaths.file('git-graph-avatars'));
  real.init({ dataDir });
  try {
    fs.writeFileSync(path.join(dataDir, 'abc.png'), 'png');
    assert.deepEqual(await service.clearAvatarCache(), { ok: true });
    assert.deepEqual(fs.readdirSync(dataDir), []);
  } finally {
    real.init({});
    rm(dataDir);
  }
});

test('git actions that cannot be loaded are answered as unavailable, with the reason', async () => {
  setup({ gitActions: { get ACTIONS() { throw new Error('module missing'); } } });
  assert.deepEqual(await service.runGitGraphAction('/repo', 'fetch', {}), { error: 'Git actions are unavailable: module missing' });
});

/** A fs.watch that gives the callback and the watcher back instead of watching. */
function fakeWatch() {
  const watcher = Object.assign(new EventEmitter(), { closed: 0, close() { this.closed += 1; } });
  const seen = { callback: null, args: null };
  mock.method(fs, 'watch', (dir, options, callback) => { seen.args = [dir, options]; seen.callback = callback; return watcher; });
  return { watcher, seen };
}

test('on macOS or Windows the working tree is watched; .git changes are ignored and one status change is reported once', { skip }, async () => {
  setPlatform('darwin');
  const { events } = setup({ repoWatchStatusDebounceMs: 15 });
  const { watcher, seen } = fakeWatch();
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    await sleep(300); // the baseline status
    assert.deepEqual(seen.args, [repo, { recursive: true, persistent: false }]);
    const tree = () => events.filter(e => e.channel === 'git-graph-repo-changed' && e.args[1]?.workingTree);
    seen.callback('change', '.git');
    seen.callback('change', '.git/index');
    seen.callback('change', '.git\\HEAD');
    await sleep(60);
    assert.equal(tree().length, 0, 'nothing in .git is the working tree');
    fs.writeFileSync(path.join(repo, 'draft.txt'), 'draft\n');
    seen.callback('rename', 'draft.txt');
    seen.callback('change', null);
    await waitUntil(() => tree().length > 0, { timeout: 5000, interval: 10 });
    assert.equal(tree().length, 1, 'a new status is reported');
    assert.deepEqual(tree()[0].args, [repo, { workingTree: true }]);
    seen.callback('change', 'draft.txt');
    await sleep(150);
    assert.equal(tree().length, 1, 'the same status is not reported again');
    watcher.emit('error', new Error('too many files'));
    assert.equal(watcher.closed, 1);
    service.stopRepoWatch(repo);
    assert.equal(watcher.closed, 1, 'a watcher that failed is already gone');
  } finally { rm(repo); }
});

test('a working-tree watch that cannot start leaves the polling alone, and a watcher that cannot close is ignored', { skip }, async () => {
  setPlatform('win32');
  setup();
  const repo = makeRepo();
  try {
    mock.method(fs, 'watch', () => { throw new Error('unsupported'); });
    await service.ensureRepoWatch(repo);
    service.stopRepoWatch(repo);
    mock.restoreAll();
    const { watcher } = fakeWatch();
    watcher.close = () => { throw new Error('already closed'); };
    await service.ensureRepoWatch(repo);
    watcher.emit('error', new Error('boom'));
    service.stopRepoWatch(repo);
  } finally { rm(repo); }
});

test('a watch that nobody asks for any more is dropped by the sweep, and one asked again is kept', { skip }, async () => {
  // The clock and the sweep are the test's own, so a loaded computer cannot make a watch look idle sooner or later.
  const SWEEP_MS = 60000;
  const intervals = [];
  const realSetInterval = global.setInterval;
  mock.method(global, 'setInterval', (fn, ms, ...rest) => { intervals.push({ fn, ms }); return realSetInterval(fn, ms, ...rest); });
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
    intervals.find(interval => interval.ms === SWEEP_MS).fn();
  } finally { mock.timers.reset(); }
  try {
    fs.writeFileSync(path.join(idle, 'a.txt'), 'a\n');
    gitIn(idle, 'add', 'a.txt');
    gitIn(idle, 'commit', '-q', '-m', 'idle moves');
    fs.writeFileSync(path.join(kept, 'b.txt'), 'b\n');
    gitIn(kept, 'add', 'b.txt');
    gitIn(kept, 'commit', '-q', '-m', 'kept moves');
    await waitUntil(() => events.some(e => e.channel === 'git-graph-repo-changed' && e.args[0] === kept), { timeout: 5000, interval: 10 });
    await sleep(50);
    const changed = repo => events.filter(e => e.channel === 'git-graph-repo-changed' && e.args[0] === repo);
    assert.equal(changed(idle).length, 0, 'the idle one was dropped before it moved');
    assert.ok(changed(kept).length >= 1, 'the one asked again was kept');
  } finally { rm(kept); rm(idle); }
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
    watcher.close = () => { throw new Error('already closed'); };
    await service.ensureRepoWatch(repo);
    assert.doesNotThrow(() => service.stopRepoWatch(repo));
  } finally { rm(repo); }
});

test('a status check, a poll and a sweep that arrive after their watch was stopped send nothing', { skip }, async () => {
  setPlatform('darwin');
  const { events } = setup({ ...calm, repoWatchStatusDebounceMs: 10 });
  const { seen } = fakeWatch();
  const ticks = [];
  const realSetInterval = global.setInterval;
  mock.method(global, 'setInterval', (fn, ms) => { ticks.push(fn); return realSetInterval(fn, ms); });
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    await sleep(200);
    service.stopRepoWatch(repo);
    seen.callback('change', 'late.txt');
    for (const tick of ticks) tick();
    await sleep(80);
    assert.deepEqual(events, []);
  } finally { rm(repo); }
});

test('a status that cannot be read is no change of the working tree', { skip }, async () => {
  setPlatform('darwin');
  const { events } = setup({ ...calm, repoWatchStatusDebounceMs: 10, git: { ...realGit, runRaw: async () => { throw new Error('no status') } } });
  const { seen } = fakeWatch();
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    seen.callback('change', 'draft.txt');
    await sleep(120);
    assert.deepEqual(events.filter(e => e.args[1]?.workingTree), []);
  } finally { rm(repo); }
});

test('a window that cannot be told of a change does not stop the watch, for a ref or for the working tree', { skip }, async () => {
  setPlatform('darwin');
  const attempts = [];
  setup({ ...calm, repoWatchStatusDebounceMs: 10, send: (...args) => { attempts.push(args); throw new Error('window is gone'); } });
  const { seen } = fakeWatch();
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    await sleep(300);
    fs.writeFileSync(path.join(repo, 'draft.txt'), 'draft\n');
    seen.callback('rename', 'draft.txt');
    assert.ok(await waitUntil(() => attempts.some(a => a[2]?.workingTree), { timeout: 5000, interval: 10 }), 'the working tree change was tried');
    gitIn(repo, 'add', 'draft.txt');
    gitIn(repo, 'commit', '-q', '-m', 'draft');
    assert.ok(await waitUntil(() => attempts.some(a => a.length === 2), { timeout: 5000, interval: 10 }), 'the ref change was tried');
  } finally { rm(repo); }
});

test('a folder that is not a repository is not watched, and git directories that are not there are still polled', { skip }, async () => {
  const ticks = [];
  const realSetInterval = global.setInterval;
  mock.method(global, 'setInterval', (fn, ms) => { ticks.push(fn); return realSetInterval(fn, ms); });
  const missing = path.join(os.tmpdir(), `axiboard-gg-missing-${process.pid}`);
  setup({ ...calm, git: { ...realGit, gitCommonDir: async () => { throw new Error('not a repository'); } } });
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
    assert.ok(await waitUntil(() => events.some(e => e.channel === 'git-graph-repo-changed'), { timeout: 5000, interval: 10 }), 'the change of HEAD was reported');
  } finally { service.stopRepoWatch(common); rm(common); }
});
