// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of factory-stages.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SUMMARY, setup, ok, BUILD, makeJob, defaultFactorySettings, REVIEW, REVIEW_SCHEMA, failed, rejection, APPROVE, SPEC, roots, defaultFolderSettings } = require('./helpers/factory-stages-world');
const CHANGES = { verdict: 'CHANGES', summary: SUMMARY, findings: [{ where: 'a.ts:1', problem: 'bad', fix: 'fix' }], notes: [] };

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
  const answers = (spec) => {
    spec.onKill(() => kills.push(spec.model));
    return ok(REVIEW);
  };
  const { stages } = setup({ answers });
  let killAll = null;
  await stages.review(makeJob({ reviewers: { code: 'sonnet', ux: 'sonnet', ui: 'haiku' } }), {
    onKill: (kill) => {
      killAll = kill;
    },
  });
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
  const answers = (spec) => {
    spec.onKill(() => killed.push(spec.model));
    return ok(REVIEW);
  };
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
