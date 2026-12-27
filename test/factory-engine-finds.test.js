// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The work the factory finds or makes by itself: failing checks and Dependabot alerts (engine-finds.ts), the parts of a large item
// (engine-split.ts), the weekly lessons (engine-lessons.ts), and what the jobs took (engine-report.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const { createGithub } = require(srcPaths.file('src/main/factory/github'));
const { reportGroups } = require(srcPaths.file('shared/src/factory-board-model'));

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const PILOT = { autopilot: true, autonomy: 'pr', autopilotConsentAt: '2026-12-01T00:00:00.000Z', concurrency: 1, dailyJobs: 9 };
const red = (...names) => ({ state: 'fail', commit: HEAD, failed: names.map((name) => ({ name, url: `https://x/${name}` })) });
const alert = (number, name = 'left-pad') => ({ number, name, manifest: 'package-lock.json', fixedIn: '1.3.1', severity: 'high', advisory: 'GHSA-aaaa-bbbb-cccc' });

function rig(rules, over = {}) {
  const h = createRig();
  h.enable({ ...PILOT, ...over, rules });
  h.deps.gitOps.remoteHead = async () => HEAD;
  const look = async (minutes = 31) => {
    h.clock.t += minutes * MINUTE;
    await h.settle();
  };
  const added = () =>
    h
      .names('planOps')
      .flatMap((call) => call[2])
      .filter(({ op }) => op === 'add_todo')
      .map(({ text }) => text);
  return { h, look, added };
}

test('failing checks of the base branch become one todo that is built, although that branch is red', async () => {
  const { h, look, added } = rig({ findRedCi: true, checkBase: true }, { folders: { '/repo': { checkCommand: 'npm test' } } });
  let checks = { state: 'pending', commit: HEAD, failed: [] };
  h.deps.github.commitChecks = async () => checks;
  await look();
  assert.deepEqual(added(), []);
  checks = { state: 'fail', commit: HEAD, failed: [...red('unit\n tests').failed, { name: 'app', url: 'javascript:x' }] };
  const { gate } = h.state;
  h.state.gate = (run) => (run.purpose === 'base' ? { report: { pass: false, exitCode: 1, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: '' }, log: 'red' } : gate(run));
  await look();
  assert.deepEqual(added(), [`Repair the checks that fail on main: unit tests, app. They fail at commit ${HEAD.slice(0, 7)}. https://x/unit\n tests`]);
  const [job] = h.store.listJobs(h.P);
  assert.equal(job.stage, 'pr-ready', 'it did not wait for the branch it repairs');
  checks = red('lint');
  await look();
  assert.equal(added().length, 1, 'the todo is still open');
  for (const state of ['none', 'pass']) {
    checks = { state, commit: HEAD, failed: [] };
    await look();
    checks = red('lint');
    await look();
    assert.equal(added().length, 1, `the todo is still open, after ${state}`);
  }
  h.items.delete(job.item.key);
  checks = { state: 'fail', commit: HEAD, failed: red('unit tests', 'app').failed };
  await look();
  assert.equal(added().length, 1, 'the same checks are not tried twice');
  checks = { state: 'pass', commit: HEAD, failed: [] };
  await look();
  await look();
  checks = { state: 'fail', commit: HEAD, failed: red('unit tests', 'app').failed };
  await look();
  assert.equal(added().length, 2, 'they passed in between: this is a new failure');
  h.cleanup();
});

test('each serious alert becomes a todo of its own, one at a time', async () => {
  const { h, look, added } = rig({ findDependabot: true });
  let alerts = [];
  h.deps.github.securityAlerts = async () => alerts;
  await look();
  alerts = [alert(1), alert(2, '@scope/pkg')];
  await look(5);
  assert.deepEqual(added(), [], 'every half hour');
  await look();
  assert.deepEqual(added(), ['Raise left-pad to 1.3.1 or newer in package-lock.json, for the high advisory GHSA-aaaa-bbbb-cccc. Change nothing else.']);
  await look();
  assert.equal(added().length, 1);
  h.items.delete(h.store.listJobs(h.P)[0].item.key);
  await look();
  assert.match(added()[1], /^Raise @scope\/pkg/);
  h.cleanup();
});

test('nothing is looked for with the rules off, the autopilot off, no folder, no repository or no branch; a refused todo is logged', async () => {
  const quiet = async (rules, over, change) => {
    const { h, look, added } = rig(rules, over);
    h.deps.github.commitChecks = async () => red('t');
    change?.(h);
    await look();
    assert.deepEqual(added(), []);
    h.cleanup();
  };
  await quiet({});
  await quiet({ findRedCi: true }, { autopilot: false, autonomy: 'assisted' });
  await quiet({ findRedCi: true }, {}, (h) => {
    h.deps.defaultFolder = () => null;
  });
  await quiet({ findRedCi: true }, {}, (h) => {
    h.state.repo = null;
  });
  await quiet({ findRedCi: true }, {}, (h) => {
    h.deps.gitOps.remoteHead = async () => null;
  });
  const { h, look } = rig({ findRedCi: true });
  h.deps.github.commitChecks = async () => red('t');
  h.deps.planOps = () => ({ error: 'the plan is locked' });
  await look();
  assert.ok(h.logs().some((line) => line.includes('the plan is locked')));
  h.cleanup();
});

/** Makes the intake of the first job leave these parts out. */
function leavesOut(h, rest) {
  const { intake } = h.deps.stages.impl;
  let first = true;
  h.deps.stages.impl.intake = async (job, opts) => {
    const result = await intake(job, opts);
    const mine = first || job.item.title.includes('the rest of');
    first = false;
    return mine ? { ...result, output: { ...result.output, rest } } : result;
  };
}

test('what an item is too large for goes to the todos, marked, and a part is not split again', async () => {
  const { h, added } = rig({ splitWork: true });
  leavesOut(h, ['The import\n page', ' ', 'b', 'c', 'd', 'e', 'f']);
  h.job();
  await h.settle();
  assert.deepEqual(
    added(),
    ['The import page', 'b', 'c', 'd', 'e'].map((part) => `${part} (the rest of: Item t1)`),
  );
  await h.settle();
  assert.equal(h.store.listJobs(h.P).filter((job) => job.stage === 'pr-ready').length, 6);
  assert.deepEqual(
    h.names('notifyProject').map((call) => call[2]),
    ['"Item t1" is more than one pull request: the 5 parts left out are in the todos.'],
  );
  h.cleanup();
});

test('the parts of an issue wait for a mark; nothing is split with the rule off, for a text nobody vouched for, or with nothing left out', async () => {
  const { h, added } = rig({ splitWork: true });
  leavesOut(h, ['The rest']);
  h.job({ item: h.item('issue:5') });
  await h.settle();
  assert.deepEqual([added().length, h.store.marks(h.P), h.store.listJobs(h.P).length], [1, [], 1]);
  assert.match(h.names('notifyProject')[0][2], /the part left out is in the todos, for you to mark\.$/);
  h.cleanup();
  for (const [rules, item, rest] of [
    [{}, {}, ['x']],
    [{ splitWork: true }, { provenance: { trusted: false } }, ['x']],
    [{ splitWork: true }, {}, []],
  ]) {
    const one = rig(rules);
    leavesOut(one.h, rest);
    one.h.job({ item: one.h.item('todo:t1', item) });
    await one.h.settle();
    assert.deepEqual(one.added(), []);
    one.h.cleanup();
  }
});

/** Jobs that ended with something to learn from, and the judge's answer. */
function lessonsRig(answer, rules = {}, count = 3) {
  const { h, look, added } = rig({ lessons: true, ...rules });
  const asked = [];
  h.deps.runAgent = async (projectId, spec) => {
    asked.push(spec);
    return answer(spec);
  };
  for (let seq = 1; seq <= count; seq += 1) {
    const { id } = h.job({ seq, stage: 'merged', round: 2, costUsd: seq === 1 ? 0 : 2, updatedAt: new Date(h.clock.t).toISOString() });
    h.deps.files.write(h.P, id, 'round-1/review-code.md', `VERDICT: CHANGES\nNo test for ${id}`);
    h.deps.files.write(h.P, id, 'round-2/review-code.md', 'VERDICT: PASS\nfine');
  }
  h.job({ seq: 9, stage: 'merged', updatedAt: new Date(h.clock.t).toISOString() });
  return { h, look, added, asked };
}

const says =
  (...lessons) =>
  async () => ({ ok: true, structured: { lessons }, costUsd: 0.5, error: null });

test('once a week the last jobs are read for lessons, which go to the todos unmarked', async () => {
  const good = { change: 'Say in AGENTS.md\n that every view has a test.', jobs: ['001-job', '002-job', '001-job'] };
  const { h, look, added, asked } = lessonsRig(says(good, { change: 'One job only', jobs: ['001-job', 'nope'] }, { change: ' ', jobs: ['001-job', '002-job'] }, { jobs: 'x' }));
  h.deps.files.write(h.P, '003-job', 'feedback-1.md', 'Use the helper');
  await look();
  await look();
  assert.equal(asked.length, 1);
  assert.ok(asked[0].prompt.includes('No test for 001-job') && asked[0].prompt.includes('Use the helper'));
  assert.ok(!asked[0].prompt.includes('fine') && !asked[0].prompt.includes('Job 009-job'), 'only what went wrong');
  assert.deepEqual(added(), ['Lesson: Say in AGENTS.md that every view has a test. (seen in: Item t1; Item t2)']);
  assert.deepEqual(h.store.marks(h.P), []);
  assert.match(h.names('notifyProject')[0][2], /^A lesson from the last jobs/);
  assert.equal(h.store.note(h.P, 'spent').usd, 0.5);
  await look(7 * 24 * 60);
  assert.equal(asked.length, 1, 'nothing new to read');
  h.cleanup();
});

test('a job that waits for a person teaches too: its question, its feedback, and nothing from a file that is gone', async () => {
  const { h, look, asked } = lessonsRig(says());
  const now = new Date(h.clock.t).toISOString();
  const { id } = h.job({ seq: 5, stage: 'pr-ready', updatedAt: now });
  h.deps.files.write(h.P, id, 'feedback-1.md', 'Rename it');
  h.job({ seq: 6, stage: 'needs-human', humanReason: 'gate', question: 'The checks still fail.', updatedAt: now });
  const read = h.deps.files.read;
  h.deps.files.read = (projectId, jobId, name) => (jobId === '001-job' ? null : read(projectId, jobId, name));
  await look();
  const [{ prompt }] = asked;
  assert.ok(prompt.includes('Rename it') && prompt.includes('Why it ended or stopped: The checks still fail.'));
  assert.ok(!prompt.includes('Job 001-job'));
  h.cleanup();
});

test('more lessons are told as many; none, a failed call or a damaged answer adds nothing', async () => {
  const both = { change: 'Do it', jobs: ['001-job', '002-job'] };
  const two = lessonsRig(says(both, both));
  await two.look();
  await two.look(1);
  assert.match(two.h.names('notifyProject')[0][2], /^2 lessons from/);
  two.h.cleanup();
  for (const [answer, log] of [[says()], [async () => ({ ok: true, structured: null, costUsd: 0, error: null })], [async () => ({ ok: false, structured: null, costUsd: 0.1, error: 'no login' }), 'no login'], [async () => ({ ok: false, structured: null, costUsd: 0, error: null }), 'It gave no answer.']]) {
    const { h, look, added } = lessonsRig(answer);
    await look();
    await look(1);
    assert.deepEqual(added(), []);
    assert.equal(
      h.logs().some((line) => line.includes(log ?? 'lessons of')),
      log !== undefined,
    );
    h.cleanup();
  }
});

test('no lessons are looked for with the rule off, too few jobs, no folder, or a day at its cap; Stop all ends a look that runs', async () => {
  const quiet = async (rules, count, change) => {
    const { h, look, asked } = lessonsRig(says(), rules, count);
    change?.(h);
    await look();
    assert.equal(asked.length, 0);
    h.cleanup();
  };
  await quiet({ lessons: false });
  await quiet({}, 2);
  await quiet({}, 3, (h) => {
    h.deps.defaultFolder = () => null;
  });
  await quiet({ dayBudgetUsd: 1 }, 3, (h) => {
    const day = new Date(h.clock.t + 31 * MINUTE);
    h.store.saveNote(h.P, 'spent', { day: `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`, usd: 1 });
  });
  await quiet({}, 3, (h) => {
    h.state.quota = () => ({ sessionPercent: 99, weekPercent: 1, resetsAt: null, pausedBy: 'quota' });
  });
  let killed = 0;
  const { h, look } = lessonsRig(
    (spec) =>
      new Promise((resolve) => {
        spec.onKill(() => {
          killed += 1;
          resolve({ ok: false, structured: null, costUsd: 0, error: 'Cancelled.' });
        });
      }),
  );
  await look();
  h.engine.stopAll(h.P);
  assert.equal(killed, 1);
  await h.settle();
  h.cleanup();
});

test('the report has what the jobs of the last 30 days took; a cost nobody measured is left out', async () => {
  const { h } = lessonsRig(says(), { lessons: false });
  h.job({ seq: 5, stage: 'merged', round: 9, updatedAt: new Date(h.clock.t - 31 * DAY).toISOString() });
  h.store.addEvent(h.P, '001-job', 'human', { op: 'feedback' });
  const { report } = h.engine.state(h.P);
  assert.deepEqual(report.measures, { jobs: 4, rounds: report.measures.rounds, interventions: 0.25, costUsd: 2 });
  assert.deepEqual(
    reportGroups(report, [])
      .at(-1)
      .rows.map(({ title, note }) => `${title}: ${note}`)
      .filter((_, i) => i !== 1),
    ['Jobs that ended: 4', 'Times you stepped in, for each: 0.3', 'Cost of each: $2.00'],
  );
  assert.ok(
    !reportGroups({ ...report, measures: { jobs: 1, rounds: 1, interventions: 0 } }, [])
      .at(-1)
      .rows.some(({ title }) => title === 'Cost of each'),
  );
  h.cleanup();
});

test('the report says the last way a job went on by itself, also one it has no words for', async () => {
  const { h } = lessonsRig(says(), { lessons: false });
  const told = () => h.engine.state(h.P).report.recovered.map(({ jobId, why }) => [jobId, why]);
  h.store.addEvent(h.P, '001-job', 'recovered', { move: 'retry', why: 'it timed out' });
  assert.deepEqual(told(), [['001-job', 'Ran the stage again: it timed out']]);
  h.store.addEvent(h.P, '001-job', 'recovered', { move: 'nap', why: 'tired' });
  assert.deepEqual(told(), [['001-job', 'nap: tired']]);
  h.cleanup();
});

test('the alerts of a repository: the serious ones with a fix, in the form such names have, the oldest first', async () => {
  const row = (number, over = {}) => ({
    number,
    dependency: { package: { name: over.name ?? 'a' }, manifest_path: 'package-lock.json' },
    security_advisory: { ghsa_id: 'GHSA-aaaa-bbbb-cccc', severity: over.severity ?? 'critical' },
    security_vulnerability: { first_patched_version: over.fixed === null ? null : { identifier: '2.0.0' } },
  });
  const asked = [];
  const github = createGithub(async (args) => {
    asked.push(args);
    return { code: 0, stderr: '', stdout: JSON.stringify([row(9), row(3), row(4, { fixed: null }), row(5, { name: 'a; rm' }), row(6, { severity: 'low' })]) };
  });
  assert.deepEqual(
    (await github.securityAlerts('o/r')).map(({ number }) => number),
    [3, 9],
  );
  assert.match(asked[0][1], /^repos\/o\/r\/dependabot\/alerts\?state=open&severity=high,critical/);
});
