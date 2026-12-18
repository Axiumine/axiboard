// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a person does to the factory engine (src/main/factory/engine-actions.ts and autopilot.ts): queueing work,
// answering and redirecting jobs, the consents, the settings, and the autopilot that queues work by itself.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const CONSENT_AT = '2026-12-01T00:00:00.000Z';
const tick = () => new Promise(resolve => setImmediate(resolve));
const keys = (h) => h.engine.state(h.P).jobs.map(j => j.item.key);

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
  h.deps.sources.get = async () => { throw new Error('gh is down'); };
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a']), { error: 'gh is down' });
  h.deps.sources.get = async () => { throw 'plain text'; };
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
  h.deps.stages.impl.intake = async () => { throw new Error('stop at intake'); };
  h.job({ stage: 'needs-info', question: 'Which page?', item: h.item('issue:5') });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'answer', text: '  The home page.  ' }), { ok: true });
  assert.equal(h.deps.files.read(h.P, '001-job', 'answer-1.md'), 'The home page.\n');
  assert.deepEqual(h.names('commentIssue'), [['commentIssue', 'o/r', 5, '  The home page.  ']]);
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
  h.deps.stages.impl.intake = async () => { throw new Error('stop'); };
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
  local.deps.stages.impl.intake = async () => { throw new Error('stop'); };
  local.job({ stage: 'needs-info', question: 'q', item: local.item('issue:6') });
  await local.engine.act(local.P, '001-job', { op: 'answer', text: 'fine' });
  assert.deepEqual(local.names('commentIssue'), []);
  await local.settle();
  local.cleanup();
});

test('feedback on a ready pull request builds again in a new round, with its own file', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.build = async () => { throw new Error('stop at build'); };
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
  h.job({ stage: 'pr-ready' });
  assert.deepEqual(await h.engine.act(h.P, 'nope', { op: 'stop' }), { error: 'There is no such job.' });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'answer', text: 'x' }), { error: 'There is no question to answer in pr-ready.' });
  h.deps.files.write = () => { throw new Error('disk full'); };
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'feedback', text: 'x' }), { error: 'disk full' });
  assert.equal(h.stage('001-job'), 'pr-ready');
  h.cleanup();

  const moved = createRig();
  moved.enable();
  moved.job({ stage: 'pr-ready' });
  const write = moved.deps.files.write;
  moved.deps.files.write = (...args) => {
    write(...args);
    moved.deps.store.saveJob({ ...moved.get('001-job'), stage: 'merged' });
  };
  assert.deepEqual(await moved.engine.act(moved.P, '001-job', { op: 'feedback', text: 'x' }), { error: 'The job changed in the meantime.' });
  moved.cleanup();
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

test('stop-all stops every open job and kills what runs', async () => {
  const h = createRig();
  h.enable({ concurrency: 2 });
  const gate = h.gate();
  let killed = 0;
  h.deps.stages.impl.intake = async (job, opts) => { opts.onKill(() => { killed += 1; }); await gate.promise; throw new Error('killed'); };
  h.job({ seq: 1 });
  h.job({ seq: 2, stage: 'pr-ready' });
  h.job({ seq: 3, stage: 'merged' });
  await h.engine.tick();
  await tick();
  assert.equal(h.stage('001-job'), 'intake');
  h.engine.stopAll(h.P);
  assert.deepEqual(h.engine.state(h.P).jobs.map(j => j.stage), ['stopped', 'stopped', 'merged']);
  assert.equal(killed, 1);
  gate.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  h.cleanup();
});

test('consent sets the timestamp of the flag it gives', () => {
  const h = createRig();
  h.engine.saveSettings(h.P, {});
  assert.deepEqual(h.engine.consent(h.P, 'enable'), { ok: true });
  assert.deepEqual(h.engine.consent(h.P, 'autopilot'), { ok: true });
  const settings = h.engine.state(h.P).settings;
  assert.equal(settings.enabled, true);
  assert.equal(settings.autopilot, true);
  assert.equal(settings.enabledAt, '2026-12-18T10:00:00.000Z');
  assert.equal(settings.autopilotConsentAt, '2026-12-18T10:00:00.000Z');
  h.cleanup();
});

test('merging alone and an unprotected base need the name of the project typed', () => {
  const h = createRig();
  for (const what of ['merge', 'unprotected']) {
    assert.deepEqual(h.engine.consent(h.P, what), { error: 'Type the name of the project to confirm.' });
    assert.deepEqual(h.engine.consent(h.P, what, 'proj'), { error: 'Type the name of the project to confirm.' });
    assert.deepEqual(h.engine.consent(h.P, what, 'Proj'), { ok: true });
  }
  const settings = h.engine.state(h.P).settings;
  assert.equal(settings.mergeConsentAt, '2026-12-18T10:00:00.000Z');
  assert.equal(settings.unprotectedConsentAt, '2026-12-18T10:00:00.000Z');
  assert.equal(settings.level, 'pr', 'consent to merge does not turn merging on');
  assert.deepEqual(h.engine.consent(h.P, 'nothing'), { error: 'There is no consent called nothing.' });
  h.cleanup();

  const nameless = createRig({ projectName: () => null });
  assert.deepEqual(nameless.engine.consent(nameless.P, 'merge', 'null'), { error: 'Type the name of the project to confirm.' });
  nameless.cleanup();
});

test('saveSettings merges a patch, clamps it and never lets it set a consent', () => {
  const h = createRig();
  const saved = h.engine.saveSettings(h.P, { concurrency: 9, issueLabel: 'ship', mergeConsentAt: CONSENT_AT, enabledAt: CONSENT_AT, extra: 1 });
  assert.equal(saved.ok, true);
  assert.equal(saved.settings.concurrency, 3);
  assert.equal(saved.settings.issueLabel, 'ship');
  assert.equal(saved.settings.mergeConsentAt, undefined);
  assert.equal(saved.settings.enabledAt, undefined);
  assert.equal(h.engine.state(h.P).settings.issueLabel, 'ship');
  assert.equal(h.engine.saveSettings(h.P, null).ok, true);
  assert.equal(h.engine.saveSettings(h.P, [1]).settings.issueLabel, 'ship');
  assert.deepEqual(h.engine.saveSettings(h.P, { level: 'merge' }), { error: 'Merging alone needs your typed consent.' });
  assert.deepEqual(h.engine.saveSettings(h.P, { autopilot: true }), { error: 'The autopilot needs your consent.' });
  assert.deepEqual(h.engine.saveSettings(h.P, { enabled: true }), { error: 'The factory needs your consent to be enabled.' });
  assert.equal(h.engine.state(h.P).settings.level, 'pr');
  h.engine.consent(h.P, 'enable');
  h.engine.consent(h.P, 'autopilot');
  h.engine.consent(h.P, 'merge', 'Proj');
  const again = h.engine.saveSettings(h.P, { level: 'merge', autopilot: true, enabled: true });
  assert.equal(again.ok, true);
  assert.equal(again.settings.level, 'merge');
  h.cleanup();
});

test('a session opens for a job that has a builder session and no build running', async () => {
  const h = createRig();
  h.enable();
  assert.deepEqual(await h.engine.openSession(h.P, 'nope'), { error: 'There is no such job.' });
  h.job({ seq: 1, stage: 'pr-ready' });
  assert.deepEqual(await h.engine.openSession(h.P, '001-job'), { error: 'The builder has not started a session for this job.' });
  h.job({ seq: 2, stage: 'pr-ready', builderSessionId: 'sess' });
  assert.deepEqual(await h.engine.openSession(h.P, '002-job'), { ok: true });
  assert.deepEqual(h.names('openSession').map(c => c[1].id), ['002-job']);
  const gate = h.gate();
  h.deps.stages.impl.build = async () => { await gate.promise; throw new Error('cut'); };
  h.job({ seq: 3, stage: 'build', round: 1, worktree: '/w', branch: 'job/003-job', builderSessionId: 'sess' });
  await h.engine.tick();
  await tick();
  assert.deepEqual(await h.engine.openSession(h.P, '003-job'), { error: 'The build is running.' });
  gate.release();
  await h.settle();
  assert.deepEqual(await h.engine.openSession(h.P, '003-job'), { ok: true });
  h.cleanup();
});

test('marks, plan changes, work items and job files go through', async () => {
  const h = createRig();
  h.enable();
  h.engine.setMark(h.P, 'todo:x', true);
  h.engine.setMark(h.P, 'todo:y', true);
  h.engine.setMark(h.P, 'todo:x', false);
  assert.deepEqual(h.engine.state(h.P).marks, ['todo:y']);
  await h.settle();
  const before = h.names('quota').length;
  h.engine.onPlanChanged(h.P);
  await h.settle();
  assert.ok(h.names('quota').length > before);
  await h.engine.workItems(h.P, 'todo');
  assert.deepEqual(h.names('sources.list'), [['sources.list', 'p1', 'todo']]);
  h.deps.files.write(h.P, '001-job', 'spec.md', 'text');
  assert.equal(h.engine.readFile(h.P, '001-job', 'spec.md'), 'text');
  assert.equal(h.engine.readFile(h.P, '001-job', 'other.md'), null);
  h.deps.files.read = () => { throw new Error('not a job file name'); };
  assert.equal(h.engine.readFile(h.P, '001-job', '../x'), null);
  h.cleanup();
});

test('the autopilot queues what is marked and what trusted issues ask for, once each, within the daily cap', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT, dailyJobs: 3, concurrency: 3 });
  for (const key of ['todo:a', 'todo:b', 'issue:7', 'issue:8', 'todo:old', 'todo:gone']) h.item(key);
  h.job({ item: h.items.get('todo:old'), stage: 'rejected' });
  h.state.trusted = [h.items.get('issue:7'), h.items.get('issue:8')];
  h.engine.setMark(h.P, 'todo:a', true);
  h.engine.setMark(h.P, 'todo:b', true);
  h.engine.setMark(h.P, 'todo:old', true);
  h.engine.setMark(h.P, 'issue:7', true);
  await h.settle();
  assert.deepEqual(keys(h), ['todo:old', 'issue:7', 'todo:a'], 'the rejected one does not come back, and three jobs make the day');
  await h.settle();
  assert.equal(keys(h).length, 3);
  h.clock.t += 24 * 3600 * 1000;
  await h.settle();
  assert.deepEqual(keys(h).sort(), ['issue:7', 'issue:8', 'todo:a', 'todo:b', 'todo:old']);
  h.cleanup();
});

test('the autopilot does nothing without its consent, off the hours or with the day used up', async () => {
  const cases = [
    { name: 'off', patch: { autopilot: false } },
    { name: 'no consent', patch: { autopilot: true } },
    { name: 'before the hours', patch: { autopilot: true, autopilotConsentAt: CONSENT_AT, hours: { from: 11, to: 17 } } },
    { name: 'after the hours', patch: { autopilot: true, autopilotConsentAt: CONSENT_AT, hours: { from: 5, to: 9 } } },
    { name: 'overnight, outside', patch: { autopilot: true, autopilotConsentAt: CONSENT_AT, hours: { from: 11, to: 9 } } },
  ];
  for (const { name, patch } of cases) {
    const h = createRig();
    h.enable(patch);
    h.item('todo:a');
    h.engine.setMark(h.P, 'todo:a', true);
    await h.settle();
    assert.deepEqual(keys(h), [], name);
    h.cleanup();
  }
  for (const hours of [null, { from: 9, to: 17 }, { from: 22, to: 11 }, { from: 8, to: 6 }]) {
    const h = createRig();
    h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT, hours });
    h.item('todo:a');
    h.engine.setMark(h.P, 'todo:a', true);
    await h.settle();
    assert.deepEqual(keys(h), ['todo:a'], JSON.stringify(hours));
    h.cleanup();
  }
  const full = createRig();
  full.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT, dailyJobs: 1 });
  full.job({ item: full.item('todo:first'), stage: 'rejected' });
  full.item('todo:a');
  full.engine.setMark(full.P, 'todo:a', true);
  await full.settle();
  assert.deepEqual(keys(full), ['todo:first']);
  full.cleanup();
});

test('the autopilot logs an issue source that fails and a work item it cannot queue, and goes on', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT });
  h.deps.sources.trustedIssues = async () => { throw new Error('no remote'); };
  h.item('todo:a');
  h.engine.setMark(h.P, 'todo:ghost', true);
  h.engine.setMark(h.P, 'todo:a', true);
  await h.settle();
  assert.deepEqual(keys(h), ['todo:a']);
  assert.deepEqual([...new Set(h.logs())], [
    'factory: issues of p1: no remote',
    'factory: autopilot todo:ghost: There is no work item todo:ghost.',
  ]);
  h.cleanup();
});
