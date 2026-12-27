// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Taking back the consent that the code goes to a provider stops the stages that run there (engine-settings.ts), and one outage of
// a provider that several stages report together is one strike (engine-provider.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const AT = '2026-12-18T09:00:00.000Z';
const MIN = 60_000;
const CODEX_READY = { available: true, version: '0.177.4', auth: 'chatgpt', supported: true };
const STATUS = { codex: CODEX_READY, opencode: { available: false, version: null }, openrouterKey: false };
const REJECT = { outcome: { stage: 'intake', decision: 'REJECT' }, output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why: 'w' }, costUsd: 0 };

const rig = (patch) => {
  const h = createRig({ providerStatus: () => STATUS });
  h.enable(patch);
  return h;
};
const onCodex = (...stages) => ({ providers: Object.fromEntries(stages.map((stage) => [stage, 'codex'])), providerConsents: { codex: AT } });

function quotaFailure() {
  return Object.assign(new Error('The intake stage failed: Quota exceeded.'), { costUsd: 0, errorKind: 'quota', provider: 'codex' });
}

test('taking back the consent kills the stage that runs on that provider and leaves the others alone', async () => {
  const h = rig(onCodex('intake'));
  h.job({ seq: 1, stage: 'intake' });
  h.job({ seq: 2, stage: 'spec', worktree: '/w', branch: 'b' });
  const gate = h.gate();
  const killed = [];
  const spec = h.deps.stages.impl.spec;
  h.deps.stages.impl.intake = async (job, opts) => {
    opts.onKill(() => killed.push(job.id));
    await gate.promise;
    return REJECT;
  };
  h.deps.stages.impl.spec = async (job, opts) => {
    opts.onKill(() => killed.push(job.id));
    await gate.promise;
    return spec(job, opts);
  };
  const ticking = h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((job) => job.active),
    [true, true],
  );
  assert.deepEqual(h.engine.providerConsent(h.P, 'codex', false), { ok: true });
  assert.deepEqual(killed, ['001-job'], 'only the stage that stood on Codex is killed');
  gate.release();
  await ticking;
  await h.settle();
  assert.equal(h.stage('001-job'), 'rejected', 'its answer was thrown away and the stage ran again');
  h.cleanup();
});

test('the stage killed by the withdrawal runs again by itself, on Claude Code', async () => {
  const h = rig(onCodex('intake'));
  h.job({ seq: 1, stage: 'intake' });
  const gate = h.gate();
  let runs = 0;
  h.deps.stages.impl.intake = async () => {
    runs += 1;
    if (runs === 1) {
      await gate.promise;
    }
    return REJECT;
  };
  const ticking = h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  h.engine.providerConsent(h.P, 'codex', false);
  gate.release();
  await ticking;
  await h.settle();
  assert.equal(runs, 2);
  assert.equal(h.stage('001-job'), 'rejected');
  h.cleanup();
});

test('giving a consent, or taking back one no stage stands on, interrupts nothing', async () => {
  const h = rig(onCodex('intake'));
  h.job({ seq: 1, stage: 'intake' });
  const gate = h.gate();
  const killed = [];
  h.deps.stages.impl.intake = async (job, opts) => {
    opts.onKill(() => killed.push(job.id));
    await gate.promise;
    return REJECT;
  };
  const ticking = h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  h.engine.providerConsent(h.P, 'opencode', false);
  h.engine.providerConsent(h.P, 'opencode', true);
  assert.deepEqual(killed, []);
  gate.release();
  await ticking;
  await h.settle();
  assert.equal(h.stage('001-job'), 'rejected');
  h.cleanup();
});

test('three stages that report the same outage together are one strike: the pause is the first one and the next failure after it doubles it', async () => {
  const h = rig({ ...onCodex('intake'), concurrency: 3 });
  for (const seq of [1, 2, 3]) h.job({ seq, stage: 'intake' });
  const gate = h.gate();
  h.deps.stages.impl.intake = async () => {
    await gate.promise;
    throw quotaFailure();
  };
  const ticking = h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  gate.release();
  await ticking;
  await h.settle();
  assert.equal(h.engine.state(h.P).providerPause.codex.until, new Date(h.clock.t + 30 * MIN).toISOString(), '30 minutes, not 2 hours');
  assert.equal(h.notices().length, 1);
  h.clock.t += 30 * MIN + 1000;
  h.deps.stages.impl.intake = async () => {
    throw quotaFailure();
  };
  await h.settle();
  assert.equal(h.engine.state(h.P).providerPause.codex.until, new Date(h.clock.t + 60 * MIN).toISOString(), 'a failure after the pause doubles it');
  h.cleanup();
});

test('a consent for OpenCode given now covers the builder; one given before does not, until it is taken back and given again', () => {
  const h = rig({ opencodeOffered: true, providerConsents: { opencode: AT } });
  h.deps.providerStatus = () => ({ ...STATUS, opencode: { available: true, version: '1' } });
  const consents = () => h.engine.state(h.P).settings.providerConsents ?? {};
  assert.deepEqual(h.engine.providerConsent(h.P, 'opencode', true), { ok: true });
  assert.deepEqual(consents(), { opencode: AT }, 'asking again does not widen it');
  h.engine.providerConsent(h.P, 'opencode', false);
  assert.deepEqual(consents(), {});
  h.engine.providerConsent(h.P, 'opencode', true);
  assert.deepEqual(Object.keys(consents()).sort(), ['opencode', 'opencodeBuilder']);
  h.cleanup();
});

test('stopping the offer of OpenCode takes its consent back the same way: the stage that runs there is killed, and every stage of it goes to Claude Code', async () => {
  const h = rig({ opencodeOffered: true, providers: { intake: 'opencode', spec: 'codex' }, providerModels: { intake: 'openrouter/x/y:free', spec: 'gpt-x' }, providerConsents: { opencode: AT, codex: AT } });
  h.job({ seq: 1, stage: 'intake' });
  const gate = h.gate();
  const killed = [];
  h.deps.stages.impl.intake = async (job, opts) => {
    opts.onKill(() => killed.push(job.id));
    await gate.promise;
    return REJECT;
  };
  const ticking = h.engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(h.engine.offerOpencode(h.P, false), { ok: true });
  assert.deepEqual(killed, ['001-job']);
  const { settings } = h.engine.state(h.P);
  assert.deepEqual([settings.opencodeOffered, settings.providers, settings.providerConsents], [undefined, { spec: 'codex' }, { codex: AT }]);
  assert.deepEqual(settings.providerModels, { spec: 'gpt-x' }, 'the model chosen for OpenCode goes too: nothing of it stays in the settings');
  gate.release();
  await ticking;
  await h.settle();
  h.cleanup();
});
