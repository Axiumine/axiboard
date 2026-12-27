// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a person does to the factory engine (src/main/factory/engine-actions.ts and autopilot.ts): queueing work,
// answering and redirecting jobs, the consents, and the autopilot that queues work by itself.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const CONSENT_AT = '2026-12-01T00:00:00.000Z';

test('enqueue makes one job per work item, in the folder and level it is asked for', async () => {
  const h = createRig();
  h.enable({ folders: { '/repo': { checkCommand: 'x', setupCommand: '', baseBranch: 'develop', protectedPaths: [], commitStyle: 'free' }, '/other': { checkCommand: 'x', setupCommand: '', baseBranch: 'trunk', protectedPaths: [], commitStyle: 'free' } } });
  h.item('todo:a');
  h.item('plan:b', { folder: '/other', title: 'Add CSV export!' });
  const result = await h.engine.enqueue(h.P, ['todo:a', 'plan:b', 'todo:a'], { level: 'spec' });
  assert.deepEqual(result, { ok: true, jobs: ['001-item-a', '002-add-csv-export'] });
  const [first, second] = [h.get('001-item-a'), h.get('002-add-csv-export')];
  assert.deepEqual([first.folder, first.baseBranch, first.level, first.roundLimit], ['/repo', 'develop', 'spec', 3]);
  assert.deepEqual([second.folder, second.baseBranch, second.round, second.costUsd], ['/other', 'trunk', 0, 0]);
  assert.deepEqual(h.events('001-item-a').slice(0, 1), ['queued']);
  assert.ok(h.names('emit').length > 0);
  await h.settle();
  h.cleanup();
});

test('enqueue skips a work item that has an open job, and queues one whose job is finished', async () => {
  const h = createRig();
  h.enable();
  h.item('todo:a');
  h.job({ item: h.item('todo:open'), stage: 'build', round: 1, worktree: '/w', branch: 'b' });
  h.job({ item: h.item('todo:done'), stage: 'rejected' });
  const result = await h.engine.enqueue(h.P, ['todo:open', 'todo:done', 'todo:a']);
  assert.deepEqual(result, { ok: true, jobs: ['003-item-done', '004-item-a'] });
  h.cleanup();
});

test('enqueue refuses without consent, without an item, without a folder, and tells what a failed source said', async () => {
  const off = createRig();
  assert.deepEqual(await off.engine.enqueue(off.P, ['todo:a']), { error: 'The factory is not enabled for this project.' });
  off.cleanup();

  const h = createRig();
  h.enable();
  h.item('todo:a');
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a'], { level: 'merge' }), {
    error: 'Merging alone needs your typed consent in the Factory settings.',
  });
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:missing']), { error: 'There is no work item todo:missing.' });
  h.deps.sources.get = async () => {
    throw new Error('gh is down');
  };
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a']), { error: 'gh is down' });
  h.deps.sources.get = async () => {
    throw 'plain text';
  };
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a']), { error: 'plain text' });
  assert.equal(h.engine.state(h.P).jobs.length, 0);
  h.cleanup();

  const noFolder = createRig({ defaultFolder: () => null });
  noFolder.enable();
  noFolder.item('todo:a');
  assert.deepEqual(await noFolder.engine.enqueue(noFolder.P, ['todo:a']), { error: 'No folder is set for todo:a.' });
  noFolder.cleanup();

  const merging = createRig();
  merging.enable({ level: 'merge', mergeConsentAt: CONSENT_AT });
  merging.item('todo:a');
  assert.deepEqual(await merging.engine.enqueue(merging.P, ['todo:a']), { ok: true, jobs: ['001-item-a'] });
  assert.equal(merging.get('001-item-a').level, 'merge');
  await merging.settle();
  merging.cleanup();
});

test('an answer goes to a file, to the issue and to the intake again; a second answer has its own file', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = async () => {
    throw new Error('stop at intake');
  };
  h.job({ stage: 'needs-info', question: 'Which page?', item: h.item('issue:5') });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'answer', text: '  The home page.  ' }), { ok: true });
  assert.equal(h.deps.files.read(h.P, '001-job', 'answer-1.md'), 'The home page.\n');
  assert.deepEqual(h.names('commentIssue'), [['commentIssue', 'o/r', 5, 'The home page.']]);
  assert.equal(h.get('001-job').question, undefined);
  await h.settle();
  h.deps.store.saveJob({ ...h.get('001-job'), stage: 'needs-info', question: 'Again?' });
  await h.engine.act(h.P, '001-job', { op: 'answer', text: 'Second.' });
  assert.equal(h.deps.files.read(h.P, '001-job', 'answer-2.md'), 'Second.\n');
  await h.settle();
  h.cleanup();
});

test('an answer is not posted when it is not on an issue, has no repository, or names an assistant', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = async () => {
    throw new Error('stop');
  };
  h.job({ seq: 1, stage: 'needs-info', question: 'q', item: h.item('todo:a') });
  h.job({ seq: 2, stage: 'needs-info', question: 'q', item: h.item('issue:6') });
  await h.engine.act(h.P, '001-job', { op: 'answer', text: 'fine' });
  await h.engine.act(h.P, '002-job', { op: 'answer', text: 'ask Claude' });
  assert.deepEqual(h.names('commentIssue'), []);
  await h.settle();
  h.cleanup();

  const local = createRig();
  local.state.repo = null;
  local.enable();
  local.deps.stages.impl.intake = async () => {
    throw new Error('stop');
  };
  local.job({ stage: 'needs-info', question: 'q', item: local.item('issue:6') });
  await local.engine.act(local.P, '001-job', { op: 'answer', text: 'fine' });
  assert.deepEqual(local.names('commentIssue'), []);
  await local.settle();
  local.cleanup();
});

test('feedback on a ready pull request builds again in a new round, with its own file', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.build = async () => {
    throw new Error('stop at build');
  };
  h.job({ stage: 'pr-ready', round: 2, roundLimit: 3, worktree: '/wt', branch: 'job/001-job', pr: { number: 7, url: 'u' } });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'feedback', text: 'Rename the flag.' }), { ok: true });
  assert.equal(h.deps.files.read(h.P, '001-job', 'feedback-1.md'), 'Rename the flag.\n');
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.round, job.roundLimit], ['build', 3, 5]);
  await h.settle();
  h.cleanup();
});

test('a refused action, an unknown job and a failure while acting come back as errors', async () => {
  const h = createRig();
  h.enable();
  h.job({ stage: 'pr-ready', round: 1, worktree: '/wt', branch: 'job/001-job' });
  assert.deepEqual(await h.engine.act(h.P, 'nope', { op: 'stop' }), { error: 'There is no such job.' });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'answer', text: 'x' }), { error: 'There is no question to answer in pr-ready.' });
  h.deps.files.write = () => {
    throw new Error('disk full');
  };
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'feedback', text: 'x' }), { error: 'disk full' });
  assert.equal(h.stage('001-job'), 'pr-ready', 'a job whose words could not be saved stays as it was');
  h.cleanup();

  const failing = createRig();
  failing.enable();
  failing.job({ stage: 'needs-human', humanReason: 'gate', question: 'q', round: 1, worktree: '/wt', branch: 'job/001-job' });
  const save = failing.deps.store.saveJob.bind(failing.deps.store);
  failing.deps.store.saveJob = () => {
    throw new Error('database is locked');
  };
  assert.deepEqual(await failing.engine.act(failing.P, '001-job', { op: 'feedback', text: 'x' }), { error: 'database is locked' });
  failing.deps.store.saveJob = save;
  assert.deepEqual(failing.deps.files.list(failing.P, '001-job'), [], 'an action that was not made writes nothing');
  failing.cleanup();
});

test('feedback is refused for a job that was never built, and a stale action writes and posts nothing', async () => {
  const h = createRig();
  h.enable();
  h.job({ seq: 1, stage: 'needs-human', humanReason: 'dependency', question: 'q' });
  h.job({ seq: 2, stage: 'needs-info', question: 'q', item: h.item('issue:9') });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'feedback', text: 'x' }), { error: 'Nothing was built yet: use Retry or Reject.' });
  assert.equal(h.stage('001-job'), 'needs-human');
  assert.deepEqual(h.deps.files.list(h.P, '001-job'), []);
  assert.deepEqual(await h.engine.act(h.P, '002-job', { op: 'feedback', text: 'x' }), { error: 'Feedback does not fit a job in needs-info.' });
  assert.deepEqual(await h.engine.act(h.P, '002-job', { op: 'stop' }), { ok: true });
  assert.deepEqual(await h.engine.act(h.P, '002-job', { op: 'answer', text: 'late answer' }), { error: 'There is no question to answer in stopped.' });
  assert.deepEqual(h.deps.files.list(h.P, '002-job'), [], 'the stale answer is not written');
  assert.deepEqual(h.names('commentIssue'), [], 'and not posted');
  h.cleanup();
});

test('the move is made before the words are written: a job being answered already left needs-info when the file appears', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = async () => {
    throw new Error('stop at intake');
  };
  h.job({ stage: 'needs-info', question: 'q' });
  const write = h.deps.files.write;
  const seen = [];
  h.deps.files.write = (...args) => {
    seen.push(h.stage('001-job'));
    write(...args);
  };
  await h.engine.act(h.P, '001-job', { op: 'answer', text: 'a' });
  assert.deepEqual(seen, ['intake']);
  await h.settle();
  h.cleanup();
});

test('the reason a person gives when rejecting stays on the job and in a file of it; no reason leaves none', async () => {
  const h = createRig();
  h.enable();
  h.job({ seq: 1, stage: 'pr-ready', worktree: '/wt/a', branch: 'job/001-job' });
  h.job({ seq: 2, stage: 'pr-ready', worktree: '/wt/b', branch: 'job/002-job' });
  await h.engine.act(h.P, '001-job', { op: 'reject', reason: '  Not needed: out of scope  ' });
  await h.engine.act(h.P, '002-job', { op: 'reject', reason: '   ' });
  assert.equal(h.get('001-job').question, 'Not needed: out of scope');
  assert.equal(h.deps.files.read(h.P, '001-job', 'reject-1.md'), 'Not needed: out of scope\n');
  assert.equal(h.get('002-job').question, undefined);
  assert.equal(h.deps.files.read(h.P, '002-job', 'reject-1.md'), null);
  await h.settle();
  h.cleanup();
});

test('rejecting a job removes its worktree and its branch and tells nobody; stopping keeps them and can be undone', async () => {
  const h = createRig();
  h.enable();
  h.job({ seq: 1, stage: 'needs-human', humanReason: 'blocked', question: 'q', worktree: '/wt/a', branch: 'job/001-job' });
  h.job({ seq: 2, stage: 'needs-info', question: 'q' });
  h.job({ seq: 3, stage: 'pr-ready', worktree: '/wt/c', branch: 'job/003-job' });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'reject', reason: 'no' }), { ok: true });
  assert.deepEqual(await h.engine.act(h.P, '002-job', { op: 'reject', reason: 'no' }), { ok: true });
  assert.deepEqual(await h.engine.act(h.P, '003-job', { op: 'stop' }), { ok: true });
  assert.deepEqual(h.names('removeWorktree'), [['removeWorktree', '/repo', '/wt/a', { deleteBranch: 'job/001-job' }]]);
  assert.equal(h.stage('001-job'), 'rejected');
  assert.equal(h.get('001-job').worktree, undefined);
  assert.deepEqual(h.notices(), []);
  const stopped = h.get('003-job');
  assert.equal(stopped.stage, 'stopped');
  assert.equal(stopped.resumeStage, 'pr-ready');
  assert.equal(stopped.worktree, '/wt/c');
  await h.engine.act(h.P, '003-job', { op: 'retry' });
  assert.equal(h.stage('003-job'), 'pr-ready');
  await h.settle();
  h.cleanup();
});

test('a stopped job can be thrown away: its pull request is closed, its worktree and its branch go', async () => {
  const h = createRig();
  h.enable();
  h.job({ seq: 1, stage: 'stopped', resumeStage: 'pr-ready', pr: { number: 7, url: 'u' }, worktree: '/wt/a', branch: 'job/001-job' });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'reject', reason: 'not needed' }), { ok: true });
  assert.equal(h.stage('001-job'), 'rejected');
  assert.equal(h.get('001-job').worktree, undefined);
  assert.equal(h.get('001-job').question, 'not needed');
  assert.equal(h.names('closePr').length, 1);
  assert.deepEqual(h.names('removeWorktree'), [['removeWorktree', '/repo', '/wt/a', { deleteBranch: 'job/001-job' }]]);
  h.cleanup();
});

test('stop then retry brings back the question and the reason the job waited with', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.spec = async () => {
    throw new Error('stop at spec');
  };
  h.job({ seq: 1, stage: 'needs-human', humanReason: 'spec-review', question: 'Review the spec.', round: 1 });
  h.job({ seq: 2, stage: 'needs-info', question: 'Which page?' });
  for (const id of ['001-job', '002-job']) assert.deepEqual(await h.engine.act(h.P, id, { op: 'stop' }), { ok: true });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'retry' }), { ok: true });
  const first = h.get('001-job');
  assert.deepEqual([first.stage, first.humanReason, first.question], ['needs-human', 'spec-review', 'Review the spec.']);
  assert.deepEqual(h.notices(), ['needs-human|Needs your decision: Review the spec.']);
  await h.engine.act(h.P, '002-job', { op: 'retry' });
  assert.deepEqual([h.stage('002-job'), h.get('002-job').question], ['needs-info', 'Which page?']);
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'approve-spec' }), { ok: true });
  await h.settle();
  h.cleanup();
});
