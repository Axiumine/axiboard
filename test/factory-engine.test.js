// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory engine (src/main/factory/engine.ts): its clock and ticks, the state it reports, the slots, the quota, the
// daily cap and the jobs that wait for their parent.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');
const paths = require('../testing/paths');

const { defaultFactorySettings } = require(paths.file('src/common/factory/settings'));

const fakeTimers = () => {
  const log = [];
  const timers = {
    log,
    setInterval: (fn, ms) => {
      log.push(['set', ms]);
      timers.fn = fn;
      return 42;
    },
    clearInterval: (handle) => {
      log.push(['clear', handle]);
    },
  };
  return timers;
};

test('start runs a tick at once and every 30 seconds, and stop clears the timer and ends the ticks until the next start', async () => {
  const timers = fakeTimers();
  const h = createRig({ timers });
  h.enable();
  h.job();
  h.engine.start();
  h.engine.start();
  assert.deepEqual(timers.log, [['set', 30_000]]);
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  h.engine.stop();
  h.engine.stop();
  assert.deepEqual(timers.log, [
    ['set', 30_000],
    ['clear', 42],
  ]);
  const before = h.names('quota').length;
  timers.fn();
  await h.settle();
  assert.equal(h.names('quota').length, before, 'a stopped engine does not tick');
  h.engine.start();
  await h.settle();
  assert.ok(h.names('quota').length > before, 'a started one does again');
  h.cleanup();
});

test('without injected timers the engine uses the global ones', () => {
  const h = createRig();
  h.engine.stop();
  h.engine.start();
  h.engine.stop();
  assert.equal(h.names('quota').length, 0, 'nothing is enabled, so nothing ticks');
  h.cleanup();
});

test('a tick requested while one runs makes it run once more, and none overlaps', async () => {
  const h = createRig();
  h.enable();
  const gate = h.gate();
  let active = 0;
  let peak = 0;
  h.state.quota = async () => {
    active += 1;
    peak = Math.max(peak, active);
    await gate.promise;
    active -= 1;
    return { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: null };
  };
  const first = h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  const second = h.engine.tick();
  assert.equal(first, second);
  gate.release();
  await first;
  assert.equal(h.names('quota').length, 2);
  assert.equal(peak, 1);
  h.cleanup();
});

test('a project that fails is logged and the others go on; a failing project list is logged too', async () => {
  const h = createRig({
    projectIds: () => ['p1', 'p2'],
    quota: {
      check: async (p) => {
        if (p === 'p1') throw new Error('quota is down');
        return { sessionPercent: 1, weekPercent: 1, resetsAt: null, pausedBy: null };
      },
    },
  });
  h.enable();
  h.deps.store.saveSettings('p2', { ...defaultFactorySettings(), enabled: true, enabledAt: '2026-12-01T00:00:00.000Z' });
  await h.engine.tick();
  assert.deepEqual(h.logs(), ['factory: project p1: quota is down']);
  assert.equal(h.engine.state('p2').quota.sessionPercent, 1);
  h.cleanup();

  const broken = createRig({
    projectIds: () => {
      throw new Error('no projects');
    },
  });
  await broken.engine.tick();
  assert.deepEqual(broken.logs(), ['factory: tick: no projects']);
  broken.cleanup();
});

test('a project that is not enabled is left alone', async () => {
  const h = createRig();
  h.job();
  await h.engine.tick();
  assert.equal(h.names('quota').length, 0);
  assert.equal(h.stage('001-job'), 'queued');
  h.cleanup();
});

test('state reports the settings, the pause, the jobs (active while a step runs), the marks, the quota and the counts', async () => {
  const h = createRig();
  h.enable();
  h.job();
  h.engine.setMark(h.P, 'todo:x', true);
  const gate = h.gate();
  h.deps.stages.impl.intake = async () => {
    await gate.promise;
    return h.deps.stages.impl.spec();
  };
  assert.equal(h.engine.state(h.P).quota, null);
  await h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  const busy = h.engine.state(h.P);
  assert.equal(busy.projectId, 'p1');
  assert.equal(busy.settings.enabled, true);
  assert.equal(busy.paused, false);
  assert.deepEqual(busy.marks, ['todo:x']);
  assert.equal(busy.quota.pausedBy, null);
  assert.equal(busy.running, 1);
  assert.equal(busy.startedToday, 1);
  assert.deepEqual(
    busy.jobs.map((j) => [j.id, j.stage, j.active]),
    [['001-job', 'intake', true]],
  );
  h.engine.pause(h.P, true);
  assert.equal(h.engine.state(h.P).paused, true);
  gate.release(new Error('unused'));
  h.cleanup();
});

test('pause stops everything from starting, and resuming lets it go on', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: '2026-12-01T00:00:00.000Z' });
  h.job();
  h.engine.setMark(h.P, 'todo:marked', true);
  h.item('todo:marked');
  h.engine.pause(h.P, true);
  await h.settle();
  assert.equal(h.stage('001-job'), 'queued');
  assert.equal(h.engine.state(h.P).jobs.length, 1, 'the autopilot does not queue while paused');
  assert.equal(h.names('quota').length, 0);
  h.engine.pause(h.P, false);
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.engine.state(h.P).jobs.length, 2);
  assert.ok(h.names('emit').length > 0);
  h.cleanup();
});

test('a paused quota starts no agent stage but lets the gate run, and holds new jobs back', async () => {
  const h = createRig();
  h.enable({ concurrency: 3 });
  h.state.quota = () => ({ sessionPercent: 90, weekPercent: 10, resetsAt: null, pausedBy: 'quota' });
  h.job({ stage: 'build', round: 1, worktree: '/wt/a', branch: 'job/a', seq: 1 });
  h.job({ stage: 'gate', round: 1, worktree: '/wt/b', branch: 'job/b', seq: 2 });
  h.job({ stage: 'queued', seq: 3 });
  await h.settle();
  assert.equal(h.stage('001-job'), 'build');
  assert.equal(h.stage('002-job'), 'review', 'the gate ran: its checks need no quota');
  assert.equal(h.stage('003-job'), 'queued');
  assert.equal(h.names('stage:build').length, 0);
  assert.equal(h.engine.state(h.P).quota.pausedBy, 'quota');
  h.cleanup();
});

test('jobs in running stages hold the slots: concurrency 1 runs one job at a time, the oldest first', async () => {
  const h = createRig();
  h.enable({ concurrency: 1 });
  h.job({ seq: 1 });
  h.job({ seq: 2 });
  const gate = h.gate();
  const real = h.deps.stages.impl.intake;
  h.deps.stages.impl.intake = async (job) => {
    await gate.promise;
    return real(job);
  };
  await h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((j) => j.stage),
    ['intake', 'queued'],
  );
  gate.release();
  await h.settle();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((j) => j.stage),
    ['pr-ready', 'pr-ready'],
  );
  assert.deepEqual(
    h.names('stage:intake').map((c) => c[1]),
    ['001-job', '002-job'],
  );
  h.cleanup();
});

test('concurrency lowered under the running jobs: only the oldest ones go on', async () => {
  const h = createRig();
  h.enable({ concurrency: 1 });
  h.job({ seq: 1, stage: 'review', round: 1, worktree: '/wt/a', branch: 'job/a' });
  h.job({ seq: 2, stage: 'review', round: 1, worktree: '/wt/b', branch: 'job/b' });
  const gate = h.gate();
  h.deps.stages.impl.review = async () => {
    await gate.promise;
    throw new Error('ended by the test');
  };
  await h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    h.names('stage:review').map((c) => c[1]),
    ['001-job'],
  );
  gate.release();
  await h.settle();
  h.cleanup();
});

test('the daily cap lets dailyJobs jobs start a day; a job created before midnight does not count', async () => {
  const h = createRig();
  h.enable({ concurrency: 3, dailyJobs: 1 });
  const hold = h.gate();
  h.deps.stages.impl.intake = async () => ({ outcome: { stage: 'intake', decision: 'REJECT' }, output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why: 'w' }, costUsd: 0 });
  h.job({ seq: 1 });
  h.job({ seq: 2 });
  await h.settle();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((j) => j.stage),
    ['rejected', 'queued'],
  );
  h.clock.t += 24 * 3600 * 1000;
  await h.settle();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((j) => j.stage),
    ['rejected', 'rejected'],
  );
  hold.release();
  h.cleanup();
});

test('a job that waits for its parent goes on when the parent has a pull request or is merged', async () => {
  const h = createRig();
  h.enable({ concurrency: 2 });
  const parent = h.job({ seq: 1, stage: 'pr-ready', round: 1, worktree: '/wt/p', branch: 'job/p', pr: { number: 3, url: 'u' } });
  h.job({ seq: 2, resumeStage: 'spec', parentJobId: parent.id });
  h.deps.stages.impl.spec = async () => ({ outcome: { stage: 'spec' }, output: {}, costUsd: 0 });
  h.deps.stages.impl.build = async () => ({ outcome: { stage: 'build', status: 'BLOCKED', blocked: 'stop here' }, output: { status: 'BLOCKED' }, costUsd: 0, sessionId: 's' });
  await h.settle();
  assert.equal(h.stage('002-job'), 'needs-human');
  assert.equal(h.get('002-job').humanReason, 'blocked');
  assert.equal(h.get('002-job').parentJobId, parent.id);
  h.cleanup();

  const merged = createRig();
  merged.enable();
  const done = merged.job({ seq: 1, stage: 'merged' });
  merged.job({ seq: 2, resumeStage: 'intake', parentJobId: done.id });
  merged.deps.stages.impl.intake = async () => ({ outcome: { stage: 'intake', decision: 'REJECT' }, output: { risk: 'low', surfaces: [], dependsOn: [], why: 'w' }, costUsd: 0 });
  await merged.settle();
  assert.equal(merged.stage('002-job'), 'rejected');
  merged.cleanup();
});

test('a job that waits for its parent keeps waiting while the parent builds, has no slot or has no parent job', async () => {
  const h = createRig();
  h.enable({ concurrency: 1 });
  const parent = h.job({ seq: 1, stage: 'build', round: 1, worktree: '/wt/p', branch: 'job/p' });
  const gate = h.gate();
  h.deps.stages.impl.build = async () => {
    await gate.promise;
    throw new Error('stopped by the test');
  };
  h.job({ seq: 2, resumeStage: 'spec', parentJobId: parent.id });
  h.job({ seq: 3, resumeStage: 'spec', parentJobId: 'ghost' });
  await h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((j) => j.stage),
    ['build', 'queued', 'queued'],
  );
  h.get('001-job');
  const pr = { ...h.get('001-job'), stage: 'pr-ready' };
  h.deps.store.saveJob(pr);
  await h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.notEqual(h.stage('002-job'), 'queued', 'the parent has a pull request and the slot is free');
  assert.equal(h.stage('003-job'), 'queued', 'a parent that is not there is waited for');
  gate.release();
  await h.settle();
  h.cleanup();
});

test('a job waits no longer when its parent was rejected or stopped: a person decides', async () => {
  for (const ended of ['rejected', 'stopped']) {
    const h = createRig();
    h.enable();
    const parent = h.job({ seq: 1, stage: ended });
    h.job({ seq: 2, resumeStage: 'spec', parentJobId: parent.id });
    await h.settle();
    const child = h.get('002-job');
    assert.equal(child.stage, 'needs-human');
    assert.equal(child.humanReason, 'dependency');
    assert.ok(child.question.includes(`was ${ended}`));
    assert.deepEqual(h.notices(), [`needs-human|Needs your decision: ${child.question}`]);
    h.cleanup();
  }
});
