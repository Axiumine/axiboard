// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The level of autonomy of the factory engine (src/main/factory/engine-autonomy.ts): what raising it asks for and records,
// that lowering asks for nothing and clears what the lower level does not use, and running the marked work at once.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const CONSENT_AT = '2026-12-01T00:00:00.000Z';
const NOW = '2026-12-18T10:00:00.000Z';
const TYPE_NAME = { error: 'Type the name of the project to confirm.' };

const settingsOf = (h) => h.engine.state(h.P).settings;

test('a new project is at the level where a person starts each job and the work goes to the pull request', () => {
  const h = createRig();
  h.enable();
  const settings = settingsOf(h);
  assert.deepEqual([settings.autonomy, settings.level, settings.autopilot], ['assisted', 'pr', false]);
  h.cleanup();
});

test('raising to the pull request records the consent of the autopilot, and the answer says what changed', async () => {
  const h = createRig();
  h.enable({ autonomy: 'manual' });
  const answer = await h.engine.setAutonomy(h.P, 'pr');
  assert.deepEqual(answer, { ok: true, autonomy: { from: 'manual', to: 'pr' }, jobs: [] });
  const settings = settingsOf(h);
  assert.deepEqual([settings.autonomy, settings.level, settings.autopilot, settings.autopilotConsentAt], ['pr', 'pr', true, NOW]);
  assert.equal(settings.mergeConsentAt, undefined);
  assert.ok(h.names('emit').length > 0, 'the tab hears of it');
  h.cleanup();
});

test('raising to the level where a person starts the jobs asks for nothing', async () => {
  const h = createRig();
  h.enable({ autonomy: 'manual' });
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'assisted'), { ok: true, autonomy: { from: 'manual', to: 'assisted' }, jobs: [] });
  const settings = settingsOf(h);
  assert.deepEqual([settings.level, settings.autopilot, settings.autopilotConsentAt], ['pr', false, undefined]);
  h.cleanup();
});

test('merging alone is open from the first job: it needs the name of the project typed, and records both consents', async () => {
  const h = createRig();
  h.enable({ autonomy: 'assisted' });
  assert.deepEqual(h.engine.state(h.P).jobs, [], 'the project has merged no job');
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'merge'), TYPE_NAME);
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'merge', { typed: 'proj' }), TYPE_NAME, 'the name as it is');
  assert.equal(settingsOf(h).autonomy, 'assisted', 'a refused change changes nothing');
  assert.deepEqual(h.names('notifyProject'), [], 'a refused change tells nobody');
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'merge', { typed: 'Proj' }), { ok: true, autonomy: { from: 'assisted', to: 'merge' }, jobs: [] });
  const settings = settingsOf(h);
  assert.deepEqual([settings.autonomy, settings.level, settings.autopilot], ['merge', 'merge', true]);
  assert.deepEqual([settings.autopilotConsentAt, settings.mergeConsentAt], [NOW, NOW]);
  h.cleanup();
});

test('turning merging alone on tells the user once, and where to lower it; staying at it, or going down, tells nothing', async () => {
  const h = createRig();
  h.enable({ autonomy: 'pr', autopilotConsentAt: CONSENT_AT });
  await h.engine.setAutonomy(h.P, 'merge', { typed: 'Proj' });
  assert.deepEqual(h.names('notifyProject'), [['notifyProject', h.P, 'Merging alone is on: the factory now merges the pull requests its approver approves, and nobody reads them first. To lower it, choose another level of autonomy in the Factory tab, on the computer or on a phone.']]);
  await h.engine.setAutonomy(h.P, 'merge', { typed: 'Proj' });
  await h.engine.setAutonomy(h.P, 'pr');
  assert.equal(h.names('notifyProject').length, 1, 'nothing changed, or it went down');
  h.cleanup();
});

test('from the pull request to merging alone keeps the consent of the autopilot as it was, and asks again for the name', async () => {
  const h = createRig();
  h.enable({ autonomy: 'pr', autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT });
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'merge'), TYPE_NAME, 'a consent given before does not stand in for the typed name');
  assert.equal((await h.engine.setAutonomy(h.P, 'merge', { typed: 'Proj' })).ok, true);
  assert.deepEqual([settingsOf(h).autopilotConsentAt, settingsOf(h).mergeConsentAt], [CONSENT_AT, NOW]);
  h.cleanup();
});

test('a project with no name cannot be merged alone', async () => {
  const h = createRig({ projectName: () => null });
  h.enable();
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'merge', { typed: 'null' }), TYPE_NAME);
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'merge'), TYPE_NAME);
  h.cleanup();
});

test('lowering asks for nothing: the autopilot goes off below the pull request and its consent with it', async () => {
  const h = createRig();
  h.enable({ autonomy: 'pr', autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT });
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'assisted'), { ok: true, autonomy: { from: 'pr', to: 'assisted' }, jobs: [] });
  let settings = settingsOf(h);
  assert.deepEqual([settings.level, settings.autopilot, settings.autopilotConsentAt, settings.mergeConsentAt], ['pr', false, undefined, undefined]);
  h.enable({ autonomy: 'pr', autopilotConsentAt: CONSENT_AT });
  await h.engine.setAutonomy(h.P, 'manual');
  settings = settingsOf(h);
  assert.deepEqual([settings.autonomy, settings.level, settings.autopilot, settings.autopilotConsentAt], ['manual', 'spec', false, undefined]);
  h.cleanup();
});

test('lowering from merging alone keeps the autopilot, drops the typed consent and sends the jobs that were to merge to a pull request', async () => {
  const h = createRig();
  h.enable({ autonomy: 'merge', autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT });
  h.job({ seq: 1, stage: 'build', level: 'merge', worktree: '/w', branch: 'b', round: 1 });
  h.job({ seq: 2, stage: 'merged', level: 'merge' });
  h.job({ seq: 3, stage: 'pr-ready', level: 'pr' });
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'pr'), { ok: true, autonomy: { from: 'merge', to: 'pr' }, jobs: [] });
  const settings = settingsOf(h);
  assert.deepEqual([settings.level, settings.autopilot, settings.autopilotConsentAt, settings.mergeConsentAt], ['pr', true, CONSENT_AT, undefined]);
  assert.deepEqual(
    h.engine.state(h.P).jobs.map((job) => job.level),
    ['pr', 'merge', 'pr'],
    'the open job loses the level, the merged one keeps it',
  );
  await h.engine.setAutonomy(h.P, 'manual');
  assert.equal(settingsOf(h).autopilotConsentAt, undefined);
  h.cleanup();
});

test('the same level changes nothing, not even a consent kept for a job of its own', async () => {
  const h = createRig();
  h.enable({ autonomy: 'pr', autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT });
  const emitted = h.names('emit').length;
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'pr'), { ok: true, autonomy: { from: 'pr', to: 'pr' }, jobs: [] });
  assert.deepEqual([settingsOf(h).autopilotConsentAt, settingsOf(h).mergeConsentAt], [CONSENT_AT, CONSENT_AT]);
  assert.equal(h.names('emit').length, emitted, 'nothing to tell');
  h.enable({ autonomy: 'merge', autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT });
  assert.equal((await h.engine.setAutonomy(h.P, 'merge')).ok, true, 'already merging alone: no name to type');
  h.cleanup();
});

test('run now queues the marked work at once, at the new level, and leaves out what has a job', async () => {
  const h = createRig();
  h.enable({ autonomy: 'manual' });
  for (const key of ['todo:a', 'todo:b', 'todo:c']) {
    h.item(key);
    h.engine.setMark(h.P, key, true);
  }
  h.job({ seq: 1, item: h.item('todo:a') });
  const answer = await h.engine.setAutonomy(h.P, 'assisted', { runNow: true });
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.autonomy, { from: 'manual', to: 'assisted' });
  assert.equal(answer.jobs.length, 2, 'the item that has a job already is left out');
  const queued = h.engine.state(h.P).jobs.filter((job) => answer.jobs.includes(job.id));
  assert.deepEqual(
    queued.map((job) => [job.item.key, job.level]),
    [
      ['todo:b', 'pr'],
      ['todo:c', 'pr'],
    ],
  );
  h.cleanup();
});

test('run now at the first level queues the jobs to stop after the spec, and with nothing marked queues nothing', async () => {
  const h = createRig();
  h.enable({ autonomy: 'pr', autopilotConsentAt: CONSENT_AT });
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'manual', { runNow: true }), { ok: true, autonomy: { from: 'pr', to: 'manual' }, jobs: [] });
  h.item('todo:a');
  h.engine.setMark(h.P, 'todo:a', true);
  const answer = await h.engine.setAutonomy(h.P, 'manual', { runNow: true });
  assert.deepEqual(answer.autonomy, { from: 'manual', to: 'manual' });
  assert.equal(h.engine.state(h.P).jobs[0].level, 'spec');
  h.cleanup();
});

test('run now with a mark whose item is gone queues the others, and says so only when nothing could be queued', async () => {
  const h = createRig();
  h.enable({ autonomy: 'manual' });
  h.item('todo:a');
  h.engine.setMark(h.P, 'todo:gone', true);
  h.engine.setMark(h.P, 'todo:a', true);
  assert.equal((await h.engine.setAutonomy(h.P, 'assisted', { runNow: true })).jobs.length, 1);
  const h2 = createRig();
  h2.enable({ autonomy: 'manual' });
  h2.engine.setMark(h2.P, 'todo:gone', true);
  assert.deepEqual(await h2.engine.setAutonomy(h2.P, 'assisted', { runNow: true }), {
    error: 'The level is now assisted, but the work was not queued: There is no work item todo:gone.',
  });
  assert.equal(settingsOf(h2).autonomy, 'assisted', 'the level was changed all the same');
  h.cleanup();
  h2.cleanup();
});

test('run now is refused before anything changes when the factory is not enabled', async () => {
  const h = createRig();
  h.enable({ autonomy: 'manual', enabled: false });
  assert.deepEqual(await h.engine.setAutonomy(h.P, 'assisted', { runNow: true }), { error: 'The factory is not enabled for this project.' });
  assert.equal(settingsOf(h).autonomy, 'manual');
  assert.equal((await h.engine.setAutonomy(h.P, 'assisted')).ok, true, 'the level can be set before the factory is enabled');
  h.cleanup();
});
