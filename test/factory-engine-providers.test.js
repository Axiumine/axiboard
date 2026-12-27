// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The engine with stages on other providers (engine-provider.ts, engine-runs.ts, engine-build.ts, engine-settings.ts): who ran
// what is written on the job, a provider that has no quota left or needs a new login is paused (and no job fails for it), each
// provider has its own quota, the builder's thread is saved as it starts, and the consent to send the code to a provider.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rig, onCodex, AT, stageFailure } = require('./helpers/factory-engine-providers-world');
const MIN = 60_000;

test('every stage that ends writes who ran it on the job, with its model and cost, and the runs add up', async () => {
  const h = rig({}, onCodex('intake'));
  const { intake, spec } = h.deps.stages.impl;
  h.deps.stages.impl.intake = async (job) => ({ ...(await intake(job)), runs: [{ stage: 'intake', provider: 'codex', model: 'gpt-x', costUsd: 0.3, costEstimated: true }] });
  h.deps.stages.impl.spec = async (job) => ({ ...(await spec(job)), runs: [{ stage: 'spec', provider: 'claude', model: 'opus', costUsd: 0.5 }] });
  h.job({ seq: 1 });
  await h.settle();
  const { runs } = h.get('001-job');
  assert.deepEqual(
    runs.slice(0, 2).map((run) => Object.fromEntries(Object.entries(run).filter(([key]) => key !== 'at'))),
    [
      { stage: 'intake', provider: 'codex', model: 'gpt-x', costUsd: 0.3, costEstimated: true },
      { stage: 'spec', provider: 'claude', model: 'opus', costUsd: 0.5 },
    ],
  );
  assert.ok(runs.every((run) => run.at === '2026-12-18T10:00:00.000Z'));
  assert.ok(h.events('001-job').includes('run'));
  h.cleanup();
});

test('the runs a job keeps are the latest hundred, and a stage that gave no run changes nothing', async () => {
  const h = rig();
  const old = Array.from({ length: 100 }, (_, n) => ({ stage: `s${n}`, provider: 'claude', model: 'm', costUsd: 0, at: AT }));
  h.job({ seq: 1, stage: 'intake', runs: old });
  h.deps.stages.impl.intake = async () => ({
    outcome: { stage: 'intake', decision: 'REJECT' },
    output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why: 'w' },
    costUsd: 0,
    runs: [{ stage: 'intake', provider: 'claude', model: 'opus', costUsd: 0 }],
  });
  await h.settle();
  const { runs } = h.get('001-job');
  assert.equal(runs.length, 100);
  assert.deepEqual([runs[0].stage, runs.at(-1).stage], ['s1', 'intake']);
  const quiet = rig();
  quiet.job({ seq: 1, stage: 'intake' });
  quiet.deps.stages.impl.intake = async () => ({ outcome: { stage: 'intake', decision: 'REJECT' }, output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why: 'w' }, costUsd: 0, runs: [] });
  await quiet.settle();
  assert.equal(quiet.get('001-job').runs, undefined);
  h.cleanup();
  quiet.cleanup();
});

test('a job stopped while its stage ran keeps no run, and the step is given up', async () => {
  const h = rig();
  h.job({ seq: 1, stage: 'intake' });
  h.deps.stages.impl.intake = async () => {
    h.engine.stopAll(h.P);
    return { outcome: { stage: 'intake', decision: 'REJECT' }, output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why: 'w' }, costUsd: 0, runs: [{ stage: 'intake', provider: 'claude', model: 'opus', costUsd: 0 }] };
  };
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  assert.equal(h.get('001-job').runs, undefined);
  h.cleanup();
});

test('a quota that is used up pauses the provider: the job waits where it is, nothing fails, and a person is told once', async () => {
  const h = rig({}, onCodex('intake'));
  let tries = 0;
  h.deps.stages.impl.intake = async () => {
    tries += 1;
    throw stageFailure('quota');
  };
  h.job({ seq: 1 });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'intake');
  assert.equal(job.costUsd, 0.2, 'the run is paid for');
  assert.equal(tries, 1);
  const { providerPause } = h.engine.state(h.P);
  assert.deepEqual(Object.keys(providerPause), ['codex']);
  assert.match(providerPause.codex.reason, /^Quota used up: The intake stage failed: Quota exceeded\./);
  assert.equal(providerPause.codex.until, new Date(h.clock.t + 30 * MIN).toISOString());
  assert.deepEqual(h.notices(), ['paused|Codex is paused: its quota is used up. Its jobs wait and start again by themselves.']);
  assert.ok(h.events('001-job').includes('provider-paused'));
  await h.settle();
  await h.engine.tick();
  assert.equal(tries, 1, 'a paused provider takes no new stage');
  assert.equal(h.engine.state(h.P).settings.failedInARow, undefined);
  h.cleanup();
});

test('a login that is gone pauses the provider shorter, and when the pause is over the job tries again; the next failure doubles the pause and says nothing', async () => {
  const h = rig({}, onCodex('intake'));
  let tries = 0;
  h.deps.stages.impl.intake = async () => {
    tries += 1;
    throw stageFailure('auth', 0);
  };
  h.job({ seq: 1 });
  await h.settle();
  const [first] = [h.engine.state(h.P).providerPause.codex];
  assert.match(first.reason, /^Sign in again: /);
  assert.equal(first.until, new Date(h.clock.t + 10 * MIN).toISOString());
  assert.match(h.notices()[0], /^paused\|Codex is paused: it needs you to sign in again\./);
  h.clock.t += 10 * MIN + 1000;
  assert.equal(h.engine.state(h.P).providerPause, undefined, 'the pause is over');
  await h.settle();
  assert.equal(tries, 2);
  assert.equal(h.engine.state(h.P).providerPause.codex.until, new Date(h.clock.t + 20 * MIN).toISOString());
  assert.equal(h.notices().length, 1, 'one outage, one notice');
  h.cleanup();
});

test('OpenCode without a key, or with one OpenRouter refuses, is paused with words about the key, not about signing in', async () => {
  const h = rig({}, { opencodeOffered: true, providers: { intake: 'opencode' }, providerConsents: { opencode: AT } });
  h.deps.stages.impl.intake = async () => {
    throw Object.assign(new Error('The intake stage failed: Save an OpenRouter key in the factory settings first.'), { errorKind: 'auth', provider: 'opencode' });
  };
  h.job({ seq: 1 });
  await h.settle();
  assert.equal(h.engine.state(h.P).providerPause.opencode.reason, 'Check the OpenRouter key: The intake stage failed: Save an OpenRouter key in the factory settings first.');
  assert.deepEqual(h.notices(), ['paused|OpenCode is paused: its OpenRouter key is missing or was refused. Its jobs wait and start again by themselves.']);
  h.cleanup();
});

test('a pause never lasts more than six hours', async () => {
  const h = rig({}, onCodex('intake'));
  h.deps.stages.impl.intake = async () => {
    throw stageFailure('quota', 0);
  };
  h.job({ seq: 1 });
  for (let n = 0; n < 8; n += 1) {
    await h.settle();
    h.clock.t = Date.parse(h.engine.state(h.P).providerPause?.codex?.until ?? new Date(h.clock.t).toISOString()) + 1000;
  }
  await h.settle();
  const { until } = h.engine.state(h.P).providerPause.codex;
  assert.equal(Date.parse(until) - h.clock.t, 6 * 60 * MIN);
  h.cleanup();
});

test('a stage of the provider that ends well lifts its pause, and the tab hears of it', async () => {
  const h = rig({}, onCodex('intake'));
  let fail = true;
  const reject = { outcome: { stage: 'intake', decision: 'REJECT' }, output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why: 'w' }, costUsd: 0, runs: [{ stage: 'intake', provider: 'codex', model: 'default', costUsd: 0 }] };
  h.deps.stages.impl.intake = async () => {
    if (fail) throw stageFailure('quota', 0);
    return reject;
  };
  h.job({ seq: 1 });
  await h.settle();
  assert.ok(h.engine.state(h.P).providerPause);
  fail = false;
  h.clock.t += 31 * MIN;
  const emitted = h.names('emit').length;
  await h.settle();
  assert.equal(h.stage('001-job'), 'rejected');
  assert.equal(h.engine.state(h.P).providerPause, undefined);
  assert.ok(h.names('emit').length > emitted);
  h.cleanup();
});

test('a pause of Codex holds back the stages that run on Codex only: a job on Claude Code goes on, and a new job whose intake is on Codex stays queued', async () => {
  const h = rig({}, onCodex('spec'));
  h.deps.stages.impl.spec = async () => {
    throw stageFailure('quota', 0);
  };
  h.job({ seq: 1, stage: 'spec', worktree: '/wt/1', branch: 'job/001-job' });
  await h.settle();
  assert.ok(h.engine.state(h.P).providerPause);
  h.job({ seq: 2 });
  await h.settle();
  assert.notEqual(h.stage('002-job'), 'queued', 'a job whose intake is on Claude Code is not held');
  const both = rig({}, onCodex('intake'));
  both.deps.stages.impl.intake = async () => {
    throw stageFailure('quota', 0);
  };
  both.job({ seq: 1 });
  await both.settle();
  both.job({ seq: 2 });
  await both.settle();
  assert.equal(both.stage('002-job'), 'queued', 'the intake of a new job would run on the paused provider');
  h.cleanup();
  both.cleanup();
});

test('a failure that is not a quota or a login still fails the job and counts: a rate limit that came back, an unknown kind, a provider that is not named', async () => {
  for (const extra of [{ errorKind: 'rate', provider: 'codex' }, { errorKind: 'other', provider: 'codex' }, { errorKind: 'quota' }, { provider: 'codex' }, {}]) {
    const h = rig({}, onCodex('intake'));
    h.deps.stages.impl.intake = async () => {
      throw Object.assign(new Error('The intake stage failed: no.'), { costUsd: 0.1, ...extra });
    };
    h.job({ seq: 1 });
    await h.settle();
    assert.equal(h.stage('001-job'), 'needs-human', JSON.stringify(extra));
    assert.equal(h.get('001-job').humanReason, 'error');
    assert.equal(h.engine.state(h.P).settings.failedInARow, 1);
    assert.equal(h.engine.state(h.P).providerPause, undefined);
    h.cleanup();
  }
  const bare = rig();
  bare.deps.stages.impl.intake = async () => {
    throw null;
  };
  bare.job({ seq: 1 });
  await bare.settle();
  assert.equal(bare.stage('001-job'), 'needs-human');
  bare.cleanup();
});

test("each provider has its own quota: Codex waits for Codex's, and Claude Code's being used up holds back Claude Code's stages only", async () => {
  const view = (pausedBy) => ({ sessionPercent: 5, weekPercent: 5, resetsAt: null, pausedBy });
  const asked = [];
  let codex = view(null);
  let claude = view('quota');
  const quota = {
    check: async (projectId, provider) => {
      asked.push(provider);
      return provider === 'codex' ? codex : claude;
    },
  };
  const h = rig({ quota }, onCodex('intake'));
  h.job({ seq: 1 });
  await h.settle();
  assert.notEqual(h.stage('001-job'), 'queued', 'the intake is on Codex, whose quota is fine');
  assert.ok(asked.includes('codex') && asked.includes(undefined));
  assert.deepEqual(h.engine.state(h.P).providerQuota, { codex });
  assert.deepEqual(h.engine.state(h.P).quota, claude);
  codex = view('unreadable');
  h.job({ seq: 2 });
  await h.settle();
  assert.equal(h.stage('002-job'), 'queued', "Codex's quota is used up");
  assert.deepEqual(h.engine.state(h.P).providerQuota, { codex });
  h.cleanup();
});

test('no provider but Claude Code on a stage: no other quota is asked and none is shown', async () => {
  const asked = [];
  const quota = {
    check: async (projectId, provider) => {
      asked.push(provider);
      return { sessionPercent: 5, weekPercent: 5, resetsAt: null, pausedBy: null };
    },
  };
  const h = rig({ quota });
  h.job({ seq: 1 });
  await h.settle();
  assert.ok(asked.every((provider) => provider === undefined));
  assert.equal(h.engine.state(h.P).providerQuota, undefined);
  h.cleanup();
});
