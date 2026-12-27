// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Claude Code run that stops on a usage limit or a missing login pauses Claude Code like any other provider (engine-provider.ts): the
// job waits, the breaker does not hear of it, the pause ends at the time the CLI or the quota reading gives, and it lifts by itself.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const MIN = 60_000;

const rig = (over = {}) => {
  const h = createRig(over);
  h.enable();
  return h;
};

/** A failure of a Claude Code stage the way stage-run.ts throws it when the CLI's own words say what happened. */
const claudeFailure = (kind, extra = {}) => Object.assign(new Error(`The intake stage failed: ${kind}`), { costUsd: 0.1, errorKind: kind, provider: 'claude', ...extra });

test('Claude Code that stops on a usage limit is paused until the time the CLI says, and nothing fails: the job waits and the breaker does not hear of it', async () => {
  const h = rig();
  const resetsAt = new Date(h.clock.t + 90 * MIN).toISOString();
  let tries = 0;
  h.deps.stages.impl.intake = async () => {
    tries += 1;
    throw claudeFailure('quota', { resetsAt });
  };
  h.job({ seq: 1 });
  await h.settle();
  assert.equal(h.stage('001-job'), 'intake');
  const { providerPause, settings } = h.engine.state(h.P);
  assert.deepEqual(Object.keys(providerPause), ['claude']);
  assert.deepEqual(providerPause.claude, { reason: 'Quota used up: The intake stage failed: quota', until: resetsAt });
  assert.equal(settings.failedInARow, undefined);
  assert.deepEqual(h.notices(), ['paused|Claude Code is paused: its quota is used up. Its jobs wait and start again by themselves.']);
  await h.engine.tick();
  assert.equal(tries, 1, 'no new stage while the pause lasts');
  h.cleanup();
});

test('the pause of Claude Code lifts by itself when its time is over, and the job runs again on the same stage', async () => {
  const h = rig();
  let fail = true;
  const reject = { outcome: { stage: 'intake', decision: 'REJECT' }, output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why: 'w' }, costUsd: 0, runs: [{ stage: 'intake', provider: 'claude', model: 'opus', costUsd: 0 }] };
  h.deps.stages.impl.intake = async () => {
    if (fail) throw claudeFailure('quota', { resetsAt: new Date(h.clock.t + 20 * MIN).toISOString() });
    return reject;
  };
  h.job({ seq: 1 });
  await h.settle();
  assert.ok(h.engine.state(h.P).providerPause.claude);
  fail = false;
  h.clock.t += 21 * MIN;
  assert.equal(h.engine.state(h.P).providerPause, undefined, 'the pause is over');
  await h.settle();
  assert.equal(h.stage('001-job'), 'rejected');
  h.cleanup();
});

test('without a time from the CLI the pause ends when the quota reading says the window resets, and else after the usual wait; a time in the past, or too far, is bounded', async () => {
  const reading = (resetsAt) => ({ check: async () => ({ sessionPercent: 40, weekPercent: 10, resetsAt, pausedBy: null }) });
  const wait = async (extra, resetsAt) => {
    const h = rig({ quota: reading(resetsAt === undefined ? null : new Date(Date.parse('2026-12-18T10:00:00.000Z') + resetsAt * MIN).toISOString()) });
    h.deps.stages.impl.intake = async () => {
      throw claudeFailure('quota', extra);
    };
    h.job({ seq: 1 });
    await h.settle();
    const { until } = h.engine.state(h.P).providerPause.claude;
    h.cleanup();
    return (Date.parse(until) - Date.parse('2026-12-18T10:00:00.000Z')) / MIN;
  };
  assert.equal(await wait({}, 45), 45, 'the quota reading');
  assert.equal(await wait({}, undefined), 30, 'the usual wait');
  assert.equal(await wait({}, -5), 30, 'a reading in the past is no reading');
  assert.equal(await wait({ resetsAt: new Date(Date.parse('2026-12-18T10:00:00.000Z') - MIN).toISOString() }, 45), 45, 'a time of the CLI in the past is not used');
  assert.equal(await wait({ resetsAt: new Date(Date.parse('2026-12-20T10:00:00.000Z')).toISOString() }, 45), 360, 'six hours at most');
  assert.equal(await wait({ resetsAt: 'not a date' }, 45), 45);
});

test('a login of Claude Code that is gone pauses it shorter, and the usual wait doubles when it fails again', async () => {
  const h = rig();
  let tries = 0;
  h.deps.stages.impl.intake = async () => {
    tries += 1;
    throw claudeFailure('auth');
  };
  h.job({ seq: 1 });
  await h.settle();
  assert.equal(h.engine.state(h.P).providerPause.claude.until, new Date(h.clock.t + 10 * MIN).toISOString());
  assert.match(h.engine.state(h.P).providerPause.claude.reason, /^Sign in again: /);
  h.clock.t += 10 * MIN + 1000;
  await h.settle();
  assert.equal(tries, 2);
  assert.equal(h.engine.state(h.P).providerPause.claude.until, new Date(h.clock.t + 20 * MIN).toISOString());
  h.cleanup();
});

test("a project has its own Claude Code account: the pause of one project holds the others' jobs no more, and it is not shown there", async () => {
  const h = rig({ projectIds: () => ['p1', 'p2'] });
  const settings = h.enable();
  h.store.saveSettings('p2', settings);
  const reject = { outcome: { stage: 'intake', decision: 'REJECT' }, output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why: 'w' }, costUsd: 0, runs: [{ stage: 'intake', provider: 'claude', model: 'opus', costUsd: 0 }] };
  h.deps.stages.impl.intake = async (job) => {
    if (job.projectId === 'p1') throw claudeFailure('quota', { resetsAt: new Date(h.clock.t + 90 * MIN).toISOString() });
    return reject;
  };
  h.job({ seq: 1 });
  const at = new Date(h.clock.t).toISOString();
  h.store.saveJob({ ...h.get('001-job'), id: '001-other', projectId: 'p2', createdAt: at, updatedAt: at });
  await h.settle();
  assert.equal(h.stage('001-job'), 'intake', 'the paused project waits');
  assert.equal(h.store.getJob('p2', '001-other').stage, 'rejected', 'the other project goes on');
  assert.ok(h.engine.state('p1').providerPause.claude);
  assert.equal(h.engine.state('p2').providerPause, undefined, 'the other project is not shown a pause that is not its own');
  h.cleanup();
});
