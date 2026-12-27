// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a job goes on instead of stopping: the second opinion (engine-opinion.ts), the checks that run once more, the stronger model
// and the other way after the same failure (engine-build.ts), the provider in place of a used-up one (engine-fallback.ts), and the pause of
// the breaker that ends by itself (engine-breaker.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const MINUTE = 60_000;
const TREE = { worktree: '/wt/job', branch: 'job/001-job', round: 1, roundLimit: 3, reviewers: {} };
const RULES = { recover: true };

function rig(over = {}) {
  const h = createRig();
  h.enable({ ...over, rules: { ...RULES, ...over.rules } });
  return h;
}

/** Makes the judge of stops answer `moves` in turn (the last one again and again), and keeps what it was asked. */
function opinions(h, ...moves) {
  const asked = [];
  h.deps.stages.impl.opinion = async (job, stop) => {
    asked.push(stop);
    const move = moves.length > 1 ? moves.shift() : moves[0];
    return { output: { move, why: `because ${move}`, guidance: `do ${move}` }, costUsd: 0.25 };
  };
  return asked;
}

const failing = (log = 'FAIL a.test.js\n') => ({ report: { pass: false, exitCode: 1, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: log }, log });
/** Keeps what each build was asked. */
function builds(h) {
  const seen = [];
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input) => {
    seen.push({ round: job.round, ...input });
    return build(job, input);
  };
  return seen;
}

test('a stage that failed runs again when the judge says so, once for the same stop, and the report tells it', async () => {
  const h = rig();
  const asked = opinions(h, 'retry');
  const { review } = h.deps.stages.impl;
  let failures = 1;
  h.deps.stages.impl.review = async (job) => {
    if (failures > 0) {
      failures -= 1;
      throw new Error('the CLI crashed at 12:31');
    }
    return review(job);
  };
  h.job({ ...TREE, stage: 'review' });
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'pr-ready');
  assert.deepEqual([asked[0].stage, asked[0].reason, asked[0].moves, asked[0].earlier], ['review', 'error', ['retry'], []]);
  assert.deepEqual(
    job.recovery.opinions.map(({ move }) => move),
    ['retry'],
  );
  assert.equal(job.error, undefined);
  assert.equal(job.costUsd, 1.25, 'the opinion is paid for');
  assert.ok(!h.notices().some((text) => text.startsWith('needs-human')));
  assert.deepEqual(h.engine.state(h.P).report.recovered, [{ jobId: job.id, title: job.item.title, why: 'Ran the stage again: because retry' }]);

  failures = 5;
  h.job({ ...TREE, seq: 2, stage: 'review', worktree: '/wt/2', branch: 'job/002-job' });
  await h.settle();
  assert.deepEqual([h.stage('002-job'), asked.length], ['needs-human', 2], "the same stop is a person's the second time, whatever its numbers");
  h.cleanup();
});

test('checks that still fail after the last round get one more round with the guidance, or a new spec, and two opinions at most', async () => {
  const h = rig({ maxRounds: 1 });
  const asked = opinions(h, 'round', 'respec', 'round');
  let log = 0;
  h.state.gate = () => {
    log += 1;
    return failing(`FAIL ${'abcdefghij'[log % 10]}.test.js\n`);
  };
  h.job({ ...TREE, stage: 'gate', roundLimit: 1 });
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.humanReason, asked.length], ['needs-human', 'gate', 2]);
  assert.deepEqual(asked[1].earlier, ['round, after a stop for gate']);
  const guidance = h.deps.files.read(h.P, job.id, 'round-1/review-second-opinion.md');
  assert.match(guidance, /CHANGES[\s\S]*because round[\s\S]*do round/);
  assert.match(h.deps.files.read(h.P, job.id, 'rework-1.md'), /# What stopped the build\nThe checks still fail after the last round\.[\s\S]*do respec/);
  assert.equal(h.names('stage:spec').length, 1);
  h.cleanup();
});

test('a blocked builder can get a new spec; a stop the engine keeps for people is not judged', async () => {
  const h = rig();
  const asked = opinions(h, 'respec');
  let blocked = true;
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input) => {
    if (!blocked) return build(job, input);
    blocked = false;
    return { outcome: { stage: 'build', status: 'BLOCKED', blocked: 'The spec contradicts itself.' }, output: { status: 'BLOCKED', acceptance: [] }, costUsd: 1, sessionId: 's' };
  };
  h.job({ ...TREE, stage: 'build' });
  h.deps.gitOps.worktreeBranch = async () => 'job/001-job';
  await h.settle();
  assert.deepEqual([h.stage('001-job'), asked.map(({ reason }) => reason)], ['pr-ready', ['blocked']]);

  h.deps.stages.impl.approve = async () => ({ outcome: { stage: 'approve', decision: 'ESCALATE', question: 'Prices?' }, output: { decision: 'ESCALATE' }, costUsd: 1 });
  h.job({ ...TREE, seq: 2, stage: 'approve', worktree: '/wt/2', branch: 'job/002-job' });
  await h.settle();
  assert.deepEqual([h.get('002-job').humanReason, asked.length], ['escalation', 1]);
  h.cleanup();
});

test('a judge that says person, picks a move that is not on the list, or fails leaves the stop as it was, with its cost', async () => {
  for (const [move, spent] of [
    ['person', 0.25],
    ['respec', 0.25],
    [null, 0.1],
  ]) {
    const h = rig();
    if (move === null)
      h.deps.stages.impl.opinion = async () => {
        throw Object.assign(new Error('no judge'), { costUsd: 0.1 });
      };
    else opinions(h, move);
    h.deps.stages.impl.review = async () => {
      throw Object.assign(new Error('boom'), { costUsd: 1 });
    };
    h.job({ ...TREE, stage: 'review' });
    await h.settle();
    const job = h.get('001-job');
    assert.deepEqual([job.stage, job.humanReason, job.question, job.error, job.costUsd], ['needs-human', 'error', 'boom', 'boom', 1 + spent]);
    assert.equal(
      h.logs().some((text) => text.includes('second opinion on 001-job: no judge')),
      move === null,
    );
    h.cleanup();
  }
});

test('a job a person stops while it is judged stays stopped, and nobody is asked with the rule off or the quota used up', async () => {
  const h = rig();
  const wait = h.gate();
  h.deps.stages.impl.opinion = async (_job, _stop, { onKill }) => {
    onKill(() => wait.release());
    await wait.promise;
    return { output: { move: 'retry', why: '', guidance: '' }, costUsd: 0 };
  };
  h.deps.stages.impl.review = async () => {
    throw new Error('boom');
  };
  h.job({ ...TREE, stage: 'review' });
  await h.engine.tick();
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  h.cleanup();

  const off = rig({ rules: { recover: false } });
  const asked = opinions(off, 'retry');
  off.deps.stages.impl.review = async () => {
    throw new Error('boom');
  };
  off.job({ ...TREE, stage: 'review' });
  await off.settle();
  assert.equal(asked.length, 0);
  off.cleanup();

  const used = rig();
  const none = opinions(used, 'retry');
  used.state.gate = () => failing();
  used.state.quota = () => ({ sessionPercent: 99, weekPercent: 1, resetsAt: null, pausedBy: 'quota' });
  used.job({ ...TREE, stage: 'gate', roundLimit: 1 });
  await used.settle();
  assert.deepEqual([used.stage('001-job'), none.length], ['needs-human', 0]);
  used.cleanup();
});

test("checks that fail run once more on the same commit: a pass is said on the pull request, a failure is the round's", async () => {
  const h = rig();
  const answers = [failing()];
  const good = h.state.gate;
  h.state.gate = () => answers.shift() ?? good();
  h.job({ ...TREE, stage: 'gate' });
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.get('001-job').round, h.names('runGate').length], ['pr-ready', 1, 2]);
  assert.equal(h.deps.files.read(h.P, '001-job', 'round-1/checks-first.log'), 'FAIL a.test.js\n');
  assert.ok(h.names('commentIssue').some((call) => call[2] === 7 && /passed when they ran again/.test(call[3])));

  // A folder without GitHub has nowhere to say it, and a protected path is no unstable test.
  h.state.repo = null;
  answers.push(failing());
  h.job({ ...TREE, seq: 2, stage: 'gate', worktree: '/wt/2', branch: 'job/002-job' });
  await h.settle();
  assert.equal(h.stage('002-job'), 'pr-ready');
  h.state.repo = 'o/r';
  answers.push(failing());
  h.job({ ...TREE, seq: 3, stage: 'gate', worktree: '/wt/3', branch: 'job/003-job', pr: { number: 9, url: 'u' } });
  h.deps.repoOf = async () => null;
  await h.settle();
  assert.equal(h.stage('003-job'), 'pr-ready');
  const before = h.names('runGate').length;
  answers.push({ ...failing(), report: { ...failing().report, exitCode: 0, protected: ['ci.yml'] } });
  h.job({ ...TREE, seq: 4, stage: 'gate', worktree: '/wt/4', branch: 'job/004-job' });
  await h.settle();
  assert.equal(h.names('runGate').length, before + 2, 'the round that failed, and the one after it');
  h.cleanup();
});

test('the same failure in a row gets another way and a stronger model, and is not run again', async () => {
  const h = rig({ maxRounds: 4 });
  opinions(h, 'person');
  const seen = builds(h);
  h.state.gate = () => failing();
  h.job({ ...TREE, stage: 'build', roundLimit: 4 });
  await h.settle();
  assert.deepEqual(
    seen.map(({ round, repeated, agent }) => [round, repeated, agent.model]),
    [
      [1, undefined, 'sonnet'],
      [2, undefined, 'sonnet'],
      [3, 2, 'opus'],
      [4, 3, 'opus'],
    ],
  );
  assert.equal(h.names('runGate').length, 5, 'the first failure ran twice, the ones that came back once');
  h.cleanup();
});

test('the last round gets the stronger model of the one set; the strongest, another provider or the rule off keep theirs', async () => {
  const last = async (settings) => {
    const h = rig(settings);
    const seen = builds(h);
    h.job({ ...TREE, stage: 'build', round: 3 });
    await h.settle();
    h.cleanup();
    return seen[0].agent;
  };
  const models = (build) => ({ models: { intake: 'opus', spec: 'opus', build, approve: 'opus' } });
  assert.deepEqual(await last(models('haiku')), { provider: 'claude', model: 'sonnet' });
  assert.deepEqual(await last(models('opus')), { provider: 'claude', model: 'opus' });
  assert.deepEqual(await last({ rules: { recover: false } }), { provider: 'claude', model: 'sonnet' });
  assert.deepEqual(await last({ providers: { build: 'codex' }, providerModels: { build: 'gpt-x' }, providerConsents: { codex: '2026-12-01T00:00:00.000Z' } }), { provider: 'codex', model: 'gpt-x' });
});

const CONSENT = { providerConsents: { codex: '2026-12-01T00:00:00.000Z' } };
const USED = { sessionPercent: 99, weekPercent: 1, resetsAt: null, pausedBy: 'quota' };
const FREE = { sessionPercent: 1, weekPercent: 1, resetsAt: null, pausedBy: null };

/** A rig on two providers: `used` are the ones with no quota left. */
function twoProviders(settings, used, codex = { available: true, supported: true, auth: 'chatgpt' }) {
  const h = rig(settings);
  h.deps.providerStatus = () => ({ codex, opencode: { available: true, version: '1' }, openrouterKey: false });
  h.deps.quota.check = async (_project, provider = 'claude') => (used.has(provider) ? USED : FREE);
  const ran = [];
  for (const name of ['intake', 'spec', 'review', 'approve']) {
    const stage = h.deps.stages.impl[name];
    h.deps.stages.impl[name] = async (job, opts) => {
      ran.push([name, opts.instead]);
      return stage(job, opts);
    };
  }
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input) => {
    ran.push(['build', input.agent.provider]);
    return build(job, input);
  };
  return { h, ran };
}

test('while Claude Code has no quota, Codex runs its stages when the project agreed to it and it can', async () => {
  const { h, ran } = twoProviders(CONSENT, new Set(['claude']));
  h.job({ reviewers: {} });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.deepEqual(ran, [
    ['intake', 'codex'],
    ['spec', 'codex'],
    ['build', 'codex'],
    ['review', 'codex'],
    ['approve', 'codex'],
  ]);
  assert.equal(h.get('001-job').builderProvider, 'codex');
  h.cleanup();
  for (const [settings, used, codex] of [
    [{}, ['claude'], undefined],
    [CONSENT, ['claude', 'codex'], undefined],
    [CONSENT, ['claude'], { available: true, supported: false, auth: 'chatgpt' }],
    [CONSENT, ['claude'], { available: true, supported: true, auth: null }],
    [{ ...CONSENT, rules: { recover: false } }, ['claude'], undefined],
  ]) {
    const idle = twoProviders(settings, new Set(used), codex);
    idle.h.job();
    await idle.h.settle();
    assert.deepEqual([idle.h.stage('001-job'), idle.ran], ['queued', []]);
    idle.h.cleanup();
  }
});

test('Claude Code takes the stages of a provider that is used up, without a consent of its own', async () => {
  const { h, ran } = twoProviders({ ...CONSENT, providers: { review: 'codex' } }, new Set(['codex']));
  h.job({ ...TREE, stage: 'review' });
  await h.settle();
  assert.deepEqual(ran, [
    ['review', 'claude'],
    ['approve', undefined],
  ]);
  h.cleanup();
});

test("a provider's pause holds over a restart, and is forgotten when the provider answers", async () => {
  const { h } = twoProviders({ ...CONSENT, providers: { review: 'codex' }, rules: { recover: false } }, new Set());
  let down = true;
  const { review } = h.deps.stages.impl;
  h.deps.stages.impl.review = async (job, opts) => {
    if (down) throw Object.assign(new Error('usage limit'), { errorKind: 'quota', provider: 'codex' });
    return { ...(await review(job, opts)), runs: [{ stage: 'review-code', provider: 'codex', model: '', costUsd: 0 }] };
  };
  h.job({ ...TREE, stage: 'review' });
  await h.settle();
  assert.equal(h.stage('001-job'), 'review');
  const again = createRig({ store: h.store, projectIds: () => [h.P], providerStatus: h.deps.providerStatus });
  await again.engine.tick();
  await again.engine.tick();
  assert.match(again.engine.state(h.P).providerPause.codex.reason, /Quota used up: usage limit/);
  again.cleanup();
  down = false;
  h.clock.t += 31 * MINUTE;
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.store.note(h.P, 'pauses'), undefined);
  h.cleanup();
});

test('a kept pause that lost a part is left out, and the others hold', async () => {
  const h = createRig();
  h.enable();
  const pause = { reason: 'Quota used up', until: new Date(h.clock.t + 10 * MINUTE).toISOString(), strikes: 0 };
  h.store.saveNote(h.P, 'pauses', [null, ['claude', { ...pause, strikes: 'many' }], ['claude', { ...pause, until: 5 }], [7, pause], ['codex', pause]]);
  await h.engine.tick();
  assert.deepEqual(Object.keys(h.engine.state(h.P).providerPause ?? {}), ['codex']);
  h.cleanup();
});

/** Fails `count` jobs in a row at their review, from the number `from`. */
async function failJobs(h, from, count) {
  h.deps.stages.impl.review = async (job) => {
    throw new Error(`boom ${job.item.title}`);
  };
  for (let seq = from; seq < from + count; seq += 1) {
    h.job({ ...TREE, seq, stage: 'review', worktree: `/wt/${seq}`, branch: `job/00${seq}-job` });
    await h.settle();
  }
}

test("the breaker's pause ends after an hour with one job at a time, two that end well end it, one that fails doubles it", async () => {
  const h = rig({ concurrency: 3 });
  opinions(h, 'person');
  const { review } = h.deps.stages.impl;
  await failJobs(h, 1, 3);
  const paused = h.store.settings(h.P);
  assert.deepEqual([paused.paused, paused.breaker.waitMinutes], [true, 60]);
  assert.match(paused.pausedWhy, /^Paused after 3 failed jobs in a row\. One job is tried at \d\d:\d\d\.$/);
  h.clock.t += 59 * MINUTE;
  await h.settle();
  assert.equal(h.store.settings(h.P).paused, true);
  h.clock.t += MINUTE;
  await h.settle();
  assert.deepEqual([h.store.settings(h.P).paused, h.store.settings(h.P).breaker], [undefined, { waitMinutes: 60 }]);
  await failJobs(h, 4, 1);
  const second = h.store.settings(h.P);
  assert.deepEqual([second.paused, second.breaker.waitMinutes], [true, 120]);
  assert.match(second.pausedWhy, /the job that was tried after the pause failed too/);

  h.clock.t += 120 * MINUTE;
  const wait = h.gate();
  h.deps.stages.impl.review = async (job, opts) => {
    await wait.promise;
    return review(job, opts);
  };
  h.job({ ...TREE, seq: 5, stage: 'review', worktree: '/wt/5', branch: 'job/005-job' });
  h.job({ ...TREE, seq: 6, stage: 'review', worktree: '/wt/6', branch: 'job/006-job' });
  await h.engine.tick();
  assert.equal(h.engine.state(h.P).jobs.filter(({ active }) => active).length, 1, 'one job at a time');
  wait.release();
  await h.settle();
  assert.deepEqual([h.stage('005-job'), h.stage('006-job'), h.store.settings(h.P).breaker], ['pr-ready', 'pr-ready', undefined]);
  h.cleanup();
});

test('stages that were still running when the breaker paused, and end well, do not take the end of the pause away', async () => {
  const h = rig({ concurrency: 5 });
  opinions(h, 'person');
  const { review } = h.deps.stages.impl;
  const wait = h.gate();
  h.deps.stages.impl.review = async (job, opts) => {
    await wait.promise;
    return review(job, opts);
  };
  for (const seq of [7, 8]) h.job({ ...TREE, seq, stage: 'approve', worktree: `/wt/${seq}`, branch: `job/00${seq}-job` });
  const { approve } = h.deps.stages.impl;
  h.deps.stages.impl.approve = async (job, opts) => {
    await wait.promise;
    return approve(job, opts);
  };
  await h.engine.tick();
  h.deps.stages.impl.review = review;
  const now = h.store.settings(h.P);
  h.store.saveSettings(h.P, { ...now, paused: true, pausedWhy: 'Paused after 3 failed jobs in a row.', breaker: { waitMinutes: 60, until: new Date(h.clock.t + 60 * MINUTE).toISOString() } });
  wait.release();
  await h.settle();
  assert.deepEqual([h.stage('007-job'), h.stage('008-job')], ['pr-ready', 'pr-ready']);
  assert.equal(h.store.settings(h.P).paused, true);
  h.clock.t += 60 * MINUTE;
  await h.settle();
  assert.deepEqual([h.store.settings(h.P).paused, h.store.settings(h.P).breaker], [undefined, { waitMinutes: 60 }]);
  h.cleanup();
});

test("a pause a person makes, or ends, is not the breaker's any more", async () => {
  const h = rig();
  opinions(h, 'person');
  await failJobs(h, 1, 3);
  h.engine.pause(h.P, true);
  h.clock.t += 600 * MINUTE;
  await h.settle();
  assert.deepEqual([h.store.settings(h.P).paused, h.store.settings(h.P).breaker], [true, undefined]);
  h.cleanup();
});
