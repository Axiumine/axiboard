// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Fixes of the review of the software factory's engine (specs/2026-12-18-software-factory-review.md): the slot a person's
// move takes, a stopped job that waited, feedback at the spec review, and the breaker.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { createRig } = require('../testing/factory-engine-rig');

const TREE = { worktree: '/wt/job', branch: 'job/001-job' };

/** A promise that ends when `release()` is called, and a way to know that its holder started. */
function latch(rig) {
  const { promise, release } = rig.gate();
  const entered = rig.gate();
  return { promise, release, entered: entered.promise, enter: entered.release };
}

test('1: a retry does not start a second step while the project already runs as many as its concurrency', async () => {
  const h = createRig();
  h.enable({ concurrency: 1 });
  const hold = latch(h);
  let running = 0;
  let peak = 0;
  h.deps.stages.impl.build = async (job, input) => {
    running += 1;
    peak = Math.max(peak, running);
    if (job.id === '002-job') { hold.enter(); await hold.promise; }
    running -= 1;
    return { outcome: { stage: 'build', status: 'READY' }, output: { status: 'READY' }, costUsd: 0, sessionId: input.sessionId };
  };
  h.job({ seq: 1, stage: 'needs-human', humanReason: 'error', question: 'x', resumeStage: 'build', round: 1, ...TREE });
  h.job({ seq: 2, stage: 'build', round: 1, worktree: '/wt/job2', branch: 'job/002-job' });
  await h.engine.tick();
  await hold.entered;
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'retry' }), { ok: true });
  await h.engine.tick();
  assert.deepEqual(h.names('stage:build').map((call) => call[1]), ['002-job'], 'the retried job waits for the slot');
  hold.release();
  await h.settle();
  assert.equal(peak, 1);
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.stage('002-job'), 'pr-ready');
  h.cleanup();
});

const CONSENT_AT = '2026-12-01T00:00:00.000Z';
const CUT_DIFF = 'diff --git a/x b/x\n[diff cut at 409600 bytes]\n';
const APPROVING = { stage: 'approve', round: 1, ...TREE };

test('5: a stopped job that waited in the queue waits again after a retry, and keeps the stage it was held for', async () => {
  const h = createRig();
  h.enable();
  h.item('todo:t1');
  h.job({ seq: 1, stage: 'build', round: 1, worktree: '/wt/p', branch: 'job/001-job', item: h.item('todo:t1') });
  h.job({ seq: 2, stage: 'queued', resumeStage: 'spec', parentJobId: '001-job', dependsOn: ['todo:t1'] });
  assert.deepEqual(await h.engine.act(h.P, '002-job', { op: 'stop' }), { ok: true });
  assert.equal(h.get('002-job').resumeStage, 'spec', 'the stage it was held for, not the queue');
  assert.deepEqual(await h.engine.act(h.P, '002-job', { op: 'retry' }), { ok: true });
  assert.equal(h.stage('002-job'), 'queued');
  assert.equal(h.get('002-job').resumeStage, 'spec');
  assert.equal(h.get('002-job').parentJobId, '001-job');
  await h.engine.tick();
  assert.equal(h.stage('002-job'), 'queued', 'the parent has no pull request yet: no new intake, no spec');
  assert.deepEqual(h.names('stage:intake'), []);
  // A parent that was stopped meanwhile does not hold the job: the step finds it and hands the job to a person.
  await h.engine.act(h.P, '002-job', { op: 'stop' });
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  await h.engine.act(h.P, '002-job', { op: 'retry' });
  assert.equal(h.stage('002-job'), 'spec');
  h.cleanup();
});

test('5: a stopped job with nothing to wait for goes straight back to its stage, and a stopped new job to the queue', async () => {
  const h = createRig();
  h.enable();
  const block = latch(h);
  h.deps.stages.impl.build = async (job, input) => { block.enter(); await block.promise; return { outcome: { stage: 'build', status: 'READY' }, output: { status: 'READY' }, costUsd: 0, sessionId: input.sessionId }; };
  h.job({ seq: 1, stage: 'queued', resumeStage: 'build', round: 1, ...TREE });
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  await h.engine.act(h.P, '001-job', { op: 'retry' });
  assert.equal(h.stage('001-job'), 'build', 'no other job changes its paths, no parent: it builds');
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  h.job({ seq: 2, stage: 'queued' });
  await h.engine.act(h.P, '002-job', { op: 'stop' });
  assert.equal(h.get('002-job').resumeStage, 'queued');
  await h.engine.act(h.P, '002-job', { op: 'retry' });
  assert.equal(h.stage('002-job'), 'queued');
  assert.equal(h.get('002-job').resumeStage, undefined, 'a new job is a new job: intake');
  // A stopped job that is brought back to a stage that is not its spec or its build is not held.
  h.job({ seq: 3, stage: 'review', round: 1, ...TREE });
  await h.engine.act(h.P, '003-job', { op: 'stop' });
  await h.engine.act(h.P, '003-job', { op: 'retry' });
  assert.equal(h.stage('003-job'), 'review');
  block.release();
  h.cleanup();
});

test('6: consent taken back while the approver runs: the job goes to a pull request, and no merge happens', async () => {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: CONSENT_AT });
  const hold = latch(h);
  h.deps.stages.impl.approve = async () => {
    hold.enter();
    await hold.promise;
    return { outcome: { stage: 'approve', decision: 'APPROVE' }, output: { decision: 'APPROVE' }, costUsd: 0 };
  };
  h.job({ ...APPROVING, level: 'merge', pr: { number: 7, url: 'u' } });
  await h.engine.tick();
  await hold.entered;
  assert.deepEqual(h.engine.revoke(h.P, 'merge'), { ok: true });
  hold.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.get('001-job').level, 'pr');
  assert.deepEqual(h.names('mergePr'), []);
  h.cleanup();
});

test('6: a job at level merge with no consent behind it is approved at a pull request', async () => {
  const h = createRig();
  h.enable({ level: 'pr' });
  h.job({ ...APPROVING, level: 'merge', pr: { number: 7, url: 'u' } });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.deepEqual(h.names('mergePr'), []);
  h.cleanup();
});

test('6 and 17: a job that waits to merge when the consent is taken back goes to a pull request and is not merged', async () => {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: CONSENT_AT, paused: true });
  h.job({ stage: 'merging', level: 'merge', round: 1, ...TREE, pr: { number: 7, url: 'u' } });
  h.engine.revoke(h.P, 'merge');
  assert.equal(h.get('001-job').level, 'pr', 'a job that is merging loses the level too');
  h.engine.pause(h.P, false);
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'pr-ready');
  assert.match(job.question, /no longer allowed/);
  assert.deepEqual(h.names('mergePr'), []);
  assert.deepEqual(h.names('runGate'), []);
  assert.deepEqual(h.names('markReady').length, 1, 'the pull request is made ready for the person');
  h.cleanup();
});

test('17: a merge step in flight when the consent is taken back is stopped, and the next one leaves the merge to the person', async () => {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: CONSENT_AT });
  const hold = latch(h);
  const view = { number: 7, url: 'u', state: 'OPEN', isDraft: true, headRefOid: h.HEAD, baseRefName: 'main' };
  let looks = 0;
  h.deps.github.prView = async () => {
    // The first look is the tick's own check of the pull request; the second is the step's.
    looks += 1;
    if (looks === 2) { hold.enter(); await hold.promise; }
    return view;
  };
  h.job({ stage: 'merging', level: 'merge', round: 1, ...TREE, pr: { number: 7, url: 'u' } });
  await h.engine.tick();
  await hold.entered;
  h.engine.revoke(h.P, 'merge');
  hold.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.deepEqual(h.names('mergePr'), []);
  h.cleanup();
});

test('17: a merge is left to the person when GitHub no longer allows merging alone, and a pull request merged meanwhile is just finished', async () => {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: CONSENT_AT });
  h.state.preflight = () => ({ ok: true, local: false, maxLevel: 'pr', repo: 'o/r', items: [] });
  h.job({ stage: 'merging', level: 'merge', round: 1, ...TREE, pr: { number: 7, url: 'u' } });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.deepEqual(h.names('mergePr'), []);
  h.cleanup();
});

test('17: taking a consent back, or giving one, makes the next job read the preflight again', async () => {
  const run = async (between) => {
    const h = createRig();
    h.enable();
    h.job({ seq: 1, stage: 'spec' });
    await h.settle();
    const before = h.names('preflight').length;
    between(h);
    h.job({ seq: 2, stage: 'spec' });
    await h.settle();
    const after = h.names('preflight').length;
    h.cleanup();
    return [before, after];
  };
  assert.deepEqual(await run(() => undefined), [1, 1], 'a preflight is kept for 10 minutes');
  assert.deepEqual(await run((h) => h.engine.revoke(h.P, 'unprotected')), [1, 2]);
  assert.deepEqual(await run((h) => h.engine.consent(h.P, 'unprotected', 'Proj')), [1, 2]);
});

test('9: what a person says at the review of the spec writes the spec again and asks for approval again, and the build does not start', async () => {
  const h = createRig();
  h.enable({ level: 'spec' });
  h.job({ stage: 'spec', level: 'spec', ...TREE });
  await h.settle();
  assert.equal(h.stage('001-job'), 'needs-human');
  assert.equal(h.get('001-job').humanReason, 'spec-review');
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'feedback', text: 'also handle archived phases' }), { ok: true });
  assert.equal(h.stage('001-job'), 'spec');
  assert.equal(h.get('001-job').round, 0);
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.humanReason, job.round], ['needs-human', 'spec-review', 0]);
  assert.equal(h.names('stage:spec').length, 2);
  assert.deepEqual(h.names('stage:build'), []);
  assert.equal(h.deps.files.read(h.P, '001-job', 'feedback-1.md'), 'also handle archived phases\n');
  // The approval of the revised spec starts the build, in the first round.
  await h.engine.act(h.P, '001-job', { op: 'approve-spec' });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.get('001-job').round, 1);
  h.cleanup();
});

test('24: feedback is refused for a job that never reached a build, and allowed from its first round or at the spec review', async () => {
  const h = createRig();
  h.enable();
  h.job({ seq: 1, stage: 'needs-human', humanReason: 'error', resumeStage: 'spec', question: 'The spec failed', round: 0, ...TREE });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'feedback', text: 'x' }), { error: 'Nothing was built yet: use Retry or Reject.' });
  assert.equal(h.stage('001-job'), 'needs-human');
  assert.deepEqual(h.deps.files.list(h.P, '001-job'), []);
  h.job({ seq: 2, stage: 'needs-human', humanReason: 'spec-review', question: 'q', round: 0, ...TREE });
  assert.deepEqual(await h.engine.act(h.P, '002-job', { op: 'feedback', text: 'x' }), { ok: true });
  h.job({ seq: 3, stage: 'needs-human', humanReason: 'gate', question: 'q', round: 1, ...TREE });
  assert.deepEqual(await h.engine.act(h.P, '003-job', { op: 'feedback', text: 'x' }), { ok: true });
  h.job({ seq: 4, stage: 'needs-human', humanReason: 'gate', question: 'q', round: 1 });
  assert.equal((await h.engine.act(h.P, '004-job', { op: 'feedback', text: 'x' })).error, 'Nothing was built yet: use Retry or Reject.', 'no worktree');
  h.cleanup();
});

test('14: a tag, a branch or the base moved on the remote to a commit of the job branch stops the job; other moves do not', async () => {
  const cases = [
    [{ 'refs/heads/main': 'r1', 'refs/tags/v9.9.9': 'r5' }, true, ['refs/tags/v9.9.9']],
    [{ 'refs/heads/main': 'r1', 'refs/heads/release': 'r6' }, true, ['refs/heads/release']],
    [{ 'refs/heads/main': 'r1', 'refs/tags/v1': 'r7' }, false, ['refs/tags/v1']],
    [{ 'refs/heads/main': 'r1', 'refs/heads/job/001-job': 'r8' }, false, null],
    [{ 'refs/heads/main': 'r1' }, false, null],
    [{}, false, null],
  ];
  for (const [after, stops, fetched] of cases) {
    const h = createRig();
    h.enable();
    const snapshots = [{ 'refs/heads/main': 'r1' }, after];
    h.deps.gitOps.remoteRefs = async () => snapshots.shift();
    h.deps.gitOps.isAncestor = async () => stops;
    h.job({ stage: 'build', round: 1, ...TREE });
    await h.settle();
    assert.equal(h.get('001-job').humanReason === 'safety', stops, JSON.stringify(after));
    assert.deepEqual(h.names('fetch').map((call) => call[2]).filter((refs) => refs[0].startsWith('refs/')), fetched === null ? [] : [fetched]);
    h.cleanup();
  }
});

test('16: a job whose diff was cut never merges alone: it goes to a pull request with a note; a whole diff merges', async () => {
  for (const [diff, stage, level] of [[CUT_DIFF, 'pr-ready', 'merge'], ['diff --git a/x b/x\n', 'merged', 'merge']]) {
    const h = createRig();
    h.enable({ level: 'merge', mergeConsentAt: CONSENT_AT });
    h.deps.files.write(h.P, '001-job', 'round-1/diff.patch', diff);
    h.job({ ...APPROVING, level: 'merge', pr: { number: 7, url: 'u' }, gate: 'PASS' });
    h.deps.github.prView = async () => (h.names('mergePr').length > 0
      ? { number: 7, state: 'MERGED' }
      : { number: 7, url: 'u', state: 'OPEN', isDraft: false, headRefOid: h.HEAD, baseRefName: 'main' });
    await h.settle();
    const job = h.get('001-job');
    assert.equal(job.stage, stage, diff);
    assert.equal(job.level, level);
    if (stage === 'pr-ready') {
      assert.match(job.question, /diff the reviewers read was cut/);
      assert.deepEqual(h.names('mergePr'), []);
    }
    h.cleanup();
  }
  // A cut diff at level pr is just a ready pull request, with no note of its own.
  const plain = createRig();
  plain.enable();
  plain.deps.files.write(plain.P, '001-job', 'round-1/diff.patch', CUT_DIFF);
  plain.job({ ...APPROVING, level: 'pr' });
  await plain.settle();
  assert.equal(plain.stage('001-job'), 'pr-ready');
  assert.equal(plain.get('001-job').question, undefined);
  plain.cleanup();
});

test('19: a request that names the level merge needs 10 merged jobs, like the settings; a project that earned it may', async () => {
  const h = createRig();
  h.enable({ level: 'pr', mergeConsentAt: CONSENT_AT });
  h.item('todo:a');
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a'], { level: 'merge' }), {
    error: "This project's autonomy stops at the pull request: raise it first.",
  });
  h.enable({ level: 'merge', mergeConsentAt: CONSENT_AT });
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a'], { level: 'merge' }), { error: 'Wait for 10 merged jobs before merging alone.' });
  assert.deepEqual(h.engine.state(h.P).jobs, []);
  for (let seq = 1; seq <= 10; seq += 1) h.job({ seq, stage: 'merged' });
  const queued = await h.engine.enqueue(h.P, ['todo:a'], { level: 'merge' });
  assert.equal(queued.ok, true);
  assert.equal(h.get(queued.jobs[0]).level, 'merge');
  h.cleanup();
});

test('20: the answer to an issue is posted as a short excerpt without paths; one that cannot be posted is said in the events and the log', async () => {
  const h = createRig();
  h.enable();
  h.job({ seq: 1, stage: 'needs-info', question: 'Which page?', item: h.item('issue:5') });
  const long = `See /Users/me/secret/notes.txt please. ${'xx '.repeat(200)}`;
  await h.engine.act(h.P, '001-job', { op: 'answer', text: long });
  const [post] = h.names('commentIssue');
  assert.ok(!post[3].includes('/Users/me'));
  assert.match(post[3], /^See \[path\] please\. (xx )+xx…$/);
  assert.ok(post[3].length <= 300);
  h.job({ seq: 2, stage: 'needs-info', question: 'Which page?', item: h.item('issue:6') });
  await h.engine.act(h.P, '002-job', { op: 'answer', text: 'Written by Claude' });
  assert.equal(h.names('commentIssue').length, 1, 'nothing is posted');
  assert.ok(h.events('002-job').includes('answer-not-posted'));
  assert.match(h.logs().at(-1), /the answer for 002-job was not posted on issue 6/);
  h.cleanup();
});

test('22: a stopped job that waits for a person again is not a new failed job', async () => {
  const h = createRig();
  h.enable();
  for (let seq = 1; seq <= 3; seq += 1) h.job({ seq, stage: 'needs-human', humanReason: 'gate', question: 'q', round: 1, ...TREE });
  for (let seq = 1; seq <= 3; seq += 1) await h.engine.act(h.P, `00${seq}-job`, { op: 'stop' });
  assert.deepEqual(h.engine.state(h.P).jobs.map((job) => job.stage), ['stopped', 'stopped', 'stopped']);
  for (let seq = 1; seq <= 3; seq += 1) await h.engine.act(h.P, `00${seq}-job`, { op: 'retry' });
  const settings = h.engine.state(h.P).settings;
  assert.deepEqual(h.engine.state(h.P).jobs.map((job) => job.stage), ['needs-human', 'needs-human', 'needs-human']);
  assert.equal(settings.failedInARow ?? 0, 0);
  assert.notEqual(settings.paused, true);
  assert.deepEqual(h.names('notify').filter((call) => call[3] === 'paused'), []);
  h.cleanup();
});

test('a step reads the job as the store has it now, and keeps the one it has when the store has none', () => {
  const { currentJob } = require(paths.file('src/main/factory/engine-core.ts'));
  const job = { projectId: 'p1', id: '001-job', level: 'merge' };
  const stored = { ...job, level: 'pr' };
  assert.equal(currentJob({ deps: { store: { getJob: () => stored } } }, job), stored);
  assert.equal(currentJob({ deps: { store: { getJob: () => null } } }, job), job);
});
