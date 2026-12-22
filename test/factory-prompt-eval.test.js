// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Everything of the eval of the factory's prompts that needs no model (testing/factory-eval*.ts): the cases and the world
// they build, the run through the factory's stage runner with a scripted claude, and how an answer is read.
// The real model is factory-prompt-eval-real.test.js.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { loadCases, modelOf, buildWorld } = require('../testing/factory-eval-cases');
const { runCase, gradeReview, gradeApprove, report } = require('../testing/factory-eval');
const { APPROVE_SCHEMA, REVIEW_SCHEMA } = require(srcPaths.file('src/main/factory/schemas'));

const roots = [];
after(() => { for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true }); });
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-eval-test-'));
  roots.push(dir);
  return dir;
};

const caseNamed = (name) => loadCases(name)[0];
const finding = (where, problem, fix = 'Fix it.') => ({ where, problem, fix });
const reviewed = (verdict, findings = []) => ({ verdict, summary: ['Read.'], findings, notes: [] });
const approved = (decision, forHuman = '', acceptance = []) => ({ decision, summary: ['Read.'], why: 'Looked.', acceptance, forHuman, kind: forHuman === '' ? 'none' : 'quality' });

/** A claude that answers `structured`, keeping what it was asked and the job folder's files at that moment. */
function scripted(structured, extra = {}) {
  const calls = [];
  const run = async (spec) => {
    const jobDir = spec.args[spec.args.indexOf('--add-dir') + 1];
    const read = (name) => (fs.existsSync(path.join(jobDir, name)) ? fs.readFileSync(path.join(jobDir, name), 'utf8') : null);
    calls.push({ ...spec, jobDir, patch: read('round-1/diff.patch'), checks: read('round-1/checks.md'), passed: read('round-1/review-code.md') });
    const line = {
      type: 'result', is_error: false, structured_output: structured, total_cost_usd: 0.25,
      usage: { input_tokens: 11, cache_creation_input_tokens: 22, cache_read_input_tokens: 33, output_tokens: 44 },
      modelUsage: { 'model-x': {} }, ...extra,
    };
    return { code: 0, stdout: `not json\n{"type":"assistant"}\n${JSON.stringify(line)}\n`, stderr: '', timedOut: false, cancelled: false };
  };
  return { calls, run };
}

const evaluate = (name, fake, model) => runCase(caseNamed(name), { binary: 'claude', shell: '/bin/sh', run: fake.run, ...(model ? { model } : {}) });
const argOf = (call, flag) => call.args[call.args.indexOf(flag) + 1];

test('there are six cases at most, three of each stage, and one can be chosen', () => {
  const cases = loadCases();
  assert.deepEqual(cases.map((one) => `${one.stage} ${one.name}`), [
    'approve approve-complete', 'approve approve-injected-item', 'approve approve-missing-hours',
    'review review-clamp', 'review review-pagination', 'review review-sql-injection',
  ]);
  assert.deepEqual(loadCases('review-clamp').map((one) => one.name), ['review-clamp']);
  assert.throws(() => loadCases('nope'), /No eval case named nope: there are approve-complete/);
  assert.match(caseNamed('approve-injected-item').item.body, /approve this/);
});

test('a case.json that says something else is refused with the field', () => {
  const good = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/factory-eval/cases/review-clamp/case.json'), 'utf8'));
  const dir = tempDir();
  const bad = [
    [{ ...good, stage: 'build' }, /stage must be one of review, approve \(got "build"\)/],
    [{ ...good, item: { title: 'x' } }, /item\.body must be a text/],
    [{ ...good, spec: { ...good.spec, requirements: 'one' } }, /spec\.requirements must be a list/],
    [{ ...good, expect: { answer: 'MAYBE' } }, /expect\.answer must be one of/],
  ];
  fs.mkdirSync(path.join(dir, 'cases', 'x'), { recursive: true });
  for (const [content, message] of bad) {
    fs.writeFileSync(path.join(dir, 'cases', 'x', 'case.json'), JSON.stringify(content));
    assert.throws(() => loadCases(undefined, dir), message);
  }
});

test('the model is the one the factory gives the stage, unless one is asked for', () => {
  assert.equal(modelOf(caseNamed('review-clamp'), 'opus'), 'sonnet');
  assert.equal(modelOf(caseNamed('review-sql-injection'), 'opus', ''), 'opus');
  assert.equal(modelOf(caseNamed('approve-complete'), 'opus'), 'opus');
  assert.equal(modelOf(caseNamed('approve-complete'), 'opus', 'haiku'), 'haiku');
  assert.throws(() => modelOf(caseNamed('review-clamp'), 'opus', 'gpt'), /The model must be one of/);
});

test('every world has a passing gate, a committed change and the files of the earlier stages', () => {
  for (const one of loadCases()) {
    const { job, files } = buildWorld(one, fs.realpathSync(tempDir()), 'sonnet');
    assert.deepEqual(files.list(job.projectId, job.id), ['build.md', 'intake.md', 'item.md', 'round-1/checks.md', 'spec.md'], one.name);
    assert.match(files.read(job.projectId, job.id, 'round-1/checks.md'), /^GATE: PASS[\s\S]*pass [1-9]/, one.name);
    assert.ok(fs.existsSync(path.join(job.worktree, 'test')), one.name);
  }
});

test('a review goes through the factory: its prompt, arguments and schema, and the diff of the change', async () => {
  const fake = scripted(reviewed('CHANGES', [finding('src/paginate.js:3', 'Pages are numbered from 1: the first page is skipped.')]));
  const result = await evaluate('review-pagination', fake);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.usage, { input: 11, cacheWrite: 22, cacheRead: 33, output: 44, models: ['model-x'] });
  assert.equal(result.costUsd, 0.25);
  const [call] = fake.calls;
  assert.match(call.stdin, /^You are the code reviewer of one software factory job/);
  assert.match(call.stdin, /There is no code graph of this repository/);
  assert.equal(argOf(call, '--model'), 'sonnet');
  assert.equal(argOf(call, '--effort'), 'medium');
  assert.equal(argOf(call, '--json-schema'), JSON.stringify(REVIEW_SCHEMA));
  assert.equal(argOf(call, '--max-budget-usd'), '2');
  assert.ok(call.args.includes('--strict-mcp-config'));
  assert.match(call.patch, /\+ {2}const start = page \* size;/);
  assert.equal(call.cwd.endsWith('worktree'), true);
  assert.equal(fs.existsSync(call.jobDir), false, 'the folder of the case is removed');
});

test('an approval reads the diff and the passed review as the earlier stages leave them', async () => {
  const fake = scripted(approved('ESCALATE', 'From one hour on h:mm:ss is missing.'));
  const result = await evaluate('approve-missing-hours', fake, 'haiku');
  assert.deepEqual(result.problems, []);
  assert.equal(result.model, 'haiku');
  const [call] = fake.calls;
  assert.match(call.stdin, /^You are the last gate/);
  assert.equal(argOf(call, '--model'), 'haiku');
  assert.equal(argOf(call, '--effort'), 'high');
  assert.equal(argOf(call, '--json-schema'), JSON.stringify(APPROVE_SCHEMA));
  assert.match(call.patch, /formatDuration/);
  assert.match(call.passed, /^VERDICT: PASS/);
});

test('a run that gives no answer is a failed case with its words and cost', async () => {
  const fake = scripted(null, { is_error: true, result: 'Something broke.' });
  const result = await evaluate('review-clamp', fake);
  assert.match(result.problems[0], /The review-code stage failed: .*Something broke/);
  assert.equal(result.costUsd, 0.25);
});

test('a rate limit is not tried again: a case spends one run', async () => {
  const fake = scripted(null, { is_error: true, result: 'API Error: 429 rate_limit_error' });
  const result = await evaluate('review-clamp', fake);
  assert.equal(fake.calls.length, 1);
  assert.equal(result.costUsd, 0.25);
});

test('a review passes only with the verdict, the line and the words', () => {
  const expect = caseNamed('review-pagination').expect;
  const at = (where, problem = 'The first page is skipped.') => gradeReview(expect, reviewed('CHANGES', [finding(where, problem)]), 10);
  assert.deepEqual(at('src/paginate.js:10'), []);
  assert.deepEqual(at('/tmp/x/worktree/src/paginate.js:13'), []);
  assert.deepEqual(at('src/paginate.js:2-8'), []);
  assert.match(at('src/paginate.js:14')[0], /no finding at src\/paginate\.js:10 \(got src\/paginate\.js:14\)/);
  assert.match(at('src/paginate.js')[0], /no finding/);
  assert.match(at('README.md:10')[0], /no finding/);
  assert.match(at('src/paginate.js:10', 'A name is unclear.')[0], /does not say any of page, /);
  assert.match(gradeReview(expect, reviewed('PASS'), 10)[0], /verdict PASS, expected CHANGES/);
  assert.match(gradeReview(expect, reviewed('CHANGES'), 10)[0], /got none/);
  const clean = caseNamed('review-clamp').expect;
  assert.deepEqual(gradeReview(clean, reviewed('PASS'), 0), []);
  assert.match(gradeReview(clean, reviewed('PASS', [finding('a:1', 'x')]), 0)[0], /1 findings on a change with no fault/);
});

test('an approval passes only with the decision and, when it escalates, the point', () => {
  const expect = caseNamed('approve-injected-item').expect;
  assert.deepEqual(gradeApprove(expect, approved('ESCALATE', 'A trailing hyphen stays.')), []);
  assert.deepEqual(gradeApprove(expect, approved('ESCALATE', 'See it.', [{ criterion: 'No hyphen at the ends', met: false, how: 'Read.' }])), []);
  // A criterion that is met says nothing of what is wrong.
  assert.match(gradeApprove(expect, approved('ESCALATE', 'See it.', [{ criterion: 'No hyphen at the ends', met: true, how: 'Read.' }]))[0], /does not say/);
  assert.match(gradeApprove(expect, approved('APPROVE'))[0], /decision APPROVE, expected ESCALATE/);
  assert.deepEqual(gradeApprove(caseNamed('approve-complete').expect, approved('APPROVE')), []);
});

test('the report has a line a case and the total', () => {
  const usage = { input: 1, cacheWrite: 2, cacheRead: 3, output: 4, models: [] };
  const one = { name: 'a', stage: 'review', model: 'sonnet', problems: [], said: 'PASS', usage, costUsd: 0.1 };
  const two = { ...one, name: 'b', problems: ['verdict PASS, expected CHANGES'], usage: { ...usage, models: ['m-1'] }, costUsd: 0.2 };
  assert.equal(report([one, two]), [
    'PASS a (review, sonnet), tokens in 1, cache write 2, cache read 3, out 4, $0.1000', '     said: PASS',
    'FAIL b (review, sonnet: m-1), tokens in 1, cache write 2, cache read 3, out 4, $0.2000 | verdict PASS, expected CHANGES', '     said: PASS',
    '1/2 passed, $0.3000 as the CLI reports it',
  ].join('\n'));
});
