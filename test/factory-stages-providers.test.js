// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stages.ts, stage-run.ts and stage-review.ts with stages that run on another provider than Claude Code: who runs each stage,
// what each run is recorded as, the thread a Codex builder names, and the second try after a rate limit. The screenshots of the
// reviewers and the sandbox of a builder on Claude Code too.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStageRunner } = require(srcPaths.file('src/main/factory/stages'));
const { createJobFiles } = require(srcPaths.file('src/main/factory/job-files'));
const { defaultFactorySettings } = require(srcPaths.file('src/common/factory/settings'));

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});

const SUMMARY = ['one', 'two', 'three'];
const INTAKE = { decision: 'ACCEPT', risk: 'low', surfaces: [], rescoped: false, summary: SUMMARY, scope: 'Build.', why: 'Clear.', questions: [], assumed: [], rest: [], dependsOn: [] };
const BUILD = {
  status: 'READY',
  summary: SUMMARY,
  changes: ['a.ts'],
  acceptance: [{ criterion: 'c', met: true, evidence: 'e' }],
  validation: ['npm test: passed'],
  log: 'Built.',
  blocked: '',
};
const REVIEW = { verdict: 'PASS', summary: SUMMARY, findings: [], notes: [] };
const AT = '2026-12-18T10:00:00.000Z';

const ok = (provider, structured, extra = {}) => ({
  ok: true,
  structured,
  costUsd: 0.5,
  sessionId: null,
  denials: [],
  durationMs: 10,
  error: null,
  timedOut: false,
  cancelled: false,
  provider,
  ...extra,
});
const failed = (provider, error, extra = {}) => ({
  ok: false,
  structured: null,
  costUsd: 0.25,
  sessionId: null,
  denials: [],
  durationMs: 0,
  error,
  timedOut: false,
  cancelled: false,
  provider,
  ...extra,
});

const job = (extra = {}) => ({
  id: '007-add-filter',
  projectId: 'p1',
  seq: 7,
  item: { key: 'issue:12', source: 'issue', id: '12', title: 'Add a filter', body: 'x', provenance: { trusted: true } },
  folder: '/repos/app',
  stage: 'intake',
  level: 'pr',
  round: 1,
  roundLimit: 3,
  surfaces: [],
  reviewers: {},
  reviews: {},
  baseBranch: 'main',
  branch: 'job/007-add-filter',
  worktree: '/trees/007',
  dependsOn: [],
  costUsd: 0,
  createdAt: AT,
  updatedAt: AT,
  ...extra,
});

/** A runner over scripted answers (a list, in order, or a function of the spec); `sleep` is recorded and does not wait. */
function setup({ answers = [], settings, noSleep = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-stages-providers-'));
  roots.push(root);
  const files = createJobFiles(root);
  const specs = [];
  const waits = [];
  const queue = typeof answers === 'function' ? [] : [...answers];
  const deps = {
    files,
    runAgent: async (spec) => {
      specs.push(spec);
      return typeof answers === 'function' ? answers(spec) : queue.shift();
    },
    ...(noSleep
      ? {}
      : {
          sleep: async (ms) => {
            waits.push(ms);
          },
        }),
    gitOps: { diff: async () => 'DIFF', changes: async () => [], head: async () => 'a'.repeat(40) },
    settings: () => settings ?? defaultFactorySettings(),
    launchFor: async () => ({ launch: null, env: {} }),
    baseRef: async (j) => `origin/${j.baseBranch}`,
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: () => [],
  };
  return { stages: createStageRunner(deps), specs, waits, deps };
}

const consenting = (providers, providerModels = {}) => ({
  ...defaultFactorySettings(),
  providers,
  providerModels,
  providerConsents: { codex: AT, opencode: AT },
});

test('a stage the settings give to Codex runs there, on the model chosen for it, and says so in its run', async () => {
  const { stages, specs } = setup({
    answers: [ok('codex', INTAKE, { costEstimated: true, costUsd: 0.07 })],
    settings: consenting({ intake: 'codex' }, { intake: 'gpt-x' }),
  });
  const result = await stages.intake(job());
  assert.deepEqual([specs[0].provider, specs[0].model, specs[0].mode, specs[0].effort], ['codex', 'gpt-x', 'judge', 'high']);
  assert.deepEqual(result.runs, [{ stage: 'intake', provider: 'codex', model: 'gpt-x', costUsd: 0.07, costEstimated: true }]);
});

test("a stage with no model chosen runs on the provider's own, and the run says default; with no consent it stays on Claude Code", async () => {
  const none = setup({ answers: [ok('codex', INTAKE)], settings: consenting({ intake: 'codex' }) });
  const result = await none.stages.intake(job());
  assert.equal(none.specs[0].model, '');
  assert.equal(result.runs[0].model, 'default');
  assert.ok(!('costEstimated' in result.runs[0]));
  const settings = { ...consenting({ intake: 'codex' }, { intake: 'gpt-x' }), providerConsents: undefined };
  const claude = setup({ answers: [ok('claude', INTAKE)], settings });
  const onClaude = await claude.stages.intake(job());
  assert.deepEqual([claude.specs[0].provider, claude.specs[0].model, onClaude.runs[0].provider], ['claude', 'opus', 'claude']);
});

test('spec and approve choose their provider too', async () => {
  const settings = consenting({ spec: 'codex', approve: 'opencode' }, { spec: 'a', approve: 'openrouter/x' });
  const spec = { title: 'T', summary: SUMMARY, context: '', requirements: [], acceptance: [], outOfScope: [], assumptions: [], touches: [] };
  const approve = { decision: 'APPROVE', summary: SUMMARY, why: '', acceptance: [], forHuman: '', kind: 'none' };
  const run = setup({ answers: (s) => ok(s.provider, s.provider === 'codex' ? spec : approve), settings });
  assert.deepEqual(
    (await run.stages.spec(job())).runs.map((r) => [r.provider, r.model]),
    [['codex', 'a']],
  );
  assert.deepEqual(
    (await run.stages.approve(job())).runs.map((r) => [r.provider, r.model]),
    [['opencode', 'openrouter/x']],
  );
});

test("the reviewers run on the provider chosen for the review, each with its run; a reviewer's model is Claude Code's alone", async () => {
  const settings = consenting({ review: 'codex' }, { review: 'gpt-r' });
  const { stages, specs } = setup({ answers: (spec) => ok(spec.provider, REVIEW), settings });
  const result = await stages.review(job({ stage: 'review', reviewers: { code: 'sonnet', security: 'opus' } }));
  assert.deepEqual(
    specs.map((spec) => [spec.provider, spec.model]),
    [
      ['codex', 'gpt-r'],
      ['codex', 'gpt-r'],
    ],
  );
  assert.deepEqual(
    result.runs.map((run) => [run.stage, run.provider, run.model]),
    [
      ['review-code', 'codex', 'gpt-r'],
      ['review-security', 'codex', 'gpt-r'],
    ],
  );
  const onClaude = setup({ answers: (spec) => ok(spec.provider, REVIEW) });
  await onClaude.stages.review(job({ stage: 'review', reviewers: { code: 'sonnet' } }));
  assert.deepEqual([onClaude.specs[0].provider, onClaude.specs[0].model], ['claude', 'sonnet']);
});

test('a Codex builder has no conversation until it names one: the thread comes back as the session, and the hook hears of it', async () => {
  const settings = consenting({ build: 'codex' }, { build: 'gpt-b' });
  const heard = [];
  const { stages, specs } = setup({ answers: [ok('codex', BUILD, { sessionId: 'thread-7' })], settings });
  const result = await stages.build(job({ stage: 'build' }), { resume: false, agent: { provider: 'codex', model: 'gpt-b' } }, { onSession: (id) => heard.push(id) });
  assert.equal(result.sessionId, 'thread-7');
  assert.ok(!('sessionId' in specs[0]) && !('resume' in specs[0]));
  assert.equal(typeof specs[0].onSession, 'function');
  specs[0].onSession('thread-7');
  assert.deepEqual(heard, ['thread-7']);
  assert.deepEqual(result.runs, [{ stage: 'build', provider: 'codex', model: 'gpt-b', costUsd: 0.5 }]);
});

test('a builder the engine chose a provider for runs on it, whatever the settings say now; a later round resumes the thread', async () => {
  const claudeNow = consenting({}, {});
  const { stages, specs } = setup({ answers: [ok('codex', BUILD, { sessionId: null }), ok('claude', BUILD)], settings: claudeNow });
  const again = await stages.build(job({ round: 2 }), { sessionId: 'thread-7', resume: true, agent: { provider: 'codex', model: '' } });
  assert.deepEqual([specs[0].provider, specs[0].resume], ['codex', 'thread-7']);
  assert.equal(again.sessionId, 'thread-7', 'the one it was given when the run names none');
  const fromSettings = await stages.build(job(), { sessionId: 'uuid', resume: false });
  assert.deepEqual([specs[1].provider, specs[1].model, specs[1].sessionId], ['claude', 'sonnet', 'uuid']);
  assert.equal(fromSettings.sessionId, 'uuid');
  const bare = setup({ answers: [ok('claude', BUILD)] });
  const nothing = await bare.stages.build(job(), { resume: true });
  assert.equal(nothing.sessionId, null);
});

test('a failure carries its kind, the provider and the cost, for the engine to decide what to do', async () => {
  const settings = consenting({ intake: 'codex' });
  const { stages } = setup({ answers: [failed('codex', 'Quota exceeded.', { errorKind: 'quota' })], settings });
  const error = await stages.intake(job()).then(
    () => null,
    (err) => err,
  );
  assert.match(error.message, /^The intake stage failed: Quota exceeded\.$/);
  assert.deepEqual([error.errorKind, error.provider, error.costUsd], ['quota', 'codex', 0.25]);
  const plain = setup({ answers: [failed('claude', 'boom')] });
  const claude = await plain.stages.intake(job()).then(
    () => null,
    (err) => err,
  );
  assert.deepEqual([claude.errorKind, claude.provider], [undefined, 'claude']);
  const invalid = setup({ answers: [ok('codex', { decision: 'MAYBE' }, { costUsd: 0.1 }), ok('codex', { decision: 'MAYBE' }, { costUsd: 0.1 })], settings });
  const bad = await invalid.stages.intake(job()).then(
    () => null,
    (err) => err,
  );
  assert.match(bad.message, /not valid/);
  assert.deepEqual([bad.provider, bad.costUsd], ['codex', 0.2]);
  assert.deepEqual([invalid.specs.length, invalid.waits], [2, []], 'an answer that does not fit is asked for once more, at once');
});

test('an answer that does not fit its schema is asked for again, and the second one counts', async () => {
  const settings = consenting({ intake: 'codex' });
  const { stages, specs, waits } = setup({ answers: [ok('codex', { decision: 'MAYBE' }, { costUsd: 0.1 }), ok('codex', INTAKE, { costUsd: 0.2 })], settings });
  const result = await stages.intake(job());
  assert.equal(result.output.decision, INTAKE.decision);
  assert.deepEqual([specs.length, waits], [2, []]);
});

test('a rate limit, or a passing fault of the provider, is waited out and tried once more; both runs are paid for', async () => {
  const settings = consenting({ intake: 'codex' });
  for (const [kind, wait] of [
    ['rate', 60_000],
    ['transient', 20_000],
  ]) {
    const { stages, specs, waits } = setup({ answers: [failed('codex', 'busy', { errorKind: kind, costUsd: 0.1 }), ok('codex', INTAKE, { costUsd: 0.4 })], settings });
    const result = await stages.intake(job());
    assert.equal(specs.length, 2);
    assert.deepEqual(waits, [wait]);
    assert.equal(result.costUsd, 0.5);
    assert.equal(result.runs[0].costUsd, 0.5);
  }
});

test('a third failure ends the stage, with what the third one said; a quota, a login, a timeout or no kind is not tried again', async () => {
  const settings = consenting({ intake: 'codex' });
  const thrice = setup({ answers: [failed('codex', 'busy', { errorKind: 'rate' }), failed('codex', 'busy', { errorKind: 'rate' }), failed('codex', 'still busy', { errorKind: 'rate', costUsd: 0.5 })], settings });
  const error = await thrice.stages.intake(job()).then(
    () => null,
    (err) => err,
  );
  assert.match(error.message, /still busy/);
  assert.equal(error.costUsd, 1);
  assert.equal(thrice.specs.length, 3);
  assert.deepEqual(thrice.waits, [60_000, 180_000], 'each wait is longer than the one before');
  for (const extra of [{ errorKind: 'quota' }, { errorKind: 'auth' }, { errorKind: 'timeout' }, { errorKind: 'other' }, {}]) {
    const once = setup({ answers: [failed('codex', 'no', extra)], settings });
    await once.stages.intake(job()).catch(() => null);
    assert.equal(once.specs.length, 1, JSON.stringify(extra));
    assert.deepEqual(once.waits, []);
  }
});

test('with no sleep given the wait is a timer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const settings = consenting({ intake: 'codex' });
  const { stages, specs } = setup({ answers: [failed('codex', 'busy', { errorKind: 'transient' }), ok('codex', INTAKE)], settings, noSleep: true });
  const running = stages.intake(job());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(specs.length, 1);
  t.mock.timers.tick(20_000);
  await running;
  assert.equal(specs.length, 2);
});

test('a consent taken back while a rate limit is waited out stops the second run: the code is not sent again', async () => {
  const settings = consenting({ intake: 'codex' });
  const { stages, specs } = setup({
    answers: () => {
      delete settings.providerConsents.codex;
      return failed('codex', 'busy', { errorKind: 'rate', costUsd: 0.1 });
    },
    settings,
  });
  const error = await stages.intake(job()).then(
    () => null,
    (err) => err,
  );
  assert.equal(specs.length, 1, 'no second run on a provider that has no consent any more');
  assert.match(error.message, /busy/);
  assert.equal(error.costUsd, 0.1);
});

test('a provider that still has its consent is tried again as before, and Claude Code needs none', async () => {
  const settings = consenting({ intake: 'codex' });
  const again = setup({ answers: [failed('codex', 'busy', { errorKind: 'rate' }), ok('codex', INTAKE)], settings });
  await again.stages.intake(job());
  assert.equal(again.specs.length, 2);
  const claude = setup({ answers: [failed('claude', 'busy', { errorKind: 'transient' }), ok('claude', INTAKE)] });
  await claude.stages.intake(job());
  assert.equal(claude.specs.length, 2);
});

test('a Claude Code run that stopped on a usage limit carries its kind and the time the limit ends, and is not tried again', async () => {
  const resetsAt = '2026-12-18T15:00:00.000Z';
  const { stages, specs } = setup({ answers: [failed('claude', "You've hit your limit", { errorKind: 'quota', resetsAt }), ok('claude', INTAKE)] });
  const error = await stages.intake(job()).then(
    () => null,
    (err) => err,
  );
  assert.deepEqual([error.errorKind, error.provider, error.resetsAt], ['quota', 'claude', resetsAt]);
  assert.equal(specs.length, 1);
});

test('a run whose cost is not measured says so, with the tokens when it has them; a measured run, an estimate or no tokens say nothing of it', async () => {
  const usage = { input: 1200, cachedInput: 200, output: 300, reasoning: 10 };
  const settings = consenting({ intake: 'codex' });
  const unmeasured = setup({ answers: [ok('codex', INTAKE, { costUsd: 0, costNotMeasured: true, usage })], settings });
  assert.deepEqual((await unmeasured.stages.intake(job())).runs, [{ stage: 'intake', provider: 'codex', model: 'default', costUsd: 0, costNotMeasured: true, tokens: { input: 1200, output: 300 } }]);
  const noTokens = setup({ answers: [ok('codex', INTAKE, { costUsd: 0, costNotMeasured: true })], settings });
  assert.deepEqual((await noTokens.stages.intake(job())).runs, [{ stage: 'intake', provider: 'codex', model: 'default', costUsd: 0, costNotMeasured: true }]);
  const billed = setup({ answers: [ok('claude', INTAKE, { costUsd: 0.4, usage })] });
  assert.deepEqual((await billed.stages.intake(job())).runs, [{ stage: 'intake', provider: 'claude', model: 'opus', costUsd: 0.4 }]);
});

test('only the reviewers of the screens are given the screenshots, or told that there are none', async () => {
  const reviewers = { code: 'opus', security: 'opus', ux: 'sonnet', ui: 'haiku' };
  const told = async (shots) => {
    const { stages, specs } = setup({ answers: () => ok('claude', REVIEW) });
    await stages.review(job({ reviewers }), { shots });
    return specs.map((spec) => [spec.model, spec.prompt]);
  };
  const seen = await told({ files: ['/jobs/shots/home.png'] });
  assert.deepEqual(
    seen.filter(([, prompt]) => prompt.includes('- /jobs/shots/home.png')).map(([model]) => model),
    ['sonnet', 'haiku'],
  );
  const failed = await told({ files: [], error: 'the screenshot command failed' });
  assert.equal(failed.filter(([, prompt]) => prompt.includes('could not be taken (the screenshot command failed)')).length, 2);
  const empty = await told({ files: [] });
  assert.equal(empty.filter(([, prompt]) => prompt.includes('could not be taken (the command saved none)')).length, 2);
  const none = await told(undefined);
  assert.ok(none.every(([, prompt]) => !prompt.includes('Screenshots')));
});

test('the builder runs in the sandbox only when the project asks for it and Claude Code builds', async () => {
  const build = async (over, sandboxOf) => {
    const { stages, specs, deps } = setup({ answers: () => ok('claude', BUILD), settings: { ...defaultFactorySettings(), ...over } });
    if (sandboxOf !== undefined) deps.sandboxOf = sandboxOf;
    await stages.build(job({ stage: 'build', worktree: '/trees/7' }), { sessionId: 'a', resume: false });
    return specs[0].sandbox;
  };
  const on = { rules: { sandboxBuilder: true } };
  const sandboxOf = async (worktree) => `sandbox of ${worktree}`;
  assert.equal(await build(on, sandboxOf), 'sandbox of /trees/7');
  assert.equal(await build({}, sandboxOf), undefined);
  assert.equal(await build(on), undefined);
  assert.equal(await build({ ...consenting({ build: 'codex' }), ...on }, sandboxOf), undefined);
  await assert.rejects(
    build(on, async () => {
      throw new Error('no sandbox here');
    }),
    /no sandbox here/,
  );
});

test('the builder is told of an open merge and of a failure that came back', async () => {
  const { stages, specs } = setup({ answers: () => ok('claude', BUILD) });
  await stages.build(job({ stage: 'build' }), { sessionId: 'a', resume: false, conflict: ['src/a.ts'], repeated: 2 });
  assert.ok(specs[0].prompt.includes('- src/a.ts') && specs[0].prompt.includes('2 rounds in a row'));
});
