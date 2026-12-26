// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue of the projects (src/main/merge-queue/service.ts, repo-queue.ts, drain.ts, events.ts,
// root-sync.ts, update.ts), on real repositories with an engine of its own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ownGitConfig, git, makeRepo, commit, worktree, memoryStore, fakeProgram } = require('../testing/merge-queue-repo');
ownGitConfig();

const { runGit } = require('../src/main/factory/git-run');
const { QueueError } = require('../src/main/merge-queue/engine');
const { MergeQueueService } = require('../src/main/merge-queue/service');
const { Drain } = require('../src/main/merge-queue/drain');
const { newEvents, newest } = require('../src/main/merge-queue/events');
const { syncRoot } = require('../src/main/merge-queue/root-sync');
const { updateFromTarget } = require('../src/main/merge-queue/update');

const PACKAGE = { 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }) };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(what) {
  for (let i = 0; i < 500; i++) {
    if (what()) return;
    await wait(10);
  }
  assert.fail(`never: ${what}`);
}
const entry = (id, state = 'queued') => ({ id, state });
const drained = (extra = {}) => ({ landed: [], rejected: [], paused: false, awaitingApproval: false, ...extra });
const event = (at, kind, entryId) => ({ at, kind, entryId });

/** An engine whose queue is what the test says; `bump` changes the queue's file as the program would. */
function fakeEngine() {
  const state = { entries: [], events: [], paused: false, target: 'main', asked: [], drains: [], status: null };
  const engine = {
    status: async () => {
      if (state.status) throw state.status;
      return { targetBranch: state.target, entries: state.entries, paused: state.paused };
    },
    events: async () => state.events,
    drain: (_folder, request) => new Promise((resolve, reject) => {
      state.drains.push({ request, resolve, reject });
      request.signal.addEventListener('abort', () => reject(new QueueError('stopped', 'stopped')));
    }),
    sync: async () => ({ targetBranch: 'main', behindBefore: 0 }),
    submit: async (_folder, request) => ({ id: 'sent', ...request }),
  };
  for (const name of ['pause', 'resume', 'cancel', 'retry']) engine[name] = async (_folder, id) => { state.asked.push(id ? `${name} ${id}` : name); };
  return { engine, state };
}

function serviceOf(projects, extra = {}) {
  const fake = fakeEngine();
  const emitted = [];
  const warned = [];
  const events = [];
  let ended = 0;
  const service = new MergeQueueService({
    engine: fake.engine, git: runGit, run: fakeProgram(), program: () => 'git-mq', store: memoryStore(),
    projects: () => projects, checkCommand: () => '', platform: 'linux', intervalMs: 10, delays: [10, 10],
    emit: id => emitted.push(id), warn: message => warned.push(message), endPrograms: () => { ended += 1; }, ...extra,
  });
  service.onEvent((ids, repository, happened) => events.push({ ids, repository, happened }));
  const bump = (repo, text = 'x') => {
    fs.mkdirSync(path.join(repo.root, '.git', 'mq'), { recursive: true });
    fs.appendFileSync(path.join(repo.root, '.git', 'mq', 'state.json'), text);
  };
  return { service, ...fake, emitted, warned, events, bump, ended: () => ended };
}

test('the view changes only when the queue does, and events are given once, also after a restart', async () => {
  const repo = makeRepo(PACKAGE);
  const projects = [{ id: 'a', folders: [repo.root] }, { id: 'b', folders: [repo.root] }, { id: 'off', folders: [repo.root] }];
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
  assert.deepEqual(one.events.map(row => [row.ids, row.happened.kind]), [[['a', 'b'], 'submitted'], [['a', 'b'], 'rejected']]);
  one.bump(repo);
  await one.service.tick();
  assert.equal(one.events.length, 2);
  one.service.stop();

  // The app starts again, and the file was cut meanwhile.
  const two = serviceOf(projects, { store });
  two.state.events = [event(2000, 'rejected', 'x'), event(3000, 'retried', 'x')];
  await two.service.tick();
  assert.deepEqual(two.events.map(row => row.happened.kind), ['retried']);
  two.service.stop();
});

test('a landing brings the main folder up when it can, and says when it cannot', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state, bump, warned } = serviceOf([{ id: 'p', folders: [repo.root] }]);
  service.onEvent(() => { throw new Error('a listener that fails'); });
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
  const { service, state, bump } = serviceOf([{ id: 'a', folders: [repo.root] }, { id: 'b', folders: [repo.root] }]);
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
  engine.resume = async () => { service.stop(); };
  await service.resume('p');
  assert.equal(state.drains.length, 0);
});

test('turning the queue off stops its drain at once, unless another project keeps it', async () => {
  const repo = makeRepo(PACKAGE);
  const { service, state } = serviceOf([{ id: 'a', folders: [repo.root] }, { id: 'b', folders: [repo.root] }]);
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
  const drain = new Drain({ engine: { drain: () => new Promise((_resolve, reject) => { fail = reject; }) }, folder: '/x', changed: () => {} });
  await (async () => { const run = drain.approve(); fail(new Error('no')); await run; })();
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
  const broken = serviceOf([], { projects: () => { throw new Error('database closed'); } });
  broken.service.start();
  await until(() => broken.warned.length > 0);
  broken.service.stop();
  assert.equal(broken.warned[0], 'database closed');

  const none = serviceOf([], { platform: 'freebsd', projects: () => { throw new Error('asked'); } });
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
  assert.deepEqual(next.fresh.map(row => row.kind), ['rejected']);
  assert.equal(next.cursor.seen.length, 3);
  // A line written after a later one is still given; one from long before is not.
  const late = newEvents([event(1, 'submitted'), event(2, 'landed'), event(2, 'rejected'), event(2, 'cancelled')], next.cursor);
  assert.deepEqual(late.fresh.map(row => row.kind), ['cancelled']);
  const far = newEvents([event(200_000, 'landed')], late.cursor);
  assert.equal(far.cursor.seen.length, 1);
  assert.deepEqual(newEvents([event(3, 'claimed')], far.cursor).fresh, []);
  assert.deepEqual(newEvents([], next.cursor).cursor, next.cursor);
  assert.equal(newest([null, { at: 2, seen: [] }, { at: 1, seen: [] }]).at, 2);
});

test('updating from the target says the one next step, and never in the main folder', async () => {
  const repo = makeRepo();
  const tree = worktree(repo, 's');
  const answer = sync => updateFromTarget({ sync }, runGit, tree);
  assert.equal((await answer(async () => ({ targetBranch: 'main', behindBefore: 0 }))).state, 'up-to-date');
  assert.equal((await answer(async () => ({ targetBranch: 'main', behindBefore: 2 }))).state, 'merged');
  const conflict = await answer(async () => { throw new QueueError('conflict', 'solve', ['a.txt']); });
  assert.deepEqual([conflict.state, conflict.files], ['conflict', ['a.txt']]);
  assert.match(conflict.nextStep, /git commit/);
  await assert.rejects(answer(async () => { throw new QueueError('dirty', 'Commit first.'); }), /Commit first/);
  await assert.rejects(updateFromTarget({}, runGit, repo.root), /main folder/);
  await assert.rejects(updateFromTarget({}, runGit, os.tmpdir()), /not in a git repository/);
  const { service } = serviceOf([]);
  assert.equal((await service.update(tree)).state, 'up-to-date');
});

test('each look at the queues is said, and none after the app quits', async () => {
  const repo = makeRepo(PACKAGE);
  let looked = 0;
  const { service } = serviceOf([{ id: 'a', folders: [repo.root] }], { looked: () => { looked += 1; } });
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
