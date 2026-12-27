// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue of the projects (src/main/merge-queue/service.ts, repo-queue.ts, drain.ts, events.ts,
// root-sync.ts, update.ts), on real repositories with an engine of its own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { git, makeRepo, commit, memoryStore } = require('../testing/merge-queue-repo');
const { PACKAGE, serviceOf, event, entry, drained, until, wait } = require('./helpers/merge-queue-service-world');

const { runGit } = require('../src/main/factory/git-run');
const { QueueError } = require('../src/main/merge-queue/engine');
const { syncRoot } = require('../src/main/merge-queue/root-sync');

test('the view changes only when the queue does, and events are given once, also after a restart', async () => {
  const repo = makeRepo(PACKAGE);
  const projects = [
    { id: 'a', folders: [repo.root] },
    { id: 'b', folders: [repo.root] },
    { id: 'off', folders: [repo.root] },
  ];
  const store = memoryStore();
  const one = serviceOf(projects, { store });
  await one.service.activate('a');
  await one.service.activate('b');
  one.state.events = [event(1000, 'landed', 'old')];
  one.emitted.length = 0;
  await one.service.tick();
  assert.deepEqual(one.emitted, ['a', 'b']);
  assert.deepEqual(one.events, []);
  await one.service.tick();
  assert.deepEqual(one.emitted, ['a', 'b']);

  one.state.events = [...one.state.events, event(1000, 'submitted', 'x'), event(2000, 'rejected', 'x'), { at: null, kind: 'other' }];
  one.bump(repo);
  await one.service.tick();
  assert.deepEqual(
    one.events.map((row) => [row.ids, row.happened.kind]),
    [
      [['a', 'b'], 'submitted'],
      [['a', 'b'], 'rejected'],
    ],
  );
  one.bump(repo);
  await one.service.tick();
  assert.equal(one.events.length, 2);
  one.service.stop();

  // The app starts again, and the file was cut meanwhile.
  const two = serviceOf(projects, { store });
  two.state.events = [event(2000, 'rejected', 'x'), event(3000, 'retried', 'x')];
  await two.service.tick();
  assert.deepEqual(
    two.events.map((row) => row.happened.kind),
    ['retried'],
  );
  two.service.stop();
});

test('a landing brings the main folder up when it can, and says when it cannot', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, bump, warned } = serviceOf([{ id: 'p', folders: [repo.root] }]);
  service.onEvent(() => {
    throw new Error('a listener that fails');
  });
  await service.activate('p');
  await service.tick();
  const other = path.join(repo.base, 'other');
  git(repo.base, 'clone', '--quiet', repo.origin, other);
  commit(other, { new: 'x' });
  git(other, 'push', '--quiet');
  fs.writeFileSync(path.join(repo.root, 'draft'), 'x');
  state.events = [event(1000, 'landed', 'x')];
  bump(repo);
  await service.tick();
  assert.equal(service.view('p').mainFolder.state, 'dirty');
  assert.deepEqual(warned, ['a listener that fails']);
  fs.unlinkSync(path.join(repo.root, 'draft'));
  bump(repo);
  await service.tick();
  assert.deepEqual(service.view('p').mainFolder, { state: 'synced', message: null });
  assert.ok(fs.existsSync(path.join(repo.root, 'new')));
  service.stop();
});

test('the main folder is left alone elsewhere than on the target, apart from origin, or without it', async () => {
  const repo = makeRepo();
  const other = path.join(repo.base, 'other');
  git(repo.base, 'clone', '--quiet', repo.origin, other);
  commit(other, { new: 'x' });
  git(other, 'push', '--quiet');
  assert.equal((await syncRoot(runGit, repo.root, 'release')).state, 'other-branch');
  commit(repo.root, { mine: 'x' });
  assert.equal((await syncRoot(runGit, repo.root, 'main')).state, 'diverged');
  git(repo.root, 'remote', 'set-url', 'origin', path.join(repo.base, 'gone'));
  assert.equal((await syncRoot(runGit, repo.root, 'main')).state, 'failed');
  git(repo.root, 'checkout', '--quiet', '--detach');
  assert.match((await syncRoot(runGit, repo.root, 'main')).message, /no branch/);
});

test('a drain starts only with something queued, one for the repository', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, bump } = serviceOf([
    { id: 'a', folders: [repo.root] },
    { id: 'b', folders: [repo.root] },
  ]);
  await service.activate('a');
  await service.activate('b');
  await service.tick();
  assert.equal(state.drains.length, 0);
  state.entries = [entry('x')];
  bump(repo);
  await service.tick();
  bump(repo);
  await service.tick();
  assert.equal(state.drains.length, 1);
  assert.equal(service.view('b').drain, 'running');
  state.entries = [entry('x', 'landed')];
  state.drains[0].resolve(drained({ landed: ['x'] }));
  await until(() => service.view('a').drain === 'idle');
  await service.tick();
  assert.equal(state.drains.length, 1);
  service.stop();
});

test('what a drain cannot move waits for the queue to change; a batch to approve waits for approval', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, bump } = serviceOf([{ id: 'p', folders: [repo.root] }]);
  await service.activate('p', { landing: 'approve' });
  state.entries = [entry('x')];
  await service.tick();
  state.drains[0].resolve(drained({ awaitingApproval: true }));
  await until(() => service.view('p').drain === 'awaiting-approval');
  await service.tick();
  await service.tick();
  assert.equal(state.drains.length, 1);

  state.entries = [entry('x'), entry('unseen')];
  await assert.rejects(service.approve('p', ['x']), /More commits are waiting than you were shown/);
  assert.equal(state.drains.length, 1, 'nothing is pushed');
  state.entries = [entry('x')];
  // It answers as the drain starts, not when the checks end.
  await service.approve('p', ['x']);
  assert.deepEqual(state.drains[1].request.push, true);
  assert.equal(service.view('p').drain, 'running');
  await assert.rejects(service.approve('p', ['x']), /being verified/);
  state.drains[1].resolve(drained());
  await until(() => service.view('p').drain === 'idle');
  await service.tick();
  assert.equal(state.drains.length, 2);
  state.entries = [entry('x'), entry('y')];
  bump(repo);
  await service.tick();
  assert.equal(state.drains.length, 3);
  state.drains[2].resolve(drained({ paused: true }));
  await until(() => service.view('p').drain === 'idle');
  service.stop();
});

test('a failed drain starts again, ever later, and gives up; an action of the user starts afresh', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, bump } = serviceOf([{ id: 'p', folders: [repo.root] }]);
  await service.activate('p');
  state.entries = [entry('x')];
  service.start();
  service.start();
  const fail = async (n, error) => {
    await until(() => state.drains.length === n);
    state.drains[n - 1].reject(error);
  };
  await fail(1, new QueueError('busy', 'locked'));
  await fail(2, new Error('broke'));
  await fail(3, new Error('broke'));
  await fail(4, new Error('broke again'));
  await until(() => service.view('p').drain === 'stopped');
  assert.equal(service.view('p').problem, 'broke again');
  await wait(50);
  assert.equal(state.drains.length, 4);
  await service.resume('p');
  await until(() => state.drains.length === 5);
  state.paused = true;
  state.drains[4].resolve(drained({ paused: true }));
  bump(repo);
  await service.pause('p');
  await service.cancel('p', 'x');
  await service.retry('p', 'x');
  assert.deepEqual(state.asked, ['resume', 'pause', 'cancel x', 'retry x']);
  service.stop();
});

test('two looks at once follow a repository once, and one that ends after the quit follows none', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state } = serviceOf([{ id: 'p', folders: [repo.root] }]);
  await service.activate('p');
  state.entries = [entry('x')];
  await Promise.all([service.tick(), service.tick()]);
  assert.equal(state.drains.length, 1);
  service.stop();
  const late = serviceOf([{ id: 'p', folders: [repo.root] }]);
  await late.service.activate('p');
  late.state.entries = [entry('x')];
  const look = late.service.tick();
  late.service.stop();
  await look;
  assert.equal(late.state.drains.length, 0);
});

test('an action that ends after the quit starts nothing', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, engine } = serviceOf([{ id: 'p', folders: [repo.root] }]);
  await service.activate('p');
  await service.tick();
  state.entries = [entry('x')];
  engine.resume = async () => {
    service.stop();
  };
  await service.resume('p');
  assert.equal(state.drains.length, 0);
});
