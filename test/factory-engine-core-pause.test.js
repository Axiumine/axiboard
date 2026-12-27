// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The engine's pause, its stop and its breaker (src/main/factory/engine-core.ts, engine-breaker.ts, engine.ts): the pause
// is saved and survives a restart, Stop all pauses, quitting kills what runs and keeps the jobs where they are, and three
// failed jobs in a row pause the project.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');
const paths = require('../testing/paths');

const { createFactoryEngine } = require(paths.file('src/main/factory/engine'));
const { apply } = require(paths.file('src/main/factory/engine-core'));

const CONSENT_AT = '2026-12-01T00:00:00.000Z';
const tick = () => new Promise((resolve) => setImmediate(resolve));
const PAUSED_TEXT = 'Paused after 3 failed jobs in a row.';

const failing =
  (message = 'claude exited with 1') =>
  async () => {
    throw new Error(message);
  };

test('the pause is saved: a new engine on the same store is still paused, and resuming removes it', async () => {
  const h = createRig();
  h.enable();
  h.job();
  h.engine.pause(h.P, true);
  assert.equal(h.deps.store.settings(h.P).paused, true);
  const restarted = createFactoryEngine(h.deps);
  assert.equal(restarted.state(h.P).paused, true);
  await restarted.tick();
  await tick();
  assert.equal(h.stage('001-job'), 'queued', 'a paused project starts nothing after a restart');
  restarted.pause(h.P, false);
  assert.equal('paused' in h.deps.store.settings(h.P), false);
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  h.cleanup();
});

test('stop all pauses the project, so the autopilot does not queue new work behind it', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT });
  h.item('todo:marked');
  h.job({ seq: 1, stage: 'pr-ready' });
  h.engine.stopAll(h.P);
  assert.equal(h.engine.state(h.P).paused, true);
  assert.equal(h.engine.state(h.P).settings.pausedWhy, 'Paused by Stop all.');
  h.engine.setMark(h.P, 'todo:marked', true);
  await h.settle();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((job) => job.stage),
    ['pr-ready'],
    'a branch that waits for review stays ready',
  );
  h.cleanup();
});

test('stopping the engine kills every run, keeps the stage of its job and goes on at the next start', async () => {
  const h = createRig();
  h.enable({ concurrency: 2 });
  const gate = h.gate();
  const killed = [];
  const intake = h.deps.stages.impl.intake;
  h.deps.stages.impl.intake = async (job, opts) => {
    if (job.id === '001-job') opts.onKill(() => killed.push(job.id));
    await gate.promise;
    throw new Error('killed');
  };
  h.job({ seq: 1 });
  h.job({ seq: 2 });
  await h.engine.tick();
  await tick();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((job) => job.active),
    [true, true],
  );
  h.engine.stop();
  assert.deepEqual(killed, ['001-job'], 'a run that told how to be killed is killed');
  gate.release();
  await tick();
  await tick();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((job) => [job.stage, job.error]),
    [
      ['intake', undefined],
      ['intake', undefined],
    ],
  );
  await h.engine.tick();
  await tick();
  assert.equal(h.names('stage:intake').length, 2, 'a stopped engine starts nothing');
  h.deps.stages.impl.intake = intake;
  h.engine.start();
  await h.settle();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((job) => job.stage),
    ['pr-ready', 'pr-ready'],
  );
  h.engine.stop();
  h.cleanup();
});

test('a tick that was already past its checks does not start a run once the engine stopped', async () => {
  const h = createRig();
  h.enable();
  h.job({ stage: 'intake' });
  const quota = h.gate();
  h.state.quota = async () => {
    await quota.promise;
    return { sessionPercent: 1, weekPercent: 1, resetsAt: null, pausedBy: null };
  };
  const ticking = h.engine.tick();
  await tick();
  h.engine.stop();
  quota.release();
  await ticking;
  assert.equal(h.names('stage:intake').length, 0);
  h.cleanup();
});

test('three jobs in a row that end needing a person for a failure pause the project, and say so once', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = failing();
  for (let seq = 1; seq <= 4; seq += 1) h.job({ seq });
  await h.settle();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((job) => job.stage),
    ['needs-human', 'needs-human', 'needs-human', 'queued'],
  );
  const settings = h.engine.state(h.P).settings;
  assert.equal(settings.paused, true);
  assert.equal('failedInARow' in settings, false, 'the count starts again once the breaker tripped');
  assert.equal(h.engine.state(h.P).paused, true);
  assert.equal(h.notices().filter((notice) => notice === `paused|${PAUSED_TEXT}`).length, 1);
  assert.equal(settings.pausedWhy, PAUSED_TEXT, 'the tab says why it is paused');
  h.engine.pause(h.P, false);
  assert.equal('pausedWhy' in h.engine.state(h.P).settings, false, 'resuming forgets the reason');
  h.cleanup();
});

test('the count of failed jobs is kept in the settings, so a restart does not forget it', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = failing();
  h.job({ seq: 1 });
  h.job({ seq: 2 });
  await h.settle();
  assert.equal(h.deps.store.settings(h.P).failedInARow, 2);
  const restarted = createFactoryEngine(h.deps);
  h.job({ seq: 3 });
  await restarted.tick();
  await tick();
  await restarted.tick();
  await tick();
  assert.equal(h.deps.store.settings(h.P).paused, true);
  h.cleanup();
});

test('a job that reaches a ready pull request starts the count again; a question or a conflict does not count', async () => {
  const h = createRig();
  h.enable({ failedInARow: 2 });
  h.job({ seq: 1 });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal('failedInARow' in h.deps.store.settings(h.P), false);
  assert.equal('paused' in h.deps.store.settings(h.P), false);

  const quiet = createRig();
  quiet.enable({ failedInARow: 2 });
  quiet.deps.stages.impl.intake = async () => ({ outcome: { stage: 'intake', decision: 'NEEDS-INFO', question: 'Which?' }, output: { decision: 'NEEDS-INFO', risk: 'low', surfaces: [], dependsOn: [], questions: ['Which?'] }, costUsd: 0 });
  quiet.job({ seq: 1 });
  quiet.job({ seq: 2, stage: 'merging', round: 1, worktree: '/w', branch: 'b', pr: { number: 7, url: 'u' } });
  quiet.deps.github.prView = async () => ({ number: 7, url: 'u', state: 'MERGED', isDraft: false, headRefOid: quiet.HEAD, baseRefName: 'main', mergeable: 'MERGEABLE' });
  await quiet.settle();
  assert.equal(quiet.stage('001-job'), 'needs-info');
  assert.equal(quiet.stage('002-job'), 'merged');
  assert.equal('failedInARow' in quiet.deps.store.settings(quiet.P), false, 'a merge starts the count again');
  quiet.cleanup();

  const blocked = createRig();
  blocked.enable({ failedInARow: 2 });
  blocked.job({ seq: 1, stage: 'build', round: 1, worktree: '/w', branch: 'b' });
  blocked.deps.stages.impl.build = async (job, input) => ({ outcome: { stage: 'build', status: 'BLOCKED', blocked: 'no' }, output: { status: 'BLOCKED' }, costUsd: 0, sessionId: input.sessionId });
  await blocked.settle();
  assert.equal(blocked.get('001-job').humanReason, 'blocked');
  assert.equal(blocked.deps.store.settings(blocked.P).failedInARow, 2, 'a blocked builder is a question, not a failure');
  assert.equal(blocked.deps.store.settings(blocked.P).paused, undefined);
  h.cleanup();
  blocked.cleanup();
});

test('a pull request closed without a merge rejects the job with the reason, and a merged or open one does not', async () => {
  const h = createRig();
  h.enable();
  const state = { value: 'CLOSED' };
  h.deps.github.prView = async () => ({ number: 7, url: 'u', state: state.value, isDraft: false, headRefOid: h.HEAD, baseRefName: 'main', mergeable: 'MERGEABLE' });
  h.job({ seq: 1, stage: 'pr-ready', worktree: '/wt/a', branch: 'job/001-job', pr: { number: 7, url: 'u' } });
  await h.engine.tick();
  await tick();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.question, job.worktree], ['rejected', 'The pull request was closed.', undefined]);
  assert.deepEqual(h.names('removeWorktree'), [['removeWorktree', '/repo', '/wt/a', { deleteBranch: 'job/001-job' }]]);
  assert.deepEqual(h.notices(), ['rejected|Rejected: Item t1']);
  assert.ok(job.endedAt);

  const open = createRig();
  open.enable();
  open.job({ stage: 'pr-ready', worktree: '/wt/b', branch: 'job/001-job', pr: { number: 7, url: 'u' } });
  await open.engine.tick();
  await tick();
  assert.equal(open.stage('001-job'), 'pr-ready');
  h.cleanup();
  open.cleanup();
});

test('a field that a move leaves without a value keeps what the job holds', () => {
  const h = createRig();
  h.enable();
  h.job();
  const [job] = h.deps.store.listJobs(h.P);
  const t = { stage: job.stage, round: job.round, roundLimit: job.roundLimit, createdAt: undefined };
  const next = apply({ deps: h.deps, awaiting: new Set() }, job, { kind: 'start', t, silent: true });
  assert.equal(next.createdAt, job.createdAt);
  h.cleanup();
});
