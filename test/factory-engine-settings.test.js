// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The consents and the settings of the factory engine (src/main/factory/engine-settings.ts): what a patch may not set, the
// 10 merged jobs for merging alone, how a level and an autopilot of an older page turn into the autonomy, taking a consent back,
// trusting a bot, and the mark of the user's last look.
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
  assert.equal(saved.settings.concurrency, 8, 'clamped to the ceiling');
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

test('merging alone waits for 10 merged jobs, and more than one job at a time does not', () => {
  const h = createRig();
  h.enable({ mergeConsentAt: CONSENT_AT });
  assert.equal(h.engine.saveSettings(h.P, { concurrency: 2 }).ok, true, 'concurrency needs no merged job');
  assert.deepEqual(h.engine.saveSettings(h.P, { level: 'merge' }), { error: 'Wait for 10 merged jobs before merging alone.' });
  assert.deepEqual(h.engine.saveSettings(h.P, { autonomy: 'merge' }), { error: 'Wait for 10 merged jobs before merging alone.' });
  assert.equal(h.engine.saveSettings(h.P, { concurrency: 1, level: 'spec' }).ok, true);
  // A lower level takes the typed consent away, as the dialog's step down does: it is given again to go back up.
  assert.deepEqual(h.engine.saveSettings(h.P, { level: 'merge' }), { error: 'Merging alone needs your typed consent.' });
  assert.deepEqual(h.engine.consent(h.P, 'merge', 'Proj'), { ok: true });
  for (let i = 1; i <= 9; i += 1) h.job({ seq: i, stage: 'merged' });
  h.job({ seq: 10, stage: 'rejected' });
  assert.equal('error' in h.engine.saveSettings(h.P, { level: 'merge' }), true, 'nine merged jobs are not ten');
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

test('a page that knows only the level and the autopilot changes the autonomy through them', () => {
  const h = createRig();
  h.enable({ autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT });
  const autonomy = (patch) => h.engine.saveSettings(h.P, patch).settings.autonomy;
  assert.equal(autonomy({}), 'assisted');
  assert.equal(autonomy({ autopilot: true }), 'pr');
  assert.equal(autonomy({ level: 'spec' }), 'manual', 'the autopilot does not start the jobs that stop at the spec');
  assert.equal(autonomy({ level: 'pr', autopilot: false }), 'assisted');
  // The lower levels took the consents away (a step down does), so the next one up asks for them again.
  assert.deepEqual(h.engine.consent(h.P, 'autopilot'), { ok: true });
  h.engine.saveSettings(h.P, { autonomy: 'assisted' });
  h.engine.consent(h.P, 'autopilot');
  assert.equal(autonomy({ autonomy: 'pr', level: 'spec', autopilot: false }), 'pr', 'a patch that names the autonomy has it decide the other two');
  const saved = h.engine.state(h.P).settings;
  assert.deepEqual([saved.level, saved.autopilot], ['pr', true]);
  for (let seq = 1; seq <= 10; seq += 1) h.job({ seq, stage: 'merged' });
  h.enable({ autonomy: 'merge', autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT });
  assert.equal(autonomy({ autopilot: false }), 'assisted', 'the autopilot switched off from merging alone: the person starts the jobs');
  assert.deepEqual(h.engine.saveSettings(h.P, { level: 'merge', autopilot: true }), { error: 'Merging alone needs your typed consent.' }, 'the typed consent went with the step down');
  h.engine.consent(h.P, 'merge', 'Proj');
  assert.equal(autonomy({ level: 'merge', autopilot: true }), 'merge', 'and the level that merges is there to go back to once it is given again');
  h.cleanup();
});

test('the autonomy needs the consent it stands on, however it is saved', () => {
  const h = createRig();
  h.enable();
  assert.deepEqual(h.engine.saveSettings(h.P, { autonomy: 'pr' }), { error: 'The autopilot needs your consent.' });
  assert.deepEqual(h.engine.saveSettings(h.P, { autonomy: 'merge' }), { error: 'Merging alone needs your typed consent.' });
  assert.equal(h.engine.saveSettings(h.P, { autonomy: 'manual' }).ok, true, 'a lower level needs none');
  h.cleanup();
});

test('merging alone also stands on the autopilot of its own typed consent: settings stored with level merge and no autopilot still save', () => {
  const h = createRig();
  h.enable({ level: 'merge', autopilot: false, mergeConsentAt: CONSENT_AT });
  assert.equal(h.engine.state(h.P).settings.autonomy, 'merge');
  assert.equal(h.engine.state(h.P).settings.autopilot, true);
  assert.equal(h.engine.saveSettings(h.P, { issueLabel: 'x' }).ok, true);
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
  assert.deepEqual([settings.autopilot, settings.autopilotConsentAt, settings.autonomy, settings.level], [false, undefined, 'assisted', 'pr'], 'no autopilot: the person starts the jobs, and merging alone goes too');
  assert.deepEqual(h.engine.state(h.P).jobs.map(j => j.level), ['pr', 'pr', 'merge', 'pr'], 'open jobs lose the level (the one merging too), the merged one keeps it');
  assert.deepEqual(h.engine.revoke(h.P, 'merge'), { ok: true });
  settings = h.engine.state(h.P).settings;
  assert.deepEqual([settings.level, settings.mergeConsentAt], ['pr', undefined]);
  assert.deepEqual(h.engine.revoke(h.P, 'enable'), { ok: true });
  settings = h.engine.state(h.P).settings;
  assert.deepEqual([settings.enabled, settings.enabledAt], [false, undefined]);
  assert.deepEqual(h.engine.revoke(h.P, 'nothing'), { error: 'There is no consent called nothing.' });
  assert.deepEqual(h.engine.saveSettings(h.P, { autopilot: true }), { error: 'The autopilot needs your consent.' });
  h.cleanup();
});

test('revoking the merge consent leaves a level other than merge as it was, and one above the pull request goes back to it', () => {
  const h = createRig();
  h.enable({ level: 'spec', mergeConsentAt: CONSENT_AT });
  h.engine.revoke(h.P, 'merge');
  assert.equal(h.engine.state(h.P).settings.level, 'spec');
  h.enable({ autonomy: 'pr', autopilotConsentAt: CONSENT_AT, mergeConsentAt: CONSENT_AT });
  h.engine.revoke(h.P, 'merge');
  assert.deepEqual([h.engine.state(h.P).settings.autonomy, h.engine.state(h.P).settings.autopilot], ['pr', true]);
  h.cleanup();
});

test('the autopilot consent raises the level that stops before the pull request, and leaves a higher one alone', () => {
  const h = createRig();
  h.enable({ autonomy: 'manual' });
  h.engine.consent(h.P, 'autopilot');
  assert.deepEqual([h.engine.state(h.P).settings.autonomy, h.engine.state(h.P).settings.autopilotConsentAt], ['pr', '2026-12-18T10:00:00.000Z']);
  h.enable({ autonomy: 'assisted' });
  h.engine.consent(h.P, 'autopilot');
  assert.equal(h.engine.state(h.P).settings.autonomy, 'pr');
  h.enable({ autonomy: 'merge', mergeConsentAt: CONSENT_AT });
  h.engine.consent(h.P, 'autopilot');
  assert.equal(h.engine.state(h.P).settings.autonomy, 'merge');
  h.cleanup();
});

test('a bot is trusted once, by the exact login GitHub shows', () => {
  const h = createRig();
  h.enable();
  const before = h.names('emit').length;
  assert.deepEqual(h.engine.trustBot(h.P, 'sentry-io[bot]'), { ok: true });
  assert.deepEqual(h.engine.state(h.P).settings.trustedBots, ['sentry-io[bot]']);
  assert.equal(h.names('emit').length, before + 1, 'the tab hears of it');
  assert.deepEqual(h.engine.trustBot(h.P, 'sentry-io[bot]'), { ok: true });
  assert.deepEqual(h.engine.trustBot(h.P, 'Sentry-io[bot]'), { ok: true }, 'a login with other capitals is another login');
  assert.deepEqual(h.engine.trustBot(h.P, 'a'), { ok: true }, 'a one-letter login');
  assert.deepEqual(h.engine.state(h.P).settings.trustedBots, ['sentry-io[bot]', 'Sentry-io[bot]', 'a']);
  assert.equal(h.names('emit').length, before + 3, 'a login that is trusted already changes nothing and says nothing');
  for (const bad of ['', ' ', 'two words', '-lead', 'trail-', 'x[bot]x', 'a/b', 'a'.repeat(40), '[bot]', 'x[bot', 'x[BOT]', 'a\nb', 'a[bot][bot]']) {
    assert.deepEqual(h.engine.trustBot(h.P, bad), { error: 'This is not the login of a GitHub account or bot.' }, JSON.stringify(bad));
  }
  assert.equal(h.engine.state(h.P).settings.trustedBots.length, 3);
  h.cleanup();
});

test('a consent given or taken back makes the project read its folders\' preflights again, and no other project\'s', async () => {
  const h = createRig();
  h.enable();
  const read = () => h.names('preflight').filter((call) => call[1] === h.P).length;
  h.job({ seq: 1, stage: 'spec' });
  await h.settle();
  assert.equal(read(), 1);
  h.job({ seq: 2, stage: 'spec' });
  await h.settle();
  assert.equal(read(), 1, 'a preflight is kept for 10 minutes');
  await h.engine.preflight('other', '/elsewhere');
  assert.deepEqual(h.engine.consent(h.P, 'unprotected', 'Proj'), { ok: true });
  h.job({ seq: 3, stage: 'spec' });
  await h.settle();
  assert.equal(read(), 2, 'the consent made the project read its folder again');
  h.engine.revoke(h.P, 'unprotected');
  h.job({ seq: 4, stage: 'spec' });
  await h.settle();
  assert.equal(read(), 3);
  h.cleanup();
});

test('a check command or a base branch saved for a folder makes the project read its preflights again, and no other setting does', async () => {
  const h = createRig();
  h.enable();
  const read = () => h.names('preflight').filter((call) => call[1] === h.P).length;
  const folder = '/work/repo';
  h.job({ seq: 1, stage: 'spec' });
  await h.settle();
  assert.equal(read(), 1);
  assert.equal(h.engine.saveSettings(h.P, { issueLabel: 'ship', concurrency: 2 }).ok, true);
  h.job({ seq: 2, stage: 'spec' });
  await h.settle();
  assert.equal(read(), 1, 'a setting the preflight does not read keeps what was read');
  assert.equal(h.engine.saveSettings(h.P, { folders: { [folder]: { checkCommand: 'npm test' } } }).ok, true);
  h.job({ seq: 3, stage: 'spec' });
  await h.settle();
  assert.equal(read(), 2, 'a check command set in a folder is read again at the next use');
  assert.equal(h.engine.saveSettings(h.P, { folders: { [folder]: { checkCommand: 'npm test' } } }).ok, true);
  assert.equal(h.engine.saveSettings(h.P, { folders: { [folder]: { checkCommand: 'npm test', setupCommand: 'npm ci' } } }).ok, true);
  h.job({ seq: 4, stage: 'spec' });
  await h.settle();
  assert.equal(read(), 2, 'the same command, and a setting of the folder that the preflight does not read, change nothing');
  assert.equal(h.engine.saveSettings(h.P, { folders: { [folder]: { checkCommand: 'npm test', baseBranch: 'develop' } } }).ok, true);
  h.job({ seq: 5, stage: 'spec' });
  await h.settle();
  assert.equal(read(), 3, 'a base branch set in a folder is read again too');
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

