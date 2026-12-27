// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories of get-project-git-info (git-overview.ts): one that fails or does not answer gets an entry that says so,
// and the others are shown as usual.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';

/** What an entry that was not read gives a reader that knows no `error`: the fields it reads, all empty. */
const UNREAD = {
  git: true,
  branch: 'unavailable',
  detached: false,
  head: '',
  dirty: false,
  ahead: null,
  behind: null,
  operation: null,
  changes: [],
  stats: { insertions: 0, deletions: 0 },
  commits: [],
};

function gitIn(repo, ...args) {
  const r = spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
}

function makeRepo(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-overview-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  gitIn(repo, 'init', '-q', '-b', 'main');
  gitIn(repo, 'config', 'user.email', 'test@example.com');
  gitIn(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), 'one\n');
  gitIn(repo, 'add', 'README.md');
  gitIn(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

test('a repository that cannot be read has an entry that says why, and the others are shown', { skip }, async (t) => {
  const env = setup();
  t.after(() => env.cleanup());
  const broken = makeRepo(t);
  const sound = makeRepo(t);
  const created = await projects.createProject({ name: 'Overview', folders: [broken, sound].map((p) => ({ path: p, mode: 'in-place' })) });
  fs.writeFileSync(path.join(broken, '.git', 'index'), 'not an index');

  const info = await projects.projectGitInfo(created.project.id);

  assert.equal(info.ok, true);
  const [first, second] = info.repositories;
  const { error, ...entry } = first;
  assert.match(error, /index/);
  assert.deepEqual(entry, { path: broken, mode: 'in-place', sourcePath: null, ...UNREAD });
  assert.deepEqual([second.path, second.branch, second.error], [sound, 'main', undefined]);
});

const { readRepositories, OVERVIEW_WAIT_MS } = require(srcPaths.file('git-overview'));

const read = (folders, reader, waitMs, patient) => readRepositories(folders, { projectLabel: 'project', read: reader, waitMs, patient });
const snapshot = (branch) => ({ git: true, branch });

/** A read that ends only when the test says so, and how often it was started. */
function pending() {
  const held = { started: 0 };
  held.reader = () => {
    held.started += 1;
    return new Promise((resolve, reject) => Object.assign(held, { resolve, reject }));
  };
  return held;
}

test('the wait for a repository is under the 20 s a phone gives a request', () => {
  assert.ok(OVERVIEW_WAIT_MS < 20_000);
});

test('each folder keeps its mode and source, the project folder its label, and a failure of any kind stays in its entry', async () => {
  const folders = [{ path: '/work/root', project: true }, { path: '/work/track', mode: 'worktree', sourcePath: '/work/app' }, { path: '/work/odd' }, { path: '/work/silent' }];
  const failures = { '/work/root': new Error('disk is locked'), '/work/odd': 'no reason given', '/work/silent': null };
  const entries = await readRepositories(folders, {
    projectLabel: 'project',
    read: (dir) => (dir in failures ? Promise.reject(failures[dir]) : Promise.resolve(snapshot('main'))),
  });
  assert.deepEqual(entries[0], { path: '/work/root', mode: 'in-place', sourcePath: null, project: true, label: 'project', ...UNREAD, error: 'disk is locked' });
  assert.deepEqual(entries[1], { path: '/work/track', mode: 'worktree', sourcePath: '/work/app', ...snapshot('main') });
  assert.deepEqual([entries[2].error, entries[3].error], ['no reason given', 'null']);
});

test('a repository that stalls does not hold the others back, and asking again waits for the same read', async () => {
  const stalled = pending();
  const reader = (dir) => (dir === '/stall/a' ? stalled.reader() : Promise.resolve(snapshot('main')));
  const folders = [{ path: '/stall/a' }, { path: '/stall/b' }];

  const first = await read(folders, reader, 1);
  assert.equal(first[0].error, 'git did not answer within 1 s');
  assert.equal(first[1].branch, 'main');
  assert.equal((await read(folders, reader, 1))[0].error, 'git did not answer within 1 s');
  assert.equal(stalled.started, 1, 'no second read beside the one still running');

  const third = read(folders, reader, 60_000);
  stalled.resolve(snapshot('late'));
  assert.equal((await third)[0].branch, 'late');
  assert.equal(stalled.started, 1);

  const fourth = read(folders, reader, 60_000);
  assert.equal(stalled.started, 2, 'a read that ended is not kept');
  stalled.resolve(snapshot('anew'));
  assert.equal((await fourth)[0].branch, 'anew');
});

test('a late read that fails is read anew the next time', async () => {
  const stalled = pending();
  const folders = [{ path: '/stall/failing' }];
  await read(folders, stalled.reader, 1);
  const next = read(folders, stalled.reader, 60_000);
  stalled.reject(new Error('git status did not answer within 300 s'));
  assert.equal((await next)[0].error, 'git status did not answer within 300 s');
  const after = read(folders, stalled.reader, 60_000);
  assert.equal(stalled.started, 2);
  stalled.resolve(snapshot('back'));
  assert.equal((await after)[0].branch, 'back');
});

/** Reads that each end when the test says so: `ends[n]` is the nth one's. */
function heldReads() {
  const ends = [];
  return {
    ends,
    reader: () =>
      new Promise((resolve, reject) => {
        ends.push({ resolve, reject });
      }),
  };
}

/** The clock of the reads, moved by hand, and the timers with it. */
function clock(t) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return async (ms) => {
    now += ms;
    t.mock.timers.tick(ms);
    await new Promise((resolve) => setImmediate(resolve));
  };
}

const SLOW = [{ path: '/slow/large' }];
const LATE = 'git did not answer within 15 s';

test('a repository that takes longer every time is late once for the window, and is waited for from then on', async (t) => {
  const after = clock(t);
  const held = heldReads();
  const first = read(SLOW, held.reader, undefined, true);
  await after(15_000);
  assert.equal((await first)[0].error, LATE);
  await after(9_000);
  held.ends[0].resolve(snapshot('first'));
  await after(60_000);

  for (const branch of ['second', 'third']) {
    const next = read(SLOW, held.reader, undefined, true);
    await after(24_000);
    held.ends.at(-1).resolve(snapshot(branch));
    assert.equal((await next)[0].branch, branch, 'read anew, and given the time it needs');
  }
  assert.equal(held.ends.length, 3);

  // It stops answering: twice its time, once, then the usual wait, and one read for all who ask.
  const gone = read(SLOW, held.reader, undefined, true);
  await after(48_000);
  assert.equal((await gone)[0].error, 'git did not answer within 48 s');
  const again = read(SLOW, held.reader, undefined, true);
  await after(15_000);
  assert.equal((await again)[0].error, LATE);
  assert.equal(held.ends.length, 4);
});

test('a phone, which drops what takes longer, has the usual wait for a slow repository, and gets the read under way', async (t) => {
  const after = clock(t);
  const held = heldReads();
  const folders = [{ path: '/slow/phone' }];
  const window = read(folders, held.reader, 20_000, true);
  await after(18_000);
  held.ends[0].resolve(snapshot('known'));
  await window;

  const phone = read(folders, held.reader);
  await after(15_000);
  assert.equal((await phone)[0].error, LATE);
  const retried = read(folders, held.reader);
  await after(3_000);
  held.ends[1].resolve(snapshot('late'));
  assert.equal((await retried)[0].branch, 'late');
  assert.equal(held.ends.length, 2, 'the phone did not start a second read');
});

test('a read that hangs is nobody’s to wait for once a newer one has answered', async (t) => {
  const after = clock(t);
  for (const [path, order] of [
    ['/slow/before', 'the newer answers before the other is late'],
    ['/slow/after', 'the newer answers after'],
  ]) {
    const held = heldReads();
    const folders = [{ path }];
    const hangs = read(folders, held.reader);
    await after(10_000);
    const newer = read(folders, held.reader);
    if (path === '/slow/before') held.ends[1].resolve(snapshot('newer'));
    await after(5_000);
    assert.equal((await hangs)[0].error, LATE);
    held.ends[1].resolve(snapshot('newer'));
    assert.equal((await newer)[0].branch, 'newer');
    const next = read(folders, held.reader);
    held.ends[2]?.resolve(snapshot('next'));
    assert.equal((await next)[0].branch, 'next', order);
    // The one that hung ends at last, and changes nothing.
    held.ends[0].resolve(snapshot('old'));
    await after(0);
  }
});
