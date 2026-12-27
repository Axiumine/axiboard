// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Lowering the autonomy by any road (the dialog's step, or a save of the settings that lowers the level or switches the autopilot
// off) takes the same things away from the open jobs: the merge, and the way to the pull request at the first level. And the
// consent the autopilot stands on is never lost by a step down (src/main/factory/engine-settings.ts, engine-autonomy.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const CONSENT_AT = '2026-12-01T00:00:00.000Z';
const settingsOf = (h) => h.engine.state(h.P).settings;
const open = (h) => h.engine.state(h.P).jobs.map((job) => [job.id, job.level]);

/** A project at merging alone with a job in review that is to merge. */
function mergingRig(consents = { autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT }) {
  const h = createRig();
  h.enable({ autonomy: 'merge', ...consents });
  h.job({ seq: 1, stage: 'review', level: 'merge', worktree: '/w', branch: 'b', round: 1 });
  return h;
}

test('saving the settings with a lower level takes the merge away from the open jobs, as the dialog does', () => {
  for (const patch of [{ level: 'pr' }, { level: 'spec' }, { autopilot: false }, { autonomy: 'assisted' }]) {
    const h = mergingRig();
    assert.equal(h.engine.saveSettings(h.P, patch).ok, true, JSON.stringify(patch));
    assert.equal(settingsOf(h).mergeConsentAt, undefined, `${JSON.stringify(patch)}: the typed consent goes`);
    assert.deepEqual(open(h), [['001-job', 'pr']], `${JSON.stringify(patch)}: the job no longer merges`);
    h.cleanup();
  }
});

test('a job that was to merge and is merging has its step stopped by a save that lowers the level', async () => {
  const h = mergingRig();
  h.job({ seq: 2, stage: 'merging', level: 'merge', worktree: '/w2', branch: 'b2', round: 1 });
  h.engine.saveSettings(h.P, { level: 'pr' });
  assert.deepEqual(open(h), [
    ['001-job', 'pr'],
    ['002-job', 'pr'],
  ]);
  h.cleanup();
});

test('a save that keeps the level, or raises it, takes nothing away', () => {
  const h = mergingRig();
  assert.equal(h.engine.saveSettings(h.P, { dailyJobs: 4 }).ok, true);
  assert.equal(settingsOf(h).mergeConsentAt, CONSENT_AT);
  assert.deepEqual(open(h), [['001-job', 'merge']]);
  h.cleanup();
});

test('lowering from merging alone with only the typed consent keeps the autopilot consent, so the settings still save', () => {
  const h = mergingRig({ mergeConsentAt: CONSENT_AT });
  assert.equal(h.engine.saveSettings(h.P, { level: 'pr' }).ok, true, 'the autopilot stays on at the pull request');
  assert.equal(settingsOf(h).autopilotConsentAt, CONSENT_AT);
  assert.equal(h.engine.saveSettings(h.P, { dailyJobs: 4 }).ok, true, 'and the next save is not refused');
  h.cleanup();
});

test('the dialog step down from merging alone with only the typed consent does not lock the settings either', async () => {
  const h = mergingRig({ mergeConsentAt: CONSENT_AT });
  assert.equal((await h.engine.setAutonomy(h.P, 'pr')).ok, true);
  assert.equal(settingsOf(h).autopilotConsentAt, CONSENT_AT);
  assert.equal(h.engine.saveSettings(h.P, { dailyJobs: 4 }).ok, true);
  h.cleanup();
});

test('the autopilot at merging alone stands on the typed consent when it has no consent of its own', async () => {
  const h = createRig();
  h.enable({ autonomy: 'merge', mergeConsentAt: CONSENT_AT });
  h.item('todo:a');
  h.engine.setMark(h.P, 'todo:a', true);
  await h.engine.tick();
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((job) => job.item.key),
    ['todo:a'],
  );
  h.cleanup();
});

test('lowering to the first level sends the jobs that have not passed their spec to stop after it, and leaves the others', async () => {
  const h = createRig();
  h.enable({ autonomy: 'pr', autopilotConsentAt: CONSENT_AT });
  h.job({ seq: 1, stage: 'queued' });
  h.job({ seq: 2, stage: 'intake' });
  h.job({ seq: 3, stage: 'needs-info', resumeStage: 'intake' });
  h.job({ seq: 4, stage: 'spec' });
  h.job({ seq: 5, stage: 'build', worktree: '/w', branch: 'b', round: 1 });
  h.job({ seq: 6, stage: 'queued', resumeStage: 'build', worktree: '/w6', branch: 'b6' });
  h.job({ seq: 7, stage: 'merged' });
  h.job({ seq: 8, stage: 'pr-ready', worktree: '/w8', branch: 'b8', round: 1 });
  await h.engine.setAutonomy(h.P, 'manual');
  assert.deepEqual(
    open(h).map(([, level]) => level),
    ['spec', 'spec', 'spec', 'spec', 'pr', 'pr', 'pr', 'pr'],
  );
  h.cleanup();
});

test('lowering to the first level by a save of the settings does the same', () => {
  const h = createRig();
  h.enable({ autonomy: 'assisted' });
  h.job({ seq: 1, stage: 'queued' });
  h.engine.saveSettings(h.P, { level: 'spec' });
  assert.deepEqual(open(h), [['001-job', 'spec']]);
  h.cleanup();
});

test('taking back the typed merge consent, or the consent of the autopilot, lowers the open jobs through the same road', () => {
  const h = mergingRig();
  h.engine.revoke(h.P, 'merge');
  assert.deepEqual(open(h), [['001-job', 'pr']]);
  const h2 = createRig();
  h2.enable({ autonomy: 'pr', autopilotConsentAt: CONSENT_AT });
  h2.job({ seq: 1, stage: 'queued' });
  h2.engine.revoke(h2.P, 'autopilot');
  assert.deepEqual(open(h2), [['001-job', 'pr']], 'assisted still goes to the pull request');
  h.cleanup();
  h2.cleanup();
});
