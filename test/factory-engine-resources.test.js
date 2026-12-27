// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The machine room of the factory engine (src/main/factory/engine-tick.ts): a new stage starts beside a running one only
// while the load and the free memory of the computer allow it, the first stage always starts, and the state says when the
// factory waits for the machine.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');
const { createFactoryEngine } = require('../src/main/factory/engine');

const CALM = { load: 1, cpus: 4, freeMb: 8000 };
const waitingFor = (h) => h.engine.state(h.P).waitingFor;
/** A tick, and then the time the steps it started need to reach their stage. */
async function tick(h) {
  await h.engine.tick();
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

/** An engine whose machine answers with `h.machine.now`, and whose builds hold until released. */
function rig(settings = {}, machine = CALM) {
  const reading = { now: machine };
  const h = createRig({ machine: () => reading.now });
  h.machine = reading;
  h.enable({ concurrency: 3, ...settings });
  const hold = h.gate();
  const started = [];
  h.deps.stages.impl.build = async (job, input) => {
    started.push(job.id);
    if (job.id !== 'late') await hold.promise;
    return { outcome: { stage: 'build', status: 'READY' }, output: { status: 'READY' }, costUsd: 0, sessionId: input.sessionId };
  };
  h.hold = hold;
  h.started = started;
  return h;
}

const building = (h, seq, extra = {}) => h.job({ seq, stage: 'build', round: 1, worktree: `/wt/${seq}`, branch: `job/${seq}`, ...extra });

test('a calm machine starts the stages up to the concurrency', async () => {
  const h = rig();
  [1, 2, 3].forEach((seq) => building(h, seq));
  await tick(h);
  assert.deepEqual(h.started, ['001-job', '002-job', '003-job']);
  assert.equal(waitingFor(h), undefined);
  assert.deepEqual(h.engine.state(h.P).resources, CALM);
  h.hold.release();
  await h.settle();
  h.cleanup();
});

test('a busy machine starts the first stage and holds the others back, and the state says it waits for resources', async () => {
  const h = rig({}, { load: 8, cpus: 4, freeMb: 8000 });
  [1, 2, 3].forEach((seq) => building(h, seq));
  await tick(h);
  assert.deepEqual(h.started, ['001-job'], 'the first stage always starts, the others wait');
  assert.equal(waitingFor(h), 'resources');
  assert.deepEqual(h.engine.state(h.P).resources, { load: 8, cpus: 4, freeMb: 8000 });
  assert.equal(h.engine.state(h.P).running, 3, 'the jobs keep their slots');
  h.machine.now = CALM;
  h.hold.release();
  await h.settle();
  assert.equal(waitingFor(h), undefined);
  assert.deepEqual(h.stage('002-job'), 'pr-ready', 'the machine has room again: they go on');
  h.cleanup();
});

test('the factory is not stopped for good by a busy machine: with no stage running, the next one starts', async () => {
  const h = rig({}, { load: 40, cpus: 4, freeMb: 10 });
  building(h, 1);
  await tick(h);
  assert.deepEqual(h.started, ['001-job']);
  h.hold.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(waitingFor(h), undefined, 'nothing waited');
  h.cleanup();
});

test('the load is measured over the cores, and the memory is a floor: each holds a second stage back on its own', async () => {
  for (const [machine, held] of [
    [{ load: 3.6, cpus: 4, freeMb: 8000 }, false], // 0.9 per core is not over 0.9
    [{ load: 3.7, cpus: 4, freeMb: 8000 }, true],
    [{ load: 0, cpus: 4, freeMb: 1024 }, false], // 1024 MB is not under 1024 MB
    [{ load: 0, cpus: 4, freeMb: 1023 }, true],
    [{ load: 1, cpus: 0, freeMb: 8000 }, true], // no core counted is one core
  ]) {
    const h = rig({}, machine);
    building(h, 1);
    building(h, 2);
    await tick(h);
    assert.equal(h.started.length, held ? 1 : 2, JSON.stringify(machine));
    assert.equal(waitingFor(h), held ? 'resources' : undefined, JSON.stringify(machine));
    h.hold.release();
    await h.settle();
    h.cleanup();
  }
});

test("the limits are the project's own settings", async () => {
  const h = rig({ resources: { maxLoadPerCpu: 2, minFreeMemoryMb: 100 } }, { load: 6, cpus: 4, freeMb: 150 });
  building(h, 1);
  building(h, 2);
  await tick(h);
  assert.equal(h.started.length, 2, '1.5 per core and 150 MB are inside 2 and 100');
  h.hold.release();
  await h.settle();
  h.cleanup();
});

test('queued jobs wait in the queue while the machine is busy beside a running stage, and move when it has room', async () => {
  const h = rig({}, { load: 8, cpus: 4, freeMb: 8000 });
  building(h, 1);
  h.job({ seq: 2 });
  h.job({ seq: 3 });
  await tick(h);
  assert.deepEqual([h.stage('002-job'), h.stage('003-job')], ['queued', 'queued']);
  assert.equal(waitingFor(h), 'resources');
  h.machine.now = CALM;
  await tick(h);
  assert.notEqual(h.stage('002-job'), 'queued');
  assert.notEqual(h.stage('003-job'), 'queued');
  h.hold.release();
  await h.settle();
  h.cleanup();
});

test('with no stage running, queued jobs move into their slots whatever the machine says', async () => {
  const h = rig({}, { load: 8, cpus: 4, freeMb: 8000 });
  h.job({ seq: 1 });
  h.job({ seq: 2 });
  await tick(h);
  assert.notEqual(h.stage('001-job'), 'queued');
  assert.notEqual(h.stage('002-job'), 'queued', 'nothing runs yet: the machine holds nothing back');
  h.cleanup();
});

test('a busy machine with nothing to start does not say the factory waits', async () => {
  const h = rig({}, { load: 8, cpus: 4, freeMb: 8000 });
  building(h, 1);
  await tick(h);
  assert.equal(waitingFor(h), undefined);
  assert.equal(h.engine.state(h.P).resources.load, 8);
  h.hold.release();
  await h.settle();
  h.cleanup();
});

test('a job that waits for another one that ended goes to a person even when the machine is busy', async () => {
  const h = rig({}, { load: 8, cpus: 4, freeMb: 8000 });
  building(h, 1);
  h.job({ seq: 2, stage: 'rejected' });
  h.job({ seq: 3, stage: 'queued', resumeStage: 'spec', parentJobId: '002-job', dependsOn: ['todo:t2'] });
  await tick(h);
  assert.equal(h.stage('003-job'), 'needs-human');
  assert.equal(h.get('003-job').humanReason, 'dependency');
  h.hold.release();
  await h.settle();
  h.cleanup();
});

test('the tab hears when the factory starts and stops waiting for the machine, and not at every tick', async () => {
  const h = rig({}, { load: 8, cpus: 4, freeMb: 8000 });
  building(h, 1);
  building(h, 2);
  const emits = () => h.names('emit').length;
  await tick(h);
  const waiting = emits();
  await tick(h);
  assert.equal(emits(), waiting, 'still waiting: nothing new to tell');
  h.machine.now = CALM;
  await tick(h);
  assert.ok(emits() > waiting, 'the wait ended');
  h.hold.release();
  await h.settle();
  h.cleanup();
});

test('a machine that cannot be read is logged, and holds nothing back', async () => {
  const h = createRig({
    machine: () => {
      throw new Error('no vm_stat');
    },
  });
  h.enable({ concurrency: 2 });
  h.deps.stages.impl.build = async (job, input) => ({ outcome: { stage: 'build', status: 'READY' }, output: { status: 'READY' }, costUsd: 0, sessionId: input.sessionId });
  building(h, 1);
  building(h, 2);
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.ok(h.logs().includes('factory: machine: no vm_stat'));
  assert.equal(h.engine.state(h.P).resources, undefined);
  assert.equal(waitingFor(h), undefined);
  h.cleanup();
});

test('an engine given no machine reads none: the state has no resources', async () => {
  const h = createRig();
  h.enable({ concurrency: 2 });
  building(h, 1);
  await h.settle();
  assert.equal('resources' in h.engine.state(h.P), false);
  assert.equal('waitingFor' in h.engine.state(h.P), false);
  h.cleanup();
});

test('a paused project, and one that is not enabled, show no wait', async () => {
  const h = rig({}, { load: 8, cpus: 4, freeMb: 8000 });
  building(h, 1);
  building(h, 2);
  await tick(h);
  assert.equal(waitingFor(h), 'resources');
  h.engine.pause(h.P, true);
  await tick(h);
  assert.equal(waitingFor(h), undefined);
  assert.equal(h.engine.state(h.P).resources, undefined);
  h.engine.pause(h.P, false);
  await tick(h);
  assert.equal(waitingFor(h), 'resources');
  h.engine.revoke(h.P, 'enable');
  await tick(h);
  assert.equal(waitingFor(h), undefined);
  h.hold.release();
  await h.settle();
  h.cleanup();
});

/** A rig over two projects: the second one has the settings of the first. */
function twoProjects(machine) {
  const h = rig({}, machine);
  h.deps.projectIds = () => ['p1', 'p2'];
  h.engine = createFactoryEngine(h.deps);
  h.deps.store.saveSettings('p2', { ...h.deps.store.settings('p1') });
  return h;
}

test('a busy machine holds back the first stage of a project too while a stage of another project runs', async () => {
  const h = twoProjects({ load: 8, cpus: 4, freeMb: 8000 });
  const first = building(h, 1);
  h.deps.store.saveJob({ ...first, id: '001-p2job', projectId: 'p2', worktree: '/wt/p2', branch: 'job/p2' });
  await tick(h);
  assert.equal(h.started.length, 1, 'the machine is busy: one stage in all, not one for each project');
  h.machine.now = CALM;
  await tick(h);
  assert.equal(h.started.length, 2, 'the other project starts when the machine has room');
  h.hold.release();
  await h.settle();
  h.cleanup();
});

test('queued jobs of a project wait while the machine is busy and a stage of another project runs', async () => {
  const h = twoProjects({ load: 8, cpus: 4, freeMb: 8000 });
  const running = building(h, 2);
  h.deps.store.saveJob({ ...running, id: '001-p2job', projectId: 'p2', seq: 1, stage: 'queued', round: 0, worktree: undefined, branch: undefined });
  await tick(h);
  assert.equal(h.deps.store.getJob('p2', '001-p2job').stage, 'queued', 'a stage runs elsewhere and the machine is busy');
  h.machine.now = CALM;
  await tick(h);
  assert.notEqual(h.deps.store.getJob('p2', '001-p2job').stage, 'queued');
  h.hold.release();
  await h.settle();
  h.cleanup();
});
