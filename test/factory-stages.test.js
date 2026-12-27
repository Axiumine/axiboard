// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/factory/stages.ts: the stage runner of the software factory, over a scripted claude runner, a scripted git and
// the real job files in a temporary folder.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { SUMMARY, setup, ok, makeJob, INTAKE_SCHEMA, defaultFactorySettings, failed, rejection, REVIEW, REVIEW_SCHEMA, SPEC, APPROVE, BUILD, defaultFolderSettings } = require('./helpers/factory-stages-world');
const { itemFile } = require(srcPaths.file('src/main/factory/stage-item'));
const { schemaProblem } = require(srcPaths.file('src/main/factory/stage-validate'));
const INTAKE = {
  decision: 'ACCEPT',
  risk: 'low',
  surfaces: ['ui'],
  rescoped: false,
  summary: SUMMARY,
  scope: 'Build the filter.',
  why: 'Clear.',
  questions: [],
  assumed: [],
  rest: [],
  dependsOn: [],
};

test('the intake writes item.md, runs a judge in the folder and writes intake.md', async () => {
  const { stages, files, specs, launches, dir } = setup({ answers: [ok(INTAKE)] });
  const result = await stages.intake(makeJob());
  assert.deepEqual(launches, [['p1', '/repos/app']]);
  assert.deepEqual(result, { outcome: { stage: 'intake', decision: 'ACCEPT' }, output: INTAKE, costUsd: 0.5, runs: [{ stage: 'intake', provider: 'claude', model: 'opus', costUsd: 0.5 }] });
  const item = files.read('p1', '007-add-filter', 'item.md');
  assert.equal(item, ['ITEM: Add a filter', 'SOURCE: issue', 'KEY: issue:12', 'URL: https://example.invalid/12', 'PROVENANCE: author ann, association MEMBER, labeled by bob, trusted: yes', '', '## Body', '', '> Line one', '>', '> Line three', ''].join('\n'));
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
  assert.equal(itemFile(crlf), 'ITEM: Two lines\nSOURCE: todo\nKEY: todo:1\nURL: u\nPROVENANCE: author x y, trusted: yes\n\n## Body\n\n> a\n> # not a heading\n> b\n');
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
  await stages.intake(makeJob(), {
    onKill: (kill) => {
      given = kill;
    },
  });
  let killed = 0;
  specs[0].onKill(() => {
    killed += 1;
  });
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
