// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of factory-engine-actions.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const CONSENT_AT = '2026-12-01T00:00:00.000Z';
const tick = () => new Promise((resolve) => setImmediate(resolve));
const keys = (h) => h.engine.state(h.P).jobs.map((j) => j.item.key);

test('rejecting a job closes its pull request when it has one, and a refused close is only logged', async () => {
  const h = createRig();
  h.enable();
  const closed = [];
  h.deps.github.closePr = async (repo, number) => {
    closed.push([repo, number]);
  };
  h.job({ seq: 1, stage: 'pr-ready', worktree: '/wt/a', branch: 'job/001-job', pr: { number: 7, url: 'u' } });
  h.job({ seq: 2, stage: 'needs-human', humanReason: 'blocked', question: 'q' });
  await h.engine.act(h.P, '001-job', { op: 'reject', reason: 'no' });
  await h.engine.act(h.P, '002-job', { op: 'reject', reason: 'no' });
  assert.deepEqual(closed, [['o/r', 7]]);
  assert.equal(h.names('removeWorktree').length, 1);
  h.job({ seq: 3, stage: 'pr-ready', pr: { number: 8, url: 'u' } });
  h.deps.github.closePr = async () => {
    throw new Error('gh is down');
  };
  assert.deepEqual(await h.engine.act(h.P, '003-job', { op: 'reject', reason: 'no' }), { ok: true });
  assert.equal(h.stage('003-job'), 'rejected');
  assert.ok(h.logs().includes('factory: close pull request 8: gh is down'));
  h.state.repo = null;
  h.job({ seq: 4, stage: 'pr-ready', pr: { number: 9, url: 'u' } });
  h.deps.github.closePr = async () => {
    closed.push('never');
  };
  await h.engine.act(h.P, '004-job', { op: 'reject', reason: 'no' });
  assert.equal(closed.includes('never'), false, 'no remote, nothing to close');
  h.cleanup();
});

test('stop-all stops the jobs in a running stage and kills them, and leaves the jobs that wait as they are', async () => {
  const h = createRig();
  h.enable({ concurrency: 1 });
  const gate = h.gate();
  let killed = 0;
  h.deps.stages.impl.intake = async (job, opts) => {
    opts.onKill(() => {
      killed += 1;
    });
    await gate.promise;
    throw new Error('killed');
  };
  h.job({ seq: 1 });
  h.job({ seq: 2, stage: 'pr-ready' });
  h.job({ seq: 3, stage: 'merged' });
  h.job({ seq: 4, stage: 'needs-human', humanReason: 'gate', question: 'q' });
  h.job({ seq: 5, stage: 'needs-info', question: 'q' });
  h.job({ seq: 6, stage: 'queued' });
  await h.engine.tick();
  await tick();
  assert.equal(h.stage('001-job'), 'intake');
  h.engine.stopAll(h.P);
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((j) => j.stage),
    ['stopped', 'pr-ready', 'merged', 'needs-human', 'needs-info', 'queued'],
  );
  assert.equal(killed, 1);
  assert.equal(h.engine.state(h.P).paused, true, 'the kill switch also pauses, and the pause is saved');
  assert.equal(h.get('001-job').stage, 'stopped');
  gate.release();
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  h.cleanup();
});

test('a stopped job that was running is announced again when its step has ended, so no one is left with it as active', async () => {
  const h = createRig();
  h.enable({ concurrency: 1 });
  const gate = h.gate();
  h.deps.stages.impl.intake = async (job, opts) => {
    opts.onKill(() => undefined);
    await gate.promise;
    return h.deps.stages.impl.spec();
  };
  h.job({ seq: 1 });
  await h.engine.tick();
  await tick();
  h.engine.stopAll(h.P);
  assert.equal(h.engine.state(h.P).jobs[0].active, true, 'the process is still on its way out');
  await tick();
  const announced = h.names('emit').length;
  gate.release();
  await tick();
  assert.equal(h.engine.state(h.P).jobs[0].active, false);
  assert.ok(h.names('emit').length > announced, 'a phone and a tab read the state again once the step is gone');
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

test('a session opens for a job that has a builder session and no build running', async () => {
  const h = createRig();
  h.enable();
  assert.deepEqual(await h.engine.openSession(h.P, 'nope'), { error: 'There is no such job.' });
  h.job({ seq: 1, stage: 'pr-ready' });
  assert.deepEqual(await h.engine.openSession(h.P, '001-job'), { error: 'The builder has not started a session for this job.' });
  h.job({ seq: 2, stage: 'pr-ready', builderSessionId: 'sess' });
  assert.deepEqual(await h.engine.openSession(h.P, '002-job'), { ok: true });
  assert.deepEqual(
    h.names('openSession').map((c) => c[1].id),
    ['002-job'],
  );
  const gate = h.gate();
  h.deps.stages.impl.build = async () => {
    await gate.promise;
    throw new Error('cut');
  };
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
  h.deps.files.read = () => {
    throw new Error('not a job file name');
  };
  assert.equal(h.engine.readFile(h.P, '001-job', '../x'), null);
  h.cleanup();
});

test('the autopilot queues what is marked and what trusted issues ask for, once each, within the daily cap', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT, dailyJobs: 3, concurrency: 3 });
  for (const key of ['todo:a', 'todo:b', 'issue:7', 'issue:8', 'todo:old', 'todo:gone']) h.item(key);
  h.job({ item: h.items.get('todo:old'), stage: 'rejected', startedAt: new Date(h.clock.t).toISOString() });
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

test('the autopilot does not start again a work item whose job was deleted, and its number is not used again', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT });
  h.job({ item: h.item('todo:old'), stage: 'rejected' });
  h.item('todo:new');
  h.deps.store.deleteJobs(h.P, h.deps.store.listJobs(h.P));
  h.engine.setMark(h.P, 'todo:old', true);
  h.engine.setMark(h.P, 'todo:new', true);
  await h.settle();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map(({ id, item }) => [id, item.key]),
    [['002-item-new', 'todo:new']],
  );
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
  full.job({ item: full.item('todo:first'), stage: 'rejected', startedAt: new Date(full.clock.t).toISOString() });
  full.item('todo:a');
  full.engine.setMark(full.P, 'todo:a', true);
  await full.settle();
  assert.deepEqual(keys(full), ['todo:first']);
  full.cleanup();
});

test('the autopilot logs an issue source that fails and a work item it cannot queue, and goes on', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT });
  h.deps.sources.trustedIssues = async () => {
    throw new Error('no remote');
  };
  h.item('todo:a');
  h.engine.setMark(h.P, 'todo:ghost', true);
  h.engine.setMark(h.P, 'todo:a', true);
  await h.settle();
  assert.deepEqual(keys(h), ['todo:a']);
  assert.deepEqual([...new Set(h.logs())], ['factory: issues of p1: no remote', 'factory: autopilot todo:ghost: There is no work item todo:ghost.']);
  h.cleanup();
});
