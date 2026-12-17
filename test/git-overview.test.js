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
  git: true, branch: 'unavailable', detached: false, head: '', dirty: false, ahead: null, behind: null, operation: null,
  changes: [], stats: { insertions: 0, deletions: 0 }, commits: [],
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

const read = (folders, reader, waitMs) => readRepositories(folders, { projectLabel: 'project', read: reader, waitMs });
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
  const folders = [
    { path: '/work/root', project: true },
    { path: '/work/track', mode: 'worktree', sourcePath: '/work/app' },
    { path: '/work/odd' },
    { path: '/work/silent' },
  ];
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
