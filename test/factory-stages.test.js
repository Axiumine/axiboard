// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/factory/stages.ts: the stage runner of the software factory, over a scripted claude runner, a scripted git and
// the real job files in a temporary folder.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStageRunner } = require(srcPaths.file('src/main/factory/stages'));
const { createJobFiles } = require(srcPaths.file('src/main/factory/job-files'));
const { itemFile } = require(srcPaths.file('src/main/factory/stage-item'));
const { schemaProblem } = require(srcPaths.file('src/main/factory/stage-validate'));
const { defaultFactorySettings, defaultFolderSettings } = require(srcPaths.file('src/common/factory/settings'));
const { INTAKE_SCHEMA, REVIEW_SCHEMA } = require(srcPaths.file('src/main/factory/schemas'));

const roots = [];
after(() => { for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true }); });

const SUMMARY = ['one', 'two', 'three'];
const INTAKE = {
  decision: 'ACCEPT', risk: 'low', surfaces: ['ui'], rescoped: false, summary: SUMMARY, scope: 'Build the filter.',
  why: 'Clear.', questions: [], assumed: [], rest: [], dependsOn: [],
};
const SPEC = {
  title: 'Filter bar', summary: SUMMARY, context: 'src/filter.ts', requirements: ['It filters'],
  acceptance: [{ criterion: 'Filters rows', verify: 'npm test' }], outOfScope: [], assumptions: [], touches: ['src/filter.ts'],
};
const BUILD = {
  status: 'READY', summary: SUMMARY, changes: ['src/filter.ts: new'],
  acceptance: [{ criterion: 'Filters rows', met: true, evidence: 'npm test passed' }],
  validation: ['npm test: passed'], log: 'Built the filter.', blocked: '',
};
const REVIEW = { verdict: 'PASS', summary: SUMMARY, findings: [], notes: [] };
const CHANGES = { verdict: 'CHANGES', summary: SUMMARY, findings: [{ where: 'a.ts:1', problem: 'bad', fix: 'fix' }], notes: [] };
const APPROVE = {
  decision: 'APPROVE', summary: SUMMARY, why: 'Fine.', acceptance: [{ criterion: 'Filters rows', met: true, how: 'ran it' }],
  forHuman: '', kind: 'none',
};

const ok = (structured, extra = {}) => ({
  ok: true, structured, costUsd: 0.5, sessionId: 'claude-sess', denials: [], durationMs: 10, error: null, timedOut: false, cancelled: false, provider: 'claude', ...extra,
});
const failed = (error, costUsd = 0.25) => ({
  ok: false, structured: null, costUsd, sessionId: null, denials: [], durationMs: 0, error, timedOut: false, cancelled: false, provider: 'claude',
});

function makeJob(extra = {}) {
  return {
    id: '007-add-filter', projectId: 'p1', seq: 7,
    item: {
      key: 'issue:12', source: 'issue', id: '12', title: 'Add a filter', body: 'Line one\n\nLine three', url: 'https://example.invalid/12',
      provenance: { author: 'ann', authorAssociation: 'MEMBER', labeledBy: 'bob', trusted: true },
    },
    folder: '/repos/app', stage: 'intake', level: 'pr', round: 1, roundLimit: 3, surfaces: [], reviewers: {}, reviews: {},
    baseBranch: 'main', branch: 'job/007-add-filter', worktree: '/trees/007', dependsOn: [], costUsd: 0,
    createdAt: '2026-12-18T00:00:00.000Z', updatedAt: '2026-12-18T00:00:00.000Z',
    ...extra,
  };
}

/** A runner over scripted answers: `answers` is a list (or a function of the spec) of claude results. */
function setup({ answers = [], settings, diff = 'DIFF TEXT' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-stages-'));
  roots.push(root);
  const files = createJobFiles(root);
  const specs = [];
  const diffs = [];
  const launches = [];
  const queue = typeof answers === 'function' ? [] : [...answers];
  const deps = {
    files,
    runAgent: async (spec) => {
      specs.push(spec);
      const next = typeof answers === 'function' ? answers(spec) : queue.shift();
      if (next instanceof Error || typeof next === 'string') throw next;
      return next;
    },
    gitOps: { diff: async (...args) => { diffs.push(args); return diff; }, changes: async () => [], head: async () => 'a'.repeat(40) },
    settings: () => settings ?? defaultFactorySettings(),
    launchFor: async (projectId, cwd) => { launches.push([projectId, cwd]); return { launch: { shell: '/bin/zsh' }, env: { CLAUDE_CONFIG_DIR: '/cfg' } }; },
    baseRef: async (job) => `origin/${job.baseBranch}`,
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: () => [{ key: 'plan:3', title: 'Another thing' }],
  };
  return { stages: createStageRunner(deps), files, specs, diffs, launches, deps, dir: files.dir('p1', '007-add-filter') };
}

async function rejection(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('it did not reject');
}

test('the intake writes item.md, runs a judge in the folder and writes intake.md', async () => {
  const { stages, files, specs, launches, dir } = setup({ answers: [ok(INTAKE)] });
  const result = await stages.intake(makeJob());
  assert.deepEqual(launches, [['p1', '/repos/app']]);
  assert.deepEqual(result, { outcome: { stage: 'intake', decision: 'ACCEPT' }, output: INTAKE, costUsd: 0.5, runs: [{ stage: 'intake', provider: 'claude', model: 'opus', costUsd: 0.5 }] });
  const item = files.read('p1', '007-add-filter', 'item.md');
  assert.equal(item, [
    'ITEM: Add a filter', 'SOURCE: issue', 'KEY: issue:12', 'URL: https://example.invalid/12',
    'PROVENANCE: author ann, association MEMBER, labeled by bob, trusted: yes', '', '## Body', '', '> Line one', '>', '> Line three', '',
  ].join('\n'));
  assert.match(files.read('p1', '007-add-filter', 'intake.md') ?? '', /^DECISION: ACCEPT\nRISK: low\n/);
  const [spec] = specs;
  assert.equal(spec.mode, 'judge');
  assert.equal(spec.cwd, '/repos/app');
  assert.equal(spec.model, 'opus');
  assert.equal(spec.effort, 'high');
  assert.equal(spec.maxBudgetUsd, 2);
  assert.equal(spec.timeoutMs, 20 * 60 * 1000);
  assert.deepEqual(spec.addDirs, [dir]);
  assert.deepEqual(spec.env, { CLAUDE_CONFIG_DIR: '/cfg' });
  assert.deepEqual(spec.launch, { shell: '/bin/zsh' });
  assert.equal(spec.jsonSchema, JSON.stringify(INTAKE_SCHEMA));
  assert.equal(spec.logFile, path.join(dir, 'intake.log'));
  assert.ok(spec.prompt.includes(`${dir}/item.md`));
  assert.ok(spec.prompt.includes('plan:3: Another thing'));
  assert.ok(!('sessionId' in spec) && !('resume' in spec) && !('onKill' in spec));
});

test('the intake names the answers of the user, in order, and works with the models of the settings', async () => {
  const settings = defaultFactorySettings();
  settings.models.intake = 'sonnet';
  settings.budgets.judgeUsd = 3;
  const { stages, files, specs, dir } = setup({ answers: [ok(INTAKE)], settings });
  for (const name of ['answer-10.md', 'answer-2.md', 'answer-1.md', 'feedback-1.md', 'answer-x.md']) files.write('p1', '007-add-filter', name, 'text\n');
  await stages.intake(makeJob());
  const { prompt, model, maxBudgetUsd } = specs[0];
  assert.equal(model, 'sonnet');
  assert.equal(maxBudgetUsd, 3);
  const at = (name) => prompt.indexOf(`- ${dir}/${name}`);
  assert.ok(at('answer-1.md') > 0 && at('answer-1.md') < at('answer-2.md') && at('answer-2.md') < at('answer-10.md'));
  assert.equal(at('answer-x.md'), -1);
  assert.equal(at('feedback-1.md'), -1);
});

test('the outcome of the intake carries the questions of a NEEDS-INFO, joined', async () => {
  const asking = { ...INTAKE, decision: 'NEEDS-INFO', questions: ['Which page?', 'For whom?'], scope: '' };
  const none = { ...INTAKE, decision: 'NEEDS-INFO', questions: [] };
  const reject = { ...INTAKE, decision: 'REJECT', questions: ['ignored'] };
  const { stages } = setup({ answers: [ok(asking), ok(none), ok(reject)] });
  assert.deepEqual((await stages.intake(makeJob())).outcome, { stage: 'intake', decision: 'NEEDS-INFO', question: 'Which page?\nFor whom?' });
  assert.deepEqual((await stages.intake(makeJob())).outcome, { stage: 'intake', decision: 'NEEDS-INFO' });
  assert.deepEqual((await stages.intake(makeJob())).outcome, { stage: 'intake', decision: 'REJECT' });
});

test('the intake runs for a job that has no branch and no worktree, with the defaults of a folder without settings', async () => {
  const { stages, specs } = setup({ answers: [ok(INTAKE)] });
  const job = makeJob();
  delete job.branch;
  delete job.worktree;
  await stages.intake(job);
  assert.ok(specs[0].prompt.includes(`Repository (main checkout, your working folder): /repos/app`));
});

test('item.md has only the header lines the item has, and quotes any body', () => {
  const bare = { key: 'todo:1', source: 'todo', id: '1', title: '  Two\nlines  ', body: '', provenance: { trusted: false } };
  assert.equal(itemFile(bare), 'ITEM: Two lines\nSOURCE: todo\nKEY: todo:1\nPROVENANCE: trusted: no\n\n## Body\n\n>\n');
  const crlf = { ...bare, body: 'a\r\n# not a heading\r\nb', url: 'u', provenance: { trusted: true, author: 'x\ny' } };
  assert.equal(
    itemFile(crlf),
    'ITEM: Two lines\nSOURCE: todo\nKEY: todo:1\nURL: u\nPROVENANCE: author x y, trusted: yes\n\n## Body\n\n> a\n> # not a heading\n> b\n',
  );
});

test('a run that failed throws the reason and the cost of the run', async () => {
  const { stages, files } = setup({ answers: [failed('Timed out after 1200 seconds.', 1.25), { ...failed(null, 0.1) }, ok(null)] });
  const first = await rejection(stages.intake(makeJob()));
  assert.equal(first.message, 'The intake stage failed: Timed out after 1200 seconds.');
  assert.equal(first.costUsd, 1.25);
  assert.equal(files.read('p1', '007-add-filter', 'intake.md'), null);
  const second = await rejection(stages.intake(makeJob()));
  assert.equal(second.message, 'The intake stage failed: it gave no structured answer');
  assert.equal(second.costUsd, 0.1);
  const third = await rejection(stages.intake(makeJob()));
  assert.equal(third.message, 'The intake stage failed: it gave no structured answer');
});

test('an invalid structured answer throws the field that is wrong, with the cost', async () => {
  const noDecision = { ...INTAKE };
  delete noDecision.decision;
  const cases = [
    [noDecision, 'decision is missing'],
    [{ ...INTAKE, decision: 'MAYBE' }, 'decision must be one of ACCEPT, NEEDS-INFO, REJECT (got "MAYBE")'],
    [{ ...INTAKE, rescoped: 'no' }, 'rescoped must be of type boolean (got "no")'],
    [{ ...INTAKE, summary: 'text' }, 'summary must be of type array (got "text")'],
    [{ ...INTAKE, questions: ['ok', 3] }, 'questions[1] must be of type string (got 3)'],
    [{ ...INTAKE, surfaces: ['ui', 'audio'] }, 'surfaces[1] must be one of ui, security (got "audio")'],
    [{ ...INTAKE, scope: 'x'.repeat(100) }, null],
  ];
  // An answer that does not fit is asked for twice: both are paid for.
  const { stages } = setup({ answers: cases.flatMap(([answer, expected]) => (expected === null ? [ok(answer)] : [ok(answer), ok(answer)])) });
  for (const [, expected] of cases) {
    if (expected === null) {
      assert.equal((await stages.intake(makeJob())).output.scope.length, 100);
      continue;
    }
    const err = await rejection(stages.intake(makeJob()));
    assert.equal(err.message, `The intake stage gave an answer that is not valid: ${expected}.`);
    assert.equal(err.costUsd, 1);
  }
});

test('the check of an answer goes down to nested objects, and tells what it cannot check', () => {
  const nested = { ...REVIEW, findings: [{ where: 'a', problem: 'b' }] };
  assert.equal(schemaProblem(nested, REVIEW_SCHEMA), 'findings[0].fix is missing');
  assert.equal(schemaProblem({ ...REVIEW, findings: [{ where: 'a', problem: 'b', fix: 4 }] }, REVIEW_SCHEMA), 'findings[0].fix must be of type string (got 4)');
  assert.equal(schemaProblem(REVIEW, REVIEW_SCHEMA), null);
  assert.equal(schemaProblem('x', REVIEW_SCHEMA), 'the answer must be of type object (got "x")');
  assert.equal(schemaProblem({ a: 1 }, { type: 'object' }), null);
  assert.equal(schemaProblem({ a: { b: 1 } }, { type: 'object', properties: { a: 'junk' } }), null);
  assert.equal(schemaProblem(1, {}), 'the answer must be of type undefined (got 1)');
  assert.equal(schemaProblem(1, { type: 'number' }), 'the answer must be of type number (got 1)');
  assert.equal(schemaProblem({ k: 'x'.repeat(60) }, { type: 'object', properties: { k: { type: 'string', enum: ['a'] } } }), `k must be one of a (got "${'x'.repeat(39)}...)`);
  assert.equal(schemaProblem(['a'], { type: 'array' }), null);
  assert.equal(schemaProblem(['a'], { type: 'array', items: 'junk' }), null);
  assert.equal(schemaProblem({}, { type: 'object', required: [3] }), null);
});

test('a hook for the kill function goes through to the run: the engine gets the function that stops the run', async () => {
  const { stages, specs } = setup({ answers: [ok(INTAKE)] });
  let given;
  await stages.intake(makeJob(), { onKill: (kill) => { given = kill; } });
  let killed = 0;
  specs[0].onKill(() => { killed += 1; });
  given();
  assert.equal(killed, 1);
});

test('a run with no hook for the kill function has no onKill in its spec', async () => {
  const { stages, specs } = setup({ answers: [ok(INTAKE)] });
  await stages.intake(makeJob());
  assert.ok(!('onKill' in specs[0]));
});

test('the spec runs a judge in the worktree and writes spec.md', async () => {
  const { stages, files, specs, dir } = setup({ answers: [ok(SPEC)] });
  const result = await stages.spec(makeJob({ stage: 'spec' }));
  assert.deepEqual(result, { outcome: { stage: 'spec' }, output: SPEC, costUsd: 0.5, runs: [{ stage: 'spec', provider: 'claude', model: 'opus', costUsd: 0.5 }] });
  assert.match(files.read('p1', '007-add-filter', 'spec.md') ?? '', /^STATUS: READY\nTITLE: Filter bar\nITEM: Add a filter\n/);
  assert.equal(specs[0].cwd, '/trees/007');
  assert.equal(specs[0].mode, 'judge');
  assert.deepEqual(specs[0].addDirs, [dir]);
  assert.equal(specs[0].logFile, path.join(dir, 'spec.log'));
});

test('a stage that works in the worktree refuses a job that has none', async () => {
  const { stages } = setup({ answers: [ok(SPEC), ok(APPROVE), ok(BUILD), ok(REVIEW)] });
  const job = makeJob({ reviewers: { code: 'sonnet' } });
  delete job.worktree;
  for (const run of [stages.spec(job), stages.approve(job), stages.build(job, { sessionId: 's', resume: false }), stages.review(job)]) {
    assert.equal((await rejection(run)).message, 'The job 007-add-filter has no worktree yet.');
  }
});

test('the build starts a conversation of its own, with the checks and the budget of the settings', async () => {
  const settings = defaultFactorySettings();
  settings.models.build = 'sonnet';
  settings.budgets.buildUsd = 7;
  settings.folders['/repos/app'] = { ...defaultFolderSettings(), checkCommand: 'npm run verify', commitStyle: 'conventional' };
  const { stages, files, specs, dir } = setup({ answers: [ok(BUILD, { sessionId: 'from-claude' })], settings });
  const result = await stages.build(makeJob({ stage: 'build' }), { sessionId: 'sess-new', resume: false });
  assert.deepEqual(result.outcome, { stage: 'build', status: 'READY' });
  assert.equal(result.sessionId, 'from-claude');
  assert.equal(result.costUsd, 0.5);
  assert.deepEqual(result.output, BUILD);
  const [spec] = specs;
  assert.equal(spec.mode, 'builder');
  assert.equal(spec.cwd, '/trees/007');
  assert.equal(spec.model, 'sonnet');
  assert.equal(spec.effort, 'high');
  assert.equal(spec.maxBudgetUsd, 7);
  assert.equal(spec.timeoutMs, 60 * 60 * 1000);
  assert.equal(spec.sessionId, 'sess-new');
  assert.ok(!('resume' in spec));
  assert.equal(spec.logFile, path.join(dir, 'build.log'));
  assert.ok(spec.prompt.includes('npm run verify'));
  assert.ok(spec.prompt.includes('<type>(<scope>): <subject>'));
  assert.match(files.read('p1', '007-add-filter', 'build.md') ?? '', /^STATUS: READY\n[\s\S]*## Log\n\n### Round 1\n\nBuilt the filter\.\n$/);
});

test('the build resumes the conversation, falls back to the session it was given, and reports BLOCKED', async () => {
  const blocked = { ...BUILD, status: 'BLOCKED', blocked: 'No database.' };
  const { stages, specs } = setup({ answers: [ok(blocked, { sessionId: null })] });
  const result = await stages.build(makeJob({ round: 2 }), { sessionId: 'sess-old', resume: true });
  assert.equal(specs[0].resume, 'sess-old');
  assert.ok(!('sessionId' in specs[0]));
  assert.equal(result.sessionId, 'sess-old');
  assert.deepEqual(result.outcome, { stage: 'build', status: 'BLOCKED', blocked: 'No database.' });
  assert.ok(specs[0].prompt.includes('This is round 2'));
});

test('the build writes the feedback it is given to the next feedback file, or names the latest one the engine wrote', async () => {
  const { stages, files, specs, dir } = setup({ answers: [ok(BUILD), ok(BUILD), ok(BUILD), ok(BUILD)] });
  const job = makeJob({ round: 2 });
  await stages.build(job, { sessionId: 's', resume: true, feedback: '  Make it blue.  ' });
  assert.equal(files.read('p1', '007-add-filter', 'feedback-1.md'), 'Make it blue.\n');
  assert.ok(specs[0].prompt.includes(`- ${dir}/feedback-1.md`));
  await stages.build(job, { sessionId: 's', resume: true, feedback: 'And bigger.' });
  assert.equal(files.read('p1', '007-add-filter', 'feedback-2.md'), 'And bigger.\n');
  files.write('p1', '007-add-filter', 'feedback-10.md', 'from the engine\n');
  await stages.build(job, { sessionId: 's', resume: true });
  assert.ok(specs[2].prompt.includes(`- ${dir}/feedback-10.md`));
  assert.ok(!specs[2].prompt.includes(`${dir}/feedback-2.md`));
  await stages.build(job, { sessionId: 's', resume: true, feedback: '   ' });
  assert.equal(files.read('p1', '007-add-filter', 'feedback-11.md'), null);
  assert.ok(specs[3].prompt.includes('feedback-10.md'));
});

test('build.md keeps the log of the earlier rounds, and a round run again replaces its own', async () => {
  const round = (log) => ok({ ...BUILD, log });
  const { stages, files } = setup({ answers: [round('First.'), round('Second.'), round('Third.'), round('Second again.')] });
  const read = () => files.read('p1', '007-add-filter', 'build.md') ?? '';
  await stages.build(makeJob({ round: 1 }), { sessionId: 's', resume: false });
  await stages.build(makeJob({ round: 2 }), { sessionId: 's', resume: true });
  assert.match(read(), /## Log\n\n### Round 1\n\nFirst\.\n\n### Round 2\n\nSecond\.\n$/);
  await stages.build(makeJob({ round: 3 }), { sessionId: 's', resume: true });
  assert.match(read(), /## Log\n\n### Round 1\n\nFirst\.\n\n### Round 2\n\nSecond\.\n\n### Round 3\n\nThird\.\n$/);
  await stages.build(makeJob({ round: 2 }), { sessionId: 's', resume: true });
  assert.match(read(), /## Log\n\n### Round 1\n\nFirst\.\n\n### Round 2\n\nSecond again\.\n$/);
  assert.equal(read().match(/## Log/g).length, 1);
});

test('build.md starts again when the file before it has no log', async () => {
  const { stages, files } = setup({ answers: [ok(BUILD)] });
  files.write('p1', '007-add-filter', 'build.md', 'STATUS: READY\n\nno log here\n');
  await stages.build(makeJob({ round: 2 }), { sessionId: 's', resume: true });
  const text = files.read('p1', '007-add-filter', 'build.md') ?? '';
  assert.match(text, /## Log\n\n### Round 2\n\nBuilt the filter\.\n$/);
  assert.ok(!text.includes('no log here'));
});

test('the review writes the diff, runs every routed reviewer and writes a file for each', async () => {
  const settings = defaultFactorySettings();
  settings.budgets.judgeUsd = 1.5;
  const answers = (spec) => ok(spec.prompt.includes('security reviewer') ? CHANGES : REVIEW, { costUsd: spec.model === 'opus' ? 1 : 0.5 });
  const { stages, files, specs, diffs, dir } = setup({ answers, settings });
  const job = makeJob({ stage: 'review', round: 2, reviewers: { code: 'sonnet', security: 'opus', ux: undefined } });
  const result = await stages.review(job);
  assert.deepEqual(diffs, [['/trees/007', 'origin/main', { maxBytes: 400 * 1024, without: [] }]]);
  assert.equal(files.read('p1', '007-add-filter', 'round-2/diff.patch'), 'Changed files:\n\nDIFF TEXT');
  assert.deepEqual(result.outcome, { stage: 'review', changes: ['security'] });
  assert.deepEqual(result.outputs, { code: REVIEW, security: CHANGES });
  assert.equal(result.costUsd, 1.5);
  assert.match(files.read('p1', '007-add-filter', 'round-2/review-code.md') ?? '', /^VERDICT: PASS\nROLE: code\n/);
  assert.match(files.read('p1', '007-add-filter', 'round-2/review-security.md') ?? '', /^VERDICT: CHANGES\nROLE: security\n/);
  assert.equal(files.read('p1', '007-add-filter', 'round-2/review-ux.md'), null);
  assert.equal(specs.length, 2);
  const byModel = Object.fromEntries(specs.map((spec) => [spec.model, spec]));
  for (const spec of specs) {
    assert.equal(spec.mode, 'judge');
    assert.equal(spec.cwd, '/trees/007');
    assert.equal(spec.effort, 'medium');
    assert.equal(spec.maxBudgetUsd, 1.5);
    assert.equal(spec.timeoutMs, 20 * 60 * 1000);
    assert.deepEqual(spec.addDirs, [dir]);
    assert.equal(spec.jsonSchema, JSON.stringify(REVIEW_SCHEMA));
  }
  assert.equal(byModel.sonnet.logFile, path.join(dir, 'round-2', 'review-code.log'));
  assert.equal(byModel.opus.logFile, path.join(dir, 'round-2', 'review-security.log'));
  assert.ok(byModel.opus.prompt.includes('security reviewer'));
});

test('the review cuts the reviewers in as many runs as there are routed roles, with the feedback of the user', async () => {
  const { stages, files, specs, dir } = setup({ answers: [ok(REVIEW)] });
  files.write('p1', '007-add-filter', 'feedback-3.md', 'x\n');
  const result = await stages.review(makeJob({ reviewers: { code: 'opus' } }));
  assert.deepEqual(result.outcome, { stage: 'review', changes: [] });
  assert.ok(specs[0].prompt.includes(`- ${dir}/feedback-3.md`));
});

test('a review with no reviewer writes the diff and runs nothing', async () => {
  const { stages, specs, files } = setup();
  const result = await stages.review(makeJob({ reviewers: {} }));
  assert.deepEqual(result, { outcome: { stage: 'review', changes: [] }, outputs: {}, costUsd: 0, runs: [] });
  assert.equal(specs.length, 0);
  assert.equal(files.read('p1', '007-add-filter', 'round-1/diff.patch'), 'Changed files:\n\nDIFF TEXT');
});

test('the kill hook of a review kills every reviewer that has started', async () => {
  const kills = [];
  const answers = (spec) => { spec.onKill(() => kills.push(spec.model)); return ok(REVIEW); };
  const { stages } = setup({ answers });
  let killAll = null;
  await stages.review(makeJob({ reviewers: { code: 'sonnet', ux: 'sonnet', ui: 'haiku' } }), { onKill: (kill) => { killAll = kill; } });
  assert.equal(typeof killAll, 'function');
  killAll();
  assert.deepEqual(kills.sort(), ['haiku', 'sonnet', 'sonnet']);
});

test('a review where one reviewer fails throws its reason with the cost of all the runs', async () => {
  const answers = (spec) => (spec.model === 'opus' ? failed('Cancelled.', 2) : ok(REVIEW, { costUsd: 0.5 }));
  const { stages, files } = setup({ answers });
  const err = await rejection(stages.review(makeJob({ reviewers: { code: 'sonnet', security: 'opus' } })));
  assert.equal(err.message, 'The review-security stage failed: Cancelled.');
  assert.equal(err.costUsd, 2.5);
  assert.match(files.read('p1', '007-add-filter', 'round-1/review-code.md') ?? '', /^VERDICT: PASS/);
});

test('a review that fails for another reason than a run still throws an Error with the cost it knows', async () => {
  const answers = (spec) => (spec.model === 'opus' ? 'boom' : ok(REVIEW, { costUsd: 0.5 }));
  const { stages } = setup({ answers });
  const err = await rejection(stages.review(makeJob({ reviewers: { code: 'sonnet', security: 'opus' } })));
  assert.ok(err instanceof Error);
  assert.equal(err.message, 'boom');
  assert.equal(err.costUsd, 0.5);
});

test('a review answer that is not valid throws the field', async () => {
  const { stages } = setup({ answers: [ok({ ...REVIEW, verdict: 'MAYBE' }), ok({ ...REVIEW, verdict: 'MAYBE' })] });
  const err = await rejection(stages.review(makeJob({ reviewers: { code: 'sonnet' } })));
  assert.equal(err.message, 'The review-code stage gave an answer that is not valid: verdict must be one of PASS, CHANGES (got "MAYBE").');
});

test('the approval writes decision.md and carries the question of an escalation', async () => {
  const escalate = { ...APPROVE, decision: 'ESCALATE', forHuman: ' Check the pricing page. ', kind: 'product' };
  const silent = { ...APPROVE, decision: 'ESCALATE', forHuman: '  ', kind: 'rule' };
  const { stages, files, specs, dir } = setup({ answers: [ok(APPROVE), ok(escalate), ok(silent)] });
  files.write('p1', '007-add-filter', 'feedback-1.md', 'x\n');
  const job = makeJob({ stage: 'approve', round: 2 });
  const approved = await stages.approve(job);
  assert.deepEqual(approved, { outcome: { stage: 'approve', decision: 'APPROVE' }, output: APPROVE, costUsd: 0.5, runs: [{ stage: 'approve', provider: 'claude', model: 'opus', costUsd: 0.5 }] });
  assert.match(files.read('p1', '007-add-filter', 'decision.md') ?? '', /^APPROVE\n\n## Summary/);
  assert.equal(specs[0].cwd, '/trees/007');
  assert.equal(specs[0].mode, 'judge');
  assert.equal(specs[0].effort, 'high');
  assert.equal(specs[0].model, 'opus');
  assert.equal(specs[0].logFile, path.join(dir, 'approve.log'));
  assert.ok(specs[0].prompt.includes(`- ${dir}/feedback-1.md`));
  const escalated = await stages.approve(job);
  assert.deepEqual(escalated.outcome, { stage: 'approve', decision: 'ESCALATE', question: 'Check the pricing page.' });
  assert.match(files.read('p1', '007-add-filter', 'decision.md') ?? '', /^ESCALATE\nKIND: product\n/);
  assert.deepEqual((await stages.approve(job)).outcome, { stage: 'approve', decision: 'ESCALATE' });
});

test('9: the spec of a job with feedback from the review of the spec is written again with that feedback, and a first spec has none', async () => {
  const first = setup({ answers: [ok(SPEC)] });
  await first.stages.spec(makeJob({ round: 0 }));
  assert.ok(!first.specs[0].prompt.includes('Feedback from the user'));

  const { stages, files, specs, dir } = setup({ answers: [ok(SPEC)] });
  files.write('p1', '007-add-filter', 'feedback-1.md', 'also handle archived phases\n');
  await stages.spec(makeJob({ round: 0 }));
  assert.match(specs[0].prompt, /Feedback from the user on the spec you wrote before/);
  assert.ok(specs[0].prompt.includes(`- ${dir}/feedback-1.md`));
  assert.ok(specs[0].prompt.includes(`${dir}/spec.md: write it again`));
});

test('16: the approver is told when the diff of the round was cut, and only then', async () => {
  const cut = setup({ answers: [ok(APPROVE)] });
  cut.files.write('p1', '007-add-filter', 'round-2/diff.patch', 'diff --git a b\n[diff cut at 409600 bytes]\n');
  await cut.stages.approve(makeJob({ stage: 'approve', round: 2 }));
  assert.match(cut.specs[0].prompt, /## The diff was cut/);
  assert.match(cut.specs[0].prompt, /ESCALATE and say what was not seen/);

  const alone = setup({ answers: [ok(APPROVE)] });
  alone.files.write('p1', '007-add-filter', 'round-2/diff.patch', 'diff --git a b\n[diff cut at 409600 bytes]\n');
  await alone.stages.approve(makeJob({ stage: 'approve', round: 2, level: 'merge' }));
  assert.match(alone.specs[0].prompt, /Read every other changed file in the worktree before you decide/);
  assert.match(alone.specs[0].prompt, /sends it back to the builder/);

  const whole = setup({ answers: [ok(APPROVE), ok(APPROVE)] });
  await whole.stages.approve(makeJob({ stage: 'approve', round: 2 }));
  whole.files.write('p1', '007-add-filter', 'round-2/diff.patch', 'diff --git a b\n');
  await whole.stages.approve(makeJob({ stage: 'approve', round: 2 }));
  assert.ok(whole.specs.every((spec) => !spec.prompt.includes('The diff was cut')));
});

test('23: a reviewer that starts after the review was killed is killed as it registers, and the others are killed as before', async () => {
  const killed = [];
  const answers = (spec) => { spec.onKill(() => killed.push(spec.model)); return ok(REVIEW); };
  const { stages } = setup({ answers });
  // The person stopped the job before the reviewers started: the hook kills at once, with no reviewer registered.
  await stages.review(makeJob({ reviewers: { code: 'sonnet', ui: 'haiku' } }), { onKill: (kill) => kill() });
  assert.deepEqual(killed.sort(), ['haiku', 'sonnet']);
});

test('a folder with no check command of its own tells the builder the one its repository has', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-stages-repo-'));
  roots.push(repo);
  fs.writeFileSync(path.join(repo, 'go.mod'), 'module x\n');
  const { stages, specs } = setup({ answers: [ok(BUILD), ok(BUILD)] });
  await stages.build(makeJob({ stage: 'build', folder: repo }), { sessionId: 'a', resume: false });
  assert.ok(specs[0].prompt.includes('go test ./...'));
  // a folder that says its command keeps it,
  const settings = defaultFactorySettings();
  settings.folders[repo] = { ...defaultFolderSettings(), checkCommand: 'make ci' };
  const set = setup({ answers: [ok(BUILD)], settings });
  await set.stages.build(makeJob({ stage: 'build', folder: repo }), { sessionId: 'a', resume: false });
  assert.ok(set.specs[0].prompt.includes('make ci'));
  assert.ok(!set.specs[0].prompt.includes('go test'));
});
