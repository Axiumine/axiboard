// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the service does after a change that no file of the queue shows (src/main/merge-queue/service.ts,
// repo-queue.ts, drain.ts): new settings, a main folder cleaned, a pause cut short, a repository that went.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ownGitConfig, git, makeRepo, commit, memoryStore, fakeProgram } = require('../testing/merge-queue-repo');
ownGitConfig();

const { runGit } = require('../src/main/factory/git-run');
const { readSettings, saveSettings } = require('../src/main/merge-queue/settings');
const { QueueError } = require('../src/main/merge-queue/engine');
const { MergeQueueService } = require('../src/main/merge-queue/service');

const PACKAGE = { 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }) };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what) {
  for (const end = performance.now() + 60_000; performance.now() < end;) {
    if (what()) return;
    await wait(10);
  }
  assert.fail(`never: ${what}`);
}
const drained = (extra = {}) => ({ landed: [], rejected: [], paused: false, awaitingApproval: false, ...extra });

function fakeEngine() {
  const state = { entries: [], events: [], paused: false, target: 'main', drains: [] };
  const engine = {
    status: async () => ({ targetBranch: state.target, entries: state.entries, paused: state.paused }),
    events: async () => state.events,
    drain: (_folder, request) =>
      new Promise((resolve, reject) => {
        state.drains.push({ request, resolve, reject });
        request.signal.addEventListener('abort', () => reject(new QueueError('stopped', 'stopped')));
      }),
  };
  return { engine, state };
}

function serviceOf(projects, extra = {}) {
  const fake = fakeEngine();
  const emitted = [];
  const service = new MergeQueueService({
    engine: fake.engine,
    git: runGit,
    run: fakeProgram(),
    program: () => 'git-mq',
    store: memoryStore(),
    projects: () => projects,
    checkCommand: () => '',
    platform: 'linux',
    delays: [10, 10],
    resyncMs: 0,
    emit: (id) => emitted.push(id),
    warn: () => {},
    endPrograms: () => {},
    ...extra,
  });
  const bump = (repo) => {
    fs.mkdirSync(path.join(repo.root, '.git', 'mq'), { recursive: true });
    fs.appendFileSync(path.join(repo.root, '.git', 'mq', 'state.json'), 'x');
  };
  return { service, ...fake, emitted, bump };
}
const one = (repo) => [{ id: 'p', folders: [repo.root] }];

/** A commit on origin that the main folder does not have. */
function ahead(repo, name) {
  const other = path.join(repo.base, `other-${name}`);
  git(repo.base, 'clone', '--quiet', repo.origin, other);
  commit(other, { [name]: 'x' });
  git(other, 'push', '--quiet');
  git(repo.root, 'fetch', '--quiet');
}

test('a change of the settings starts the queue afresh: what waited for approval lands', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, emitted } = serviceOf([
    { id: 'a', folders: [repo.root] },
    { id: 'b', folders: [repo.root] },
  ]);
  await service.activate('a', { landing: 'approve' });
  await service.activate('b');
  state.entries = [{ id: 'x', state: 'queued' }];
  await service.tick();
  state.drains[0].resolve(drained({ awaitingApproval: true }));
  await until(() => service.view('a').drain === 'awaiting-approval');

  emitted.length = 0;
  await service.activate('a', { landing: 'direct' });
  assert.ok(emitted.includes('b'), 'the project that shares the repository is told');
  await service.tick();
  assert.equal(state.drains.length, 2);
  assert.equal(service.view('b').landing, 'direct');

  // A drain that runs while the settings change is stopped.
  await service.activate('a', { landing: 'approve' });
  assert.equal(state.drains[1].request.signal.aborted, true);
  service.stop();
});

test('a queue that would land on another branch than the one chosen is not drained', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, bump } = serviceOf(one(repo));
  await service.activate('p', { landing: 'approve' });
  state.entries = [{ id: 'x', state: 'queued' }];
  state.target = 'feature/mine';
  await service.tick();
  assert.equal(state.drains.length, 0);
  assert.match(service.view('p').problem, /feature\/mine.*not.*main/);
  assert.equal(service.view('p').mainFolder, null);
  await assert.rejects(service.approve('p', ['x']), /feature\/mine/);
  state.target = 'main';
  bump(repo);
  await service.tick();
  assert.equal(state.drains.length, 1);
  assert.equal(service.view('p').problem, null);
  service.stop();
});

test('a main folder that was not updated is tried again, and at the next start of the app', async () => {
  const repo = makeRepo(PACKAGE);
  const store = memoryStore();
  const first = serviceOf(one(repo), { store });
  await first.service.activate('p');
  await first.service.tick();
  assert.deepEqual(first.service.view('p').mainFolder, { state: 'synced', message: null });
  fs.writeFileSync(path.join(repo.root, 'draft'), 'x');
  ahead(repo, 'new');
  first.state.events = [{ at: 1000, kind: 'landed', entryId: 'x' }];
  first.bump(repo);
  await first.service.tick();
  assert.equal(first.service.view('p').mainFolder.state, 'dirty');
  fs.unlinkSync(path.join(repo.root, 'draft'));
  await first.service.tick();
  assert.equal(first.service.view('p').mainFolder.state, 'synced');
  assert.ok(fs.existsSync(path.join(repo.root, 'new')));
  first.service.stop();

  ahead(repo, 'later');
  fs.writeFileSync(path.join(repo.root, 'draft'), 'x');
  const second = serviceOf(one(repo), { store, resyncMs: 60_000 });
  await second.service.tick();
  assert.equal(second.service.view('p').mainFolder.state, 'dirty');
  fs.unlinkSync(path.join(repo.root, 'draft'));
  await second.service.tick();
  assert.equal(second.service.view('p').mainFolder.state, 'dirty', 'not before its time');
  second.service.stop();

  // Without a time of its own the wait is half a minute.
  fs.writeFileSync(path.join(repo.root, 'draft'), 'x');
  const third = serviceOf(one(repo), { store, resyncMs: undefined });
  await third.service.tick();
  fs.unlinkSync(path.join(repo.root, 'draft'));
  await third.service.tick();
  assert.equal(third.service.view('p').mainFolder.state, 'dirty');
  third.service.stop();
});

test('a paused queue with entries left in verification is drained once, to put them back', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, bump } = serviceOf(one(repo));
  await service.activate('p');
  state.paused = true;
  state.entries = [{ id: 'x', state: 'queued' }];
  await service.tick();
  assert.equal(state.drains.length, 0);
  state.entries = [{ id: 'x', state: 'verifying' }];
  bump(repo);
  await service.tick();
  assert.equal(state.drains.length, 1);
  state.drains[0].resolve(drained({ paused: true }));
  await until(() => service.view('p').drain === 'idle');
  await service.tick();
  await service.tick();
  assert.equal(state.drains.length, 1);
  service.stop();
});

test('a recovery that finds another drain says nothing; one that fails is tried again', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, bump } = serviceOf(one(repo));
  await service.activate('p');
  state.paused = true;
  state.entries = [{ id: 'x', state: 'verifying' }];
  await service.tick();
  state.drains[0].reject(new QueueError('busy', 'locked'));
  await until(() => service.view('p').drain === 'idle');
  assert.equal(service.view('p').problem, null);
  bump(repo);
  await service.tick();
  assert.equal(state.drains.length, 1);

  state.entries = [{ id: 'y', state: 'verifying' }];
  bump(repo);
  await service.tick();
  state.drains[1].reject(new Error('broke'));
  await until(() => service.view('p').drain === 'retrying');
  await wait(30);
  await service.tick();
  assert.equal(state.drains.length, 3);
  service.stop();
});

test('a repository that went while the app was closed is said, once, and followed when it is back', async () => {
  const repo = makeRepo(PACKAGE);
  const store = memoryStore();
  await serviceOf(one(repo), { store }).service.activate('p');
  fs.renameSync(repo.root, `${repo.root}-moved`);
  const { service, emitted } = serviceOf(one(repo), { store });
  await service.tick();
  await service.tick();
  assert.equal(service.view('p').problem, 'This repository is not there any more.');
  assert.deepEqual(emitted, ['p']);
  fs.renameSync(`${repo.root}-moved`, repo.root);
  await service.tick();
  assert.equal(service.view('p').problem, null);

  service.stop();

  // Turned off while it is gone: nothing is left to say.
  fs.renameSync(repo.root, `${repo.root}-moved`);
  const later = serviceOf(one(repo), { store });
  await later.service.tick();
  await later.service.deactivate('p');
  assert.equal(later.service.view('p').problem, undefined);
});

test('an approval counts the commits that wait and the ones being verified, not those that are over', async () => {
  const repo = makeRepo(PACKAGE);
  const store = memoryStore();
  const { service, state } = serviceOf(one(repo), { store });
  await service.activate('p', { landing: 'approve' });
  await service.tick();
  state.entries = [
    { id: 'over', state: 'landed' },
    { id: 'x', state: 'verifying' },
  ];
  await assert.rejects(service.approve('p', []), /More commits are waiting/);
  // The engine a queue was turned on with is said with its state.
  assert.equal(service.view('p').engine, undefined);
  saveSettings(store, 'p', { ...readSettings(store, 'p'), engine: 'native' });
  assert.equal(service.view('p').engine, 'native');
  service.stop();
});
