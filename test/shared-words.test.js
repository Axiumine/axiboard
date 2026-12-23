// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Words the desktop and the companion apps share: turning the merge queue on and off, the sections of the activity's
// history, the copies of memory.md, and how often a skill was used.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const queue = require(srcPaths.file('shared/src/merge-queue-text.ts'));
const activity = require(srcPaths.file('shared/src/activity-text.ts'));
const catalog = require(srcPaths.file('shared/src/command-catalog-model.ts'));

const repository = (more = {}) => ({ branch: 'main', check: 'npm test', gate: 'npm test', ownConfig: null, noHooks: null, shared: null, ...more });

test('the queue can be turned on with a branch and a check, its own file\'s included', () => {
  assert.equal(queue.canTurnOn(repository()), true);
  assert.equal(queue.canTurnOn(repository({ check: '', ownConfig: '[checks]' })), true);
  assert.equal(queue.canTurnOn(repository({ check: '' })), false);
  assert.equal(queue.canTurnOn(repository({ branch: null })), false);
});

test('what checks the batches is said with its file or its command, on the computer the app names', () => {
  assert.deepEqual(queue.gateText(repository(), 'the computer'), { text: 'Each batch is checked on the computer with this command:', code: 'npm test' });
  assert.equal(queue.gateText(repository({ ownConfig: '[checks]' }), 'this computer').code, '[checks]');
  assert.equal(queue.gateText(repository({ check: '' }), 'this computer').code, null);
});

test('the three ways to land name the branch', () => {
  assert.deepEqual(queue.landingChoices(repository(), 'integration').map(choice => choice.landing), ['direct', 'approve', 'integration']);
  assert.ok(queue.landingChoices(repository({ branch: null }), 'integration')[0].label.includes('the default branch'));
});

test('a queue another project has on already says so, and what the choice changes for it', () => {
  const shared = { projects: ['Shop', 'Till'], landing: 'direct' };
  assert.equal(queue.sharedText(repository(), 'direct'), null);
  assert.ok(!queue.sharedText(repository({ shared }), 'direct').includes('changes it'));
  assert.ok(queue.sharedText(repository({ shared }), 'approve').includes('changes it for Shop, Till too'));
});

test('what turning it on writes and does, a line each', () => {
  const first = (more, landing = 'direct') => queue.turnOnEffects(repository(more), landing, 'integration');
  assert.equal(first({})[0], 'Writes .mq.toml in the main folder, kept out of git, and two git hooks in the repository.');
  assert.equal(first({ ownConfig: '[checks]' })[0], 'Installs two git hooks in the repository.');
  assert.deepEqual(first({ noHooks: 'No hooks here.' }).slice(0, 2), ['Writes .mq.toml in the main folder, kept out of git.', 'No hooks here.']);
  assert.equal(first({ noHooks: 'No hooks here.', ownConfig: '[checks]' })[0], 'No hooks here.', 'it writes nothing');
  assert.ok(first({ branch: null })[1].includes('the target branch'));
  assert.ok(first({}, 'integration').includes('Creates the branch integration on origin, if it is not there.'));
  assert.ok(first({ shared: { projects: ['Shop'], landing: 'direct' } }).at(-1).includes('once no project'));
});

test('turning it off says who keeps it on, and the commits that will not land', () => {
  const ask = (states, sharedWith = []) => queue.turnOffQuestion({ items: states.map((state, id) => ({ id, state })), sharedWith });
  assert.ok(ask([], ['Shop']).includes('stays on for Shop'));
  assert.ok(!ask(['landed']).includes('waiting'));
  assert.ok(ask(['queued']).includes('1 commit is waiting'));
  assert.ok(ask(['queued', 'verifying']).includes('2 commits are waiting'));
});

test('a section of the history says what it needs when that is off', () => {
  const settings = (more = {}) => ({ index: true, review: true, ...more });
  assert.equal(activity.historyUnavailable('summary', null), null, 'nothing is known yet: everything is on');
  assert.equal(activity.historyUnavailable('prd', settings({ index: false })), null);
  assert.match(activity.historyUnavailable('summary', settings({ index: false })), /index of the actions/);
  assert.match(activity.historyUnavailable('signals', settings({ review: false })), /^Needs ".+", which is off\.$/);
  assert.equal(activity.historyUnavailable('signals', settings()), null);
  assert.equal(activity.historyUnavailable('sessions', settings()), null);
});

test('bringing back a copy of memory.md says what is lost, or that the file is not there', () => {
  assert.match(activity.restoreMemoryText(null, 1, 'today'), /^memory\.md is not there\. Bring back the copy of today \(1 line\)\?$/);
  assert.match(activity.restoreMemoryText(12, 10, 'today'), /^Replace memory\.md \(12 lines\) with the copy of today \(10 lines\)\?/);
});

test('how often a skill was used, and when last', () => {
  const now = Date.UTC(2026, 11, 23, 12);
  const ago = ms => catalog.usageText({ count: 2, lastUsedAt: now - ms }, now);
  assert.equal(catalog.usageText(undefined, now), 'Not tracked');
  assert.equal(catalog.usageText({ count: 0 }, now), 'Not used');
  assert.equal(catalog.usageText({ count: 1 }, now), 'Used 1 time');
  assert.equal(ago(5_000), 'Used 2 times · last just now');
  assert.equal(ago(60_000), 'Used 2 times · last 1 minute ago');
  assert.equal(ago(3 * 3_600_000), 'Used 2 times · last 3 hours ago');
  assert.equal(ago(24 * 3_600_000), 'Used 2 times · last 1 day ago');
});
