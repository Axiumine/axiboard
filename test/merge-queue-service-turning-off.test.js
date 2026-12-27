// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of merge-queue-service.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');

const { makeRepo, commit, worktree } = require('../testing/merge-queue-repo');
const { PACKAGE, serviceOf, entry, drained, wait, until, event } = require('./helpers/merge-queue-service-world');

const { runGit } = require('../src/main/factory/git-run');
const { QueueError } = require('../src/main/merge-queue/engine');
const { Drain } = require('../src/main/merge-queue/drain');
const { newEvents, newest } = require('../src/main/merge-queue/events');
const { updateFromTarget } = require('../src/main/merge-queue/update');

test('turning the queue off stops its drain at once, unless another project keeps it', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state } = serviceOf([
    { id: 'a', folders: [repo.root] },
    { id: 'b', folders: [repo.root] },
  ]);
  await service.activate('a');
  await service.activate('b');
  state.entries = [entry('x')];
  await service.tick();
  await service.deactivate('a');
  assert.equal(state.drains[0].request.signal.aborted, false);
  await service.deactivate('b');
  assert.equal(state.drains[0].request.signal.aborted, true);
  service.stop();
});

test('closing the app stops the drain and ends the programs; a stopped queue starts nothing', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, ended } = serviceOf([{ id: 'p', folders: [repo.root] }]);
  await service.activate('p');
  state.entries = [entry('x')];
  await service.tick();
  service.start();
  service.stop();
  assert.equal(state.drains[0].request.signal.aborted, true);
  assert.equal(ended(), 1);
  service.stop();

  const drain = new Drain({ engine: { drain: async () => drained() }, folder: '/x', changed: () => {} });
  drain.stop();
  drain.consider({ entries: [entry('x')], paused: false });
  assert.equal(drain.state, 'idle');
  assert.throws(() => drain.approve(), /being verified/);
});

test('a reset drops the wait, and a drain that fails late after a stop says nothing', async () => {
  let fail;
  const drain = new Drain({
    engine: {
      drain: () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    },
    folder: '/x',
    changed: () => {},
  });
  await (async () => {
    const run = drain.approve();
    fail(new Error('no'));
    await run;
  })();
  assert.equal(drain.state, 'retrying');
  drain.consider({ entries: [entry('x')], paused: false });
  assert.equal(drain.running, false);
  drain.reset();
  drain.consider({ entries: [entry('x')], paused: false });
  drain.reset();
  assert.equal(drain.state, 'running');
  assert.equal(drain.running, true);
  drain.stop();
  fail(new Error('late'));
  await wait(10);
  assert.equal(drain.error, null);
});

test('a queue that cannot be read is said; one that is off or gone is not followed', async () => {
  const repo = makeRepo(PACKAGE);
  const projects = [{ id: 'p', folders: [repo.root] }];
  const { service, state, bump, warned } = serviceOf(projects);
  await assert.rejects(service.pause('p'), /not on/);
  await service.activate('p');
  await assert.rejects(service.pause('p'), /not on/);
  state.status = new QueueError('failed', 'no answer');
  await Promise.all([service.tick(), service.tick()]);
  await service.tick();
  assert.equal(service.view('p').problem, 'no answer');
  assert.equal(service.view('p').status, null);
  assert.deepEqual(await service.repositories('p'), [repo.root]);
  await service.deactivate('p');
  await service.tick();
  assert.equal(service.view('p').enabled, false);
  assert.equal(service.view('p').drain, undefined);

  await service.activate('p');
  await service.projectDeleted('p');
  assert.equal(service.view('p').repository, null);

  await service.activate('p');
  fs.rmSync(repo.base, { recursive: true });
  bump(repo);
  await service.tick();
  assert.equal(service.view('p').drain, undefined);
  assert.deepEqual(warned, []);
  service.stop();
});

test('a look that fails is logged; a system with no merge queue starts nothing', async () => {
  const broken = serviceOf([], {
    projects: () => {
      throw new Error('database closed');
    },
  });
  broken.service.start();
  await until(() => broken.warned.length > 0);
  broken.service.stop();
  assert.equal(broken.warned[0], 'database closed');

  const none = serviceOf([], {
    platform: 'freebsd',
    projects: () => {
      throw new Error('asked');
    },
  });
  none.service.start();
  await wait(30);
  assert.deepEqual(none.warned, []);
  assert.match(none.service.view('p').unsupported, /not available on this system/);
});

test('new events: nothing without a position, and only what is after it', () => {
  const first = newEvents([event(1, 'submitted'), event(2, 'landed')], null);
  assert.deepEqual(first.fresh, []);
  assert.equal(first.cursor.at, 2);
  const next = newEvents([event(2, 'landed'), event(2, 'rejected')], first.cursor);
  assert.deepEqual(
    next.fresh.map((row) => row.kind),
    ['rejected'],
  );
  assert.equal(next.cursor.seen.length, 3);
  // A line written after a later one is still given; one from long before is not.
  const late = newEvents([event(1, 'submitted'), event(2, 'landed'), event(2, 'rejected'), event(2, 'cancelled')], next.cursor);
  assert.deepEqual(
    late.fresh.map((row) => row.kind),
    ['cancelled'],
  );
  const far = newEvents([event(200_000, 'landed')], late.cursor);
  assert.equal(far.cursor.seen.length, 1);
  assert.deepEqual(newEvents([event(3, 'claimed')], far.cursor).fresh, []);
  assert.deepEqual(newEvents([], next.cursor).cursor, next.cursor);
  assert.equal(newest([null, { at: 2, seen: [] }, { at: 1, seen: [] }]).at, 2);
});

test('updating from the target says the one next step, and never in the main folder', async () => {
  const repo = makeRepo();
  const tree = worktree(repo, 's');
  const answer = (sync) => updateFromTarget({ sync }, runGit, tree);
  assert.equal((await answer(async () => ({ targetBranch: 'main', behindBefore: 0 }))).state, 'up-to-date');
  assert.equal((await answer(async () => ({ targetBranch: 'main', behindBefore: 2 }))).state, 'merged');
  const conflict = await answer(async () => {
    throw new QueueError('conflict', 'solve', ['a.txt']);
  });
  assert.deepEqual([conflict.state, conflict.files], ['conflict', ['a.txt']]);
  assert.match(conflict.nextStep, /git commit/);
  await assert.rejects(
    answer(async () => {
      throw new QueueError('dirty', 'Commit first.');
    }),
    /Commit first/,
  );
  await assert.rejects(updateFromTarget({}, runGit, repo.root), /main folder/);
  await assert.rejects(updateFromTarget({}, runGit, os.tmpdir()), /not in a git repository/);
  const { service } = serviceOf([]);
  assert.equal((await service.update(tree)).state, 'up-to-date');
});

test('each look at the queues is said, and none after the app quits', async () => {
  const repo = makeRepo(PACKAGE);
  let looked = 0;
  const { service } = serviceOf([{ id: 'a', folders: [repo.root] }], {
    looked: () => {
      looked += 1;
    },
  });
  await service.tick();
  assert.equal(looked, 1);
  const last = service.tick();
  service.stop();
  await last;
  assert.equal(looked, 1);
});

test('the software factory is told of a queue only for a folder of a repository the project has it on for', async () => {
  const repo = makeRepo(PACKAGE);
  const other = makeRepo(PACKAGE);
  const { service, state } = serviceOf([{ id: 'p', folders: [repo.root] }]);
  const queue = service.factoryQueue();
  assert.equal(await queue.of('p', repo.root), null, 'off');
  await service.activate('p');
  assert.deepEqual(await queue.of('p', repo.root), { target: 'main', strategy: 'merge', gaveUp: null });
  assert.equal(await queue.of('p', other.root), null);
  assert.equal((await queue.engine.submit(repo.root, { owner: 'factory' })).id, 'sent');
  commit(other.root, { '.mq.toml': '[queue]\n' });
  await assert.rejects(queue.engine.submit(other.root, { owner: 'factory' }), /changes \.mq\.toml/);
  assert.equal(await queue.of('p', os.tmpdir()), null);
  state.entries = [entry('a')];
  service.start();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await until(() => state.drains.length === attempt + 1);
    state.drains[attempt].reject(new QueueError('failed', 'push refused'));
  }
  await until(() => service.view('p').drain === 'stopped');
  assert.equal((await queue.of('p', repo.root)).gaveUp, 'push refused');
  service.stop();
});
