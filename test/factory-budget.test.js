// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the jobs may spend (engine-budget.ts), as the engine keeps to it, and the pull requests the autopilot may leave waiting (autopilot.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const DAY = 24 * 60 * 60_000;
const TREE = { worktree: '/wt/job', branch: 'job/001-job', round: 1, roundLimit: 3, reviewers: {} };

/** A rig whose stages cost a dollar each, and what they were left to spend. */
function rig(rules, over = {}) {
  const h = createRig();
  h.enable({ ...over, rules });
  const left = [];
  for (const name of ['intake', 'spec', 'review', 'approve']) {
    const stage = h.deps.stages.impl[name];
    h.deps.stages.impl[name] = async (job, opts) => {
      left.push(opts.budgetUsd);
      return { ...(await stage(job, opts)), costUsd: 1 };
    };
  }
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input, opts) => {
    left.push(opts.budgetUsd);
    return { ...(await build(job, input, opts)), costUsd: 1 };
  };
  return { h, left };
}

test('a job stops at its cap and says so before, and a retry lets it spend as much again', async () => {
  const { h, left } = rig({ jobBudgetUsd: 3 });
  h.job();
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.humanReason, job.resumeStage, job.costUsd], ['needs-human', 'error', 'review', 3]);
  assert.match(job.question, /spent \$3\.00, and its cap is \$3\.00/);
  assert.deepEqual(left, [3, 2, 1], 'each stage may spend what is left');
  assert.deepEqual(
    h.names('notifyProject').map((call) => call[2]),
    ['Item t1: $3.00 spent of its $3.00.'],
  );
  await h.engine.act(h.P, job.id, { op: 'retry' });
  await h.settle();
  assert.deepEqual([h.stage(job.id), h.get(job.id).recovery.capFrom, left.slice(3)], ['pr-ready', 3, [3, 2]]);
  h.cleanup();
});

test('a day at its cap starts nothing more until tomorrow, says so once near it, and the bar tells why', async () => {
  const { h } = rig({ dayBudgetUsd: 5 });
  h.job();
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  h.job({ seq: 2 });
  h.job({ ...TREE, seq: 3, stage: 'review', worktree: '/wt/3', branch: 'job/003-job' });
  await h.settle();
  assert.deepEqual([h.stage('002-job'), h.stage('003-job')], ['queued', 'review']);
  const state = h.engine.state(h.P);
  assert.deepEqual([state.waitingFor, state.spentToday], ['budget', 5]);
  assert.deepEqual(
    h.names('notifyProject').map((call) => call[2]),
    ['The factory spent $4.00 of the $5.00 of today.'],
  );
  h.clock.t += DAY;
  assert.deepEqual([h.engine.state(h.P).waitingFor, h.engine.state(h.P).spentToday], [undefined, 0]);
  await h.settle();
  assert.equal(h.stage('003-job'), 'pr-ready');
  h.cleanup();
});

test('without caps nothing is counted against them, and the stages have their own cap only', async () => {
  const { h, left } = rig({});
  h.job();
  await h.settle();
  assert.deepEqual([h.stage('001-job'), [...new Set(left)]], ['pr-ready', [undefined]]);
  assert.equal('spentToday' in h.engine.state(h.P), false);
  assert.equal(h.names('notifyProject').length, 0);
  h.cleanup();
});

test('a stop is not judged by a second opinion when no dollar is left', async () => {
  const { h } = rig({ jobBudgetUsd: 1, recover: true });
  h.deps.stages.impl.review = async () => {
    throw Object.assign(new Error('boom'), { costUsd: 1 });
  };
  h.job({ ...TREE, stage: 'review' });
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.names('stage:opinion').length], ['needs-human', 0]);
  h.cleanup();
});

test('the autopilot leaves no more pull requests waiting than the rules say, the ones on their way included', async () => {
  const over = { autopilot: true, autonomy: 'pr', autopilotConsentAt: '2026-12-01T00:00:00.000Z', concurrency: 1, dailyJobs: 9 };
  for (const [maxOpenPrs, queued] of [
    [0, 4],
    [3, 1],
    [2, 0],
  ]) {
    const { h } = rig({ maxOpenPrs }, over);
    h.job({ ...TREE, seq: 1, stage: 'pr-ready' });
    h.job({ seq: 2 });
    h.job({ ...TREE, seq: 3, stage: 'needs-human', humanReason: 'escalation' });
    for (const id of ['a', 'b', 'c', 'd']) {
      h.item(`todo:${id}`);
      h.store.setMark(h.P, `todo:${id}`, true);
    }
    const wait = h.gate();
    h.deps.stages.impl.intake = async () => {
      await wait.promise;
      throw new Error('not looked at');
    };
    await h.engine.tick();
    assert.equal(h.store.listJobs(h.P).length - 3, queued, String(maxOpenPrs));
    wait.release();
    h.cleanup();
  }
});
