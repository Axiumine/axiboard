// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The report of the factory (src/main/factory/engine-report.ts, through the engine's state): what happened since the user
// last looked at the tab, or in the last 24 hours, and how many jobs were merged.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const HOUR = 3600 * 1000;
const at = (h, hoursAgo) => new Date(h.clock.t - hoursAgo * HOUR).toISOString();

function story(h) {
  const recent = (seq, extra) => h.job({ seq, updatedAt: at(h, 1), ...extra });
  recent(1, { stage: 'merged' });
  recent(2, { stage: 'pr-ready' });
  recent(3, { stage: 'needs-human', humanReason: 'gate', question: 'q' });
  recent(4, { stage: 'needs-info', question: 'q' });
  recent(5, { stage: 'stopped', resumeStage: 'build' });
  recent(6, { stage: 'stopped' });
  recent(7, { stage: 'rejected', question: 'The pull request was closed.' });
  recent(8, { stage: 'rejected' });
  recent(9, { stage: 'build', round: 1 });
  h.job({ seq: 10, stage: 'merged', updatedAt: at(h, 30) });
}

test('the report lists what happened in the last 24 hours when the user never looked', () => {
  const h = createRig();
  h.enable();
  story(h);
  const { report, mergedCount } = h.engine.state(h.P);
  assert.equal(mergedCount, 2, 'every merged job counts, whenever it was merged');
  assert.equal(report.since, at(h, 24));
  const title = (n) => ({ jobId: `00${n}-job`, title: `Item t${n}` });
  assert.deepEqual(report.merged, [title(1)]);
  assert.deepEqual(report.prReady, [title(2)]);
  assert.deepEqual(report.needsYou, [title(3), title(4)]);
  assert.deepEqual(report.stopped, [
    { ...title(5), why: 'Stopped in build.' },
    { ...title(6), why: 'Stopped in queued.' },
    { ...title(7), why: 'The pull request was closed.' },
  ]);
  assert.deepEqual(report.decided, []);
  h.cleanup();
});

test('after seen, the report holds only what changed since, and says nothing when nothing did', () => {
  const h = createRig();
  h.enable();
  story(h);
  h.clock.t += HOUR / 2;
  h.engine.seen(h.P);
  const state = h.engine.state(h.P);
  assert.equal(state.report, undefined);
  assert.equal('report' in state, false);
  assert.equal(state.mergedCount, 2);
  h.clock.t += HOUR;
  h.deps.store.saveJob({ ...h.get('002-job'), stage: 'merged', updatedAt: new Date(h.clock.t).toISOString() });
  const next = h.engine.state(h.P);
  assert.deepEqual(next.report.merged, [{ jobId: '002-job', title: 'Item t2' }]);
  assert.equal(next.report.since, '2026-12-18T10:00:00.000Z'.replace('10:00', '10:30'));
  h.cleanup();
});

test('the jobs the approver passed alone since then are listed once each, with the rounds that were not', () => {
  const h = createRig();
  h.enable();
  h.job({ seq: 1, stage: 'pr-ready', updatedAt: at(h, 1) });
  h.job({ seq: 2, stage: 'needs-human', humanReason: 'escalation', question: 'q', updatedAt: at(h, 1) });
  h.job({ seq: 3, stage: 'pr-ready', updatedAt: at(h, 1) });
  h.job({ seq: 4, stage: 'pr-ready', updatedAt: at(h, 30) });
  const { store } = h.deps;
  const add = (id, kind, data) => store.addEvent(h.P, id, kind, data);
  add('001-job', 'approve', { decision: 'APPROVE' });
  add('001-job', 'approve', { decision: 'APPROVE' });
  add('002-job', 'approve', { decision: 'ESCALATE' });
  add('003-job', 'gate', { decision: 'APPROVE' });
  add('003-job', 'approve', null);
  add('004-job', 'approve', { decision: 'APPROVE' });
  assert.deepEqual(h.engine.state(h.P).report.decided, [{ jobId: '001-job', title: 'Item t1', decision: 'APPROVE' }]);
  h.clock.t += 2 * HOUR;
  h.engine.seen(h.P);
  assert.equal(h.engine.state(h.P).report, undefined, 'an approval before the last look is not reported again');
  h.cleanup();
});

test('an approval older than the look is not decided, even when the job changed after it', () => {
  const h = createRig();
  h.enable({ seenAt: at(h, 2) });
  h.job({ seq: 1, stage: 'pr-ready', updatedAt: at(h, 1) });
  const clock = h.clock.t;
  h.clock.t = clock - 3 * HOUR;
  h.deps.store.addEvent(h.P, '001-job', 'approve', { decision: 'APPROVE' });
  h.clock.t = clock;
  const { report } = h.engine.state(h.P);
  assert.deepEqual(report.decided, []);
  assert.deepEqual(report.prReady.length, 1);
  h.cleanup();
});
