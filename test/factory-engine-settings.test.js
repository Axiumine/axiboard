// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The consents and the settings of the factory engine (src/main/factory/engine-settings.ts): what a patch may not set, the
// thresholds for more concurrency and for merging alone, taking a consent back, and the mark of the user's last look.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const CONSENT_AT = '2026-12-01T00:00:00.000Z';

test('saveSettings merges a patch, clamps it and never lets it set a consent or a count of the engine', () => {
  const h = createRig();
  const merged = Array.from({ length: 10 }, (_, i) => h.job({ seq: i + 1, stage: 'merged' }));
  assert.equal(merged.length, 10);
  const saved = h.engine.saveSettings(h.P, {
    concurrency: 9, issueLabel: 'ship', mergeConsentAt: CONSENT_AT, enabledAt: CONSENT_AT, extra: 1,
    paused: true, seenAt: CONSENT_AT, failedInARow: 2,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.settings.concurrency, 3);
  assert.equal(saved.settings.issueLabel, 'ship');
  assert.equal(saved.settings.mergeConsentAt, undefined);
  assert.equal(saved.settings.enabledAt, undefined);
  for (const own of ['paused', 'seenAt', 'failedInARow']) assert.equal(own in saved.settings, false, own);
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

test('a pause, a look and the count of failed jobs are kept when the settings are saved', () => {
  const h = createRig();
  h.enable({ paused: true, seenAt: CONSENT_AT, failedInARow: 2 });
  const saved = h.engine.saveSettings(h.P, { issueLabel: 'ship' });
  assert.deepEqual([saved.settings.paused, saved.settings.seenAt, saved.settings.failedInARow], [true, CONSENT_AT, 2]);
  h.cleanup();
});

test('more than one job at a time, and merging alone, wait for 10 merged jobs', () => {
  const h = createRig();
  h.enable({ mergeConsentAt: CONSENT_AT });
  assert.deepEqual(h.engine.saveSettings(h.P, { concurrency: 2 }), { error: 'Wait for 10 merged jobs before running more than one job at a time.' });
  assert.deepEqual(h.engine.saveSettings(h.P, { level: 'merge' }), { error: 'Wait for 10 merged jobs before merging alone.' });
  assert.equal(h.engine.saveSettings(h.P, { concurrency: 1, level: 'spec' }).ok, true);
  for (let i = 1; i <= 9; i += 1) h.job({ seq: i, stage: 'merged' });
  h.job({ seq: 10, stage: 'rejected' });
  assert.equal('error' in h.engine.saveSettings(h.P, { concurrency: 2 }), true, 'nine merged jobs are not ten');
  assert.equal(h.engine.state(h.P).mergedCount, 9);
  h.job({ seq: 11, stage: 'merged' });
  assert.equal(h.engine.saveSettings(h.P, { concurrency: 2, level: 'merge' }).ok, true);
  assert.equal(h.engine.state(h.P).mergedCount, 10);
  // What is already above the threshold is not refused again when another field is saved, and lowering is free.
  for (const job of h.engine.state(h.P).jobs.filter(j => j.stage === 'merged')) h.deps.store.saveJob({ ...job, stage: 'rejected' });
  assert.equal(h.engine.state(h.P).mergedCount, 0);
  assert.equal(h.engine.saveSettings(h.P, { issueLabel: 'x' }).ok, true);
  assert.equal(h.engine.saveSettings(h.P, { concurrency: 1 }).ok, true);
  h.cleanup();
});

test('a consent is taken back: the timestamp goes, and what stood on it is switched off', () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT, unprotectedConsentAt: CONSENT_AT, level: 'merge' });
  h.job({ seq: 1, stage: 'build', level: 'merge', worktree: '/w', branch: 'b', round: 1 });
  h.job({ seq: 2, stage: 'merging', level: 'merge', worktree: '/w2', branch: 'b2', round: 1, pr: { number: 3, url: 'u' } });
  h.job({ seq: 3, stage: 'merged', level: 'merge' });
  h.job({ seq: 4, stage: 'pr-ready', level: 'pr' });
  assert.deepEqual(h.engine.revoke(h.P, 'unprotected'), { ok: true });
  assert.equal(h.engine.state(h.P).settings.unprotectedConsentAt, undefined);
  assert.equal(h.engine.state(h.P).settings.enabled, true, 'unprotected only clears');
  assert.deepEqual(h.engine.revoke(h.P, 'autopilot'), { ok: true });
  let settings = h.engine.state(h.P).settings;
  assert.deepEqual([settings.autopilot, settings.autopilotConsentAt], [false, undefined]);
  assert.deepEqual(h.engine.revoke(h.P, 'merge'), { ok: true });
  settings = h.engine.state(h.P).settings;
  assert.deepEqual([settings.level, settings.mergeConsentAt], ['pr', undefined]);
  assert.deepEqual(h.engine.state(h.P).jobs.map(j => j.level), ['pr', 'merge', 'merge', 'pr'], 'open jobs lose the level, the one merging and the merged one keep it');
  assert.deepEqual(h.engine.revoke(h.P, 'enable'), { ok: true });
  settings = h.engine.state(h.P).settings;
  assert.deepEqual([settings.enabled, settings.enabledAt], [false, undefined]);
  assert.deepEqual(h.engine.revoke(h.P, 'nothing'), { error: 'There is no consent called nothing.' });
  assert.deepEqual(h.engine.saveSettings(h.P, { autopilot: true }), { error: 'The autopilot needs your consent.' });
  h.cleanup();
});

test('revoking the merge consent leaves a level other than merge as it was', () => {
  const h = createRig();
  h.enable({ level: 'spec', mergeConsentAt: CONSENT_AT });
  h.engine.revoke(h.P, 'merge');
  assert.equal(h.engine.state(h.P).settings.level, 'spec');
  h.cleanup();
});

test('seen sets the moment the user last looked, and tells the window', () => {
  const h = createRig();
  h.enable();
  const before = h.names('emit').length;
  h.engine.seen(h.P);
  assert.equal(h.engine.state(h.P).settings.seenAt, '2026-12-18T10:00:00.000Z');
  assert.equal(h.names('emit').length, before + 1);
  h.cleanup();
});

