// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of factory-engine-providers.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');
const { rig, STATUS, onCodex, CODEX_READY, stageFailure, AT } = require('./helpers/factory-engine-providers-world');

test('the state says what this computer has of the providers; with nothing wired it says nothing', async () => {
  const h = rig();
  assert.deepEqual(h.engine.state(h.P).providers, STATUS);
  const none = createRig();
  assert.equal('providers' in none.engine.state(none.P), false);
  h.cleanup();
  none.cleanup();
});

/** A builder stage that records its input and what the job held while it ran. */
function recordingBuild(h, { thread, answer = 'READY' } = {}) {
  const seen = [];
  h.deps.stages.impl.build = async (job, input, opts) => {
    seen.push({ input, held: { id: h.get(job.id).builderSessionId, provider: h.get(job.id).builderProvider } });
    if (thread !== undefined) opts.onSession(thread);
    return {
      outcome: { stage: 'build', status: answer },
      output: { status: answer },
      costUsd: 1,
      sessionId: thread === undefined ? (input.sessionId ?? null) : thread,
    };
  };
  return seen;
}
const BUILD_JOB = { stage: 'build', round: 1, worktree: '/wt/job', branch: 'job/001-job' };

test("a Claude Code builder's session is chosen and saved before the run, with its provider", async () => {
  const h = rig();
  const seen = recordingBuild(h);
  h.job(BUILD_JOB);
  await h.settle();
  assert.deepEqual(seen[0].input, { sessionId: 'session-1', resume: false, agent: { provider: 'claude', model: 'sonnet' } });
  assert.deepEqual(seen[0].held, { id: 'session-1', provider: 'claude' });
  assert.equal(h.get('001-job').builderProvider, 'claude');
  h.cleanup();
});

test('a Codex builder has no session before its run: it names its thread, which is saved at once, and the next round resumes it', async () => {
  const h = rig({}, onCodex('build'));
  const seen = recordingBuild(h, { thread: 'thread-1' });
  h.job(BUILD_JOB);
  await h.settle();
  assert.deepEqual(seen[0].input, { resume: false, agent: { provider: 'codex', model: '' } });
  assert.deepEqual(seen[0].held, { id: undefined, provider: 'codex' });
  const job = h.get('001-job');
  assert.deepEqual([job.builderSessionId, job.builderProvider], ['thread-1', 'codex']);
  assert.ok(h.events('001-job').filter((kind) => kind === 'session').length >= 2);
  h.cleanup();
});

test('a later round of a Codex builder resumes its thread', async () => {
  const h = rig({}, onCodex('build'));
  h.job({ ...BUILD_JOB, round: 2, builderSessionId: 'thread-1', builderProvider: 'codex' });
  const seen = recordingBuild(h, { thread: 'thread-1' });
  await h.settle();
  assert.deepEqual(seen[0].input, { sessionId: 'thread-1', resume: true, agent: { provider: 'codex', model: '' } });
  h.cleanup();
});

test('a job whose builder changed provider starts a conversation of its own, never a resume across providers', async () => {
  const toCodex = rig({}, onCodex('build'));
  const seenCodex = recordingBuild(toCodex, { thread: 'thread-9' });
  toCodex.job({ ...BUILD_JOB, round: 2, builderSessionId: 'claude-session' });
  await toCodex.settle();
  assert.deepEqual(seenCodex[0].input, { resume: false, agent: { provider: 'codex', model: '' } });
  assert.deepEqual(seenCodex[0].held, { id: undefined, provider: 'codex' }, 'the session of the other provider is gone before the run');
  assert.equal(toCodex.get('001-job').builderSessionId, 'thread-9');
  const toClaude = rig();
  const seenClaude = recordingBuild(toClaude);
  toClaude.job({ ...BUILD_JOB, round: 2, builderSessionId: 'thread-9', builderProvider: 'codex' });
  await toClaude.settle();
  assert.deepEqual(seenClaude[0].input, { sessionId: 'session-1', resume: false, agent: { provider: 'claude', model: 'sonnet' } });
  assert.deepEqual(toClaude.get('001-job').builderProvider, 'claude');
  toCodex.cleanup();
  toClaude.cleanup();
});

test('a Codex builder that never named its thread starts again, and a run that gives no session leaves the one it saved', async () => {
  const h = rig({}, onCodex('build'));
  h.job({ ...BUILD_JOB, round: 2, builderProvider: 'codex' });
  const seen = recordingBuild(h, { thread: 'thread-2' });
  h.deps.stages.impl.build = (() => {
    const build = h.deps.stages.impl.build;
    return async (...args) => ({ ...(await build(...args)), sessionId: null });
  })();
  await h.settle();
  assert.deepEqual(seen[0].input, { resume: false, agent: { provider: 'codex', model: '' } });
  assert.equal(h.get('001-job').builderSessionId, 'thread-2');
  h.cleanup();
});

test('a thread named after a person stopped the job is not saved', async () => {
  const h = rig({}, onCodex('build'));
  h.job(BUILD_JOB);
  h.deps.stages.impl.build = async (job, input, opts) => {
    h.engine.stopAll(h.P);
    opts.onSession('late-thread');
    return { outcome: { stage: 'build', status: 'READY' }, output: { status: 'READY' }, costUsd: 0, sessionId: 'late-thread' };
  };
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  assert.equal(h.get('001-job').builderSessionId, undefined);
  h.cleanup();
});

test('taking back a consent drops the model of the stages of that provider and keeps the others, the same for Codex and for OpenCode', () => {
  const settings = { opencodeOffered: true, providers: { intake: 'codex', spec: 'opencode', build: 'codex', review: 'claude' }, providerModels: { intake: 'gpt-x', spec: 'openrouter/x/y:free', review: 'sonnet-ish' } };
  const codex = rig({}, settings);
  codex.engine.providerConsent(codex.P, 'codex', true);
  codex.engine.providerConsent(codex.P, 'codex', false);
  assert.deepEqual(codex.engine.state(codex.P).settings.providerModels, { spec: 'openrouter/x/y:free', review: 'sonnet-ish' });
  codex.cleanup();
  const opencode = rig({}, settings);
  opencode.engine.providerConsent(opencode.P, 'opencode', true);
  opencode.engine.providerConsent(opencode.P, 'opencode', false);
  assert.deepEqual(opencode.engine.state(opencode.P).settings.providerModels, { intake: 'gpt-x', review: 'sonnet-ish' });
  opencode.cleanup();
});

test('Ask the factory runs on Claude Code, whatever the stages are set to', async () => {
  const runs = [];
  const h = rig(
    {
      runAgent: async (projectId, spec) => {
        runs.push(spec);
        return { ok: true, structured: { answer: 'Fine.', proposal: null }, costUsd: 0, sessionId: null, denials: [], durationMs: 1, error: null, timedOut: false, cancelled: false, provider: 'claude' };
      },
    },
    { ...onCodex('intake', 'spec', 'build', 'review', 'approve') },
  );
  assert.deepEqual(await h.engine.ask(h.P, 'How is it going?'), { answer: 'Fine.', proposal: null });
  assert.equal(runs[0].provider, 'claude');
  assert.equal(runs[0].model, 'sonnet');
  h.cleanup();
});

test('consent that the code goes to Codex: given where Codex can run stages, kept as it was first given, and taken back with the stages that stood on it', () => {
  const h = rig({}, { opencodeOffered: true, providers: { intake: 'codex', spec: 'opencode', build: 'codex', review: 'claude' }, providerModels: { intake: 'gpt-x' } });
  assert.deepEqual(h.engine.providerConsent(h.P, 'codex', true), { ok: true });
  const first = h.engine.state(h.P).settings.providerConsents.codex;
  assert.equal(first, '2026-12-18T10:00:00.000Z');
  h.clock.t += 1000;
  h.engine.providerConsent(h.P, 'codex', true);
  assert.equal(h.engine.state(h.P).settings.providerConsents.codex, first);
  h.engine.providerConsent(h.P, 'opencode', true);
  assert.deepEqual(Object.keys(h.engine.state(h.P).settings.providerConsents).sort(), ['codex', 'opencode', 'opencodeBuilder']);
  assert.deepEqual(h.engine.providerConsent(h.P, 'codex', false), { ok: true });
  const { settings } = h.engine.state(h.P);
  assert.deepEqual(Object.keys(settings.providerConsents).sort(), ['opencode', 'opencodeBuilder']);
  assert.deepEqual(settings.providers, { spec: 'opencode', review: 'claude' }, 'every stage that stood on Codex is on Claude Code again');
  assert.ok(!('providerModels' in settings), 'the model chosen for Codex goes with its stage: nothing of it stays in the settings');
  h.engine.providerConsent(h.P, 'opencode', false);
  const none = h.engine.state(h.P).settings;
  assert.ok(!('providerConsents' in none));
  assert.deepEqual(none.providers, { review: 'claude' });
  h.cleanup();
});

test('Codex is not consented to where it cannot run stages, and the reason is told', () => {
  const missing = { ...STATUS, codex: { available: true, version: '0.170.0', auth: 'chatgpt', supported: false, why: 'Codex 0.170.0 is older than 0.177.' } };
  const h = rig({ providerStatus: () => missing });
  assert.deepEqual(h.engine.providerConsent(h.P, 'codex', true), { error: 'Codex cannot run stages on this computer: Codex 0.170.0 is older than 0.177.' });
  assert.deepEqual(h.engine.providerConsent(h.P, 'opencode', true), { error: 'Turn on "Offer OpenCode (experimental)" for this project first.' }, 'OpenCode is off unless the project offers it');
  assert.deepEqual(h.engine.offerOpencode(h.P, true), { ok: true });
  assert.deepEqual(h.engine.providerConsent(h.P, 'opencode', true), { ok: true }, 'OpenCode has its own checks');
  const unknown = createRig();
  unknown.enable();
  assert.deepEqual(unknown.engine.providerConsent(unknown.P, 'codex', true), { error: 'Codex cannot run stages on this computer: it has not been checked yet.' });
  const bare = rig({ providerStatus: () => ({ ...STATUS, codex: { ...CODEX_READY, supported: false } }) });
  assert.match(bare.engine.providerConsent(bare.P, 'codex', true).error, /it is not ready\.$/);
  assert.equal(bare.engine.state(bare.P).settings.providerConsents, undefined);
  h.cleanup();
  unknown.cleanup();
  bare.cleanup();
});

test('a consent given or taken back lifts the pause of its provider and wakes the engine; a patch of the settings cannot write it', async () => {
  const h = rig({}, onCodex('intake'));
  h.deps.stages.impl.intake = async () => {
    throw stageFailure('auth', 0);
  };
  h.job({ seq: 1 });
  await h.settle();
  assert.ok(h.engine.state(h.P).providerPause);
  h.engine.providerConsent(h.P, 'codex', true);
  assert.equal(h.engine.state(h.P).providerPause, undefined);
  const before = h.engine.state(h.P).settings.providerConsents;
  assert.deepEqual(h.engine.saveSettings(h.P, { providerConsents: { codex: '2020-01-01T00:00:00.000Z', opencode: '2020-01-01T00:00:00.000Z' }, dailyJobs: 9 }).settings.providerConsents, before);
  assert.equal(h.engine.state(h.P).settings.dailyJobs, 9);
  h.cleanup();
});

test('a consent taken back where no stage was given to a provider leaves the settings with none to take off', () => {
  const h = rig();
  h.engine.providerConsent(h.P, 'codex', true);
  h.engine.providerConsent(h.P, 'codex', false);
  const { settings } = h.engine.state(h.P);
  assert.ok(!('providers' in settings) && !('providerConsents' in settings));
  h.cleanup();
});

test('only the stages of an agent have a provider: the gate and the merge run on Claude Code, which is no provider to choose', () => {
  const { providerOfStage } = require('../src/main/factory/engine-provider');
  const settings = { providers: { build: 'codex', review: 'codex' }, providerConsents: { codex: AT } };
  assert.deepEqual(
    ['intake', 'build', 'review', 'gate', 'merging', 'queued'].map((stage) => providerOfStage(settings, stage)),
    ['claude', 'codex', 'codex', 'claude', 'claude', 'claude'],
  );
});

test('OpenCode is off in a project until it is offered, and offering it gives no consent', () => {
  const h = rig();
  assert.equal(h.engine.state(h.P).settings.opencodeOffered, undefined);
  assert.deepEqual(h.engine.offerOpencode(h.P, true), { ok: true });
  const { settings } = h.engine.state(h.P);
  assert.equal(settings.opencodeOffered, true);
  assert.equal(settings.providerConsents, undefined, 'the consent that the code goes to a provider is a separate decision');
  assert.deepEqual(h.engine.offerOpencode(h.P, true), { ok: true });
  h.cleanup();
});

test('a patch of the settings cannot offer OpenCode, and a stage on OpenCode needs the offer', () => {
  const h = rig();
  h.engine.saveSettings(h.P, { opencodeOffered: true, providers: { intake: 'opencode' } });
  const { settings } = h.engine.state(h.P);
  assert.equal(settings.opencodeOffered, undefined);
  assert.equal(settings.providers, undefined);
  h.cleanup();
});
