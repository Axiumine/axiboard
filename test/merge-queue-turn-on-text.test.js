// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is said before a merge queue is turned on or off (shared/src/merge-queue-text.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const text = require(paths.file('shared/src/merge-queue-text'));

const repository = (more = {}) => ({ root: '/work/shop', branch: 'main', check: 'npm test', gate: 'cd shop && npm test', ownConfig: null, noHooks: null, shared: null, ...more });
const NONE = 'This repository has hooks of its own.';

test("it can be turned on with a branch to start from and a check, its own file's too", () => {
  assert.equal(text.canTurnOn(repository()), true);
  assert.equal(text.canTurnOn(repository({ branch: null })), false);
  assert.equal(text.canTurnOn(repository({ check: '' })), false);
  assert.equal(text.canTurnOn(repository({ check: '', ownConfig: '[gate]' })), true);
});

test("what checks the batches is the command found, the repository's own file, or nothing yet", () => {
  assert.deepEqual(text.gateText(repository(), 'this computer'), { text: 'Each batch is checked on this computer with this command:', code: 'cd shop && npm test' });
  const own = text.gateText(repository({ ownConfig: '[gate]' }), 'the computer');
  assert.match(own.text, /its own \.mq\.toml.*run on the computer\.$/);
  assert.equal(own.code, '[gate]');
  const none = text.gateText(repository({ check: '', gate: '' }), 'the computer');
  assert.match(none.text, /^No command that checks this repository was found/);
  assert.equal(none.code, null);
});

test('the ways commits can land name the branch, or say it is the default one', () => {
  assert.deepEqual(text.landingChoices(repository(), 'merge-queue'), [
    { landing: 'direct', label: 'Land on main by itself' },
    { landing: 'approve', label: 'Check, then wait for your yes before landing on main' },
    { landing: 'integration', label: 'Land on the branch merge-queue first, and take it to main with one pull request' },
  ]);
  assert.equal(text.landingChoices(repository({ branch: null }), 'merge-queue')[0].label, 'Land on the default branch by itself');
});

test('a repository whose queue is on for other projects says so, and whether the choice changes theirs', () => {
  const shared = { projects: ['Shop', 'Site'], landing: 'direct' };
  assert.equal(text.sharedText(repository(), 'direct'), null);
  assert.match(text.sharedText(repository({ shared }), 'direct'), /^The queue of this repository is on for Shop, Site: .* sessions\.$/);
  assert.match(text.sharedText(repository({ shared }), 'approve'), /changes it for Shop, Site too\.$/);
});

test('the effects say what is written, what the hooks stop and what turning it off takes back', () => {
  const lines = text.turnOnEffects(repository(), 'direct', 'merge-queue');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'Writes .mq.toml in the main folder, kept out of git, and two git hooks in the repository.');
  assert.match(lines[1], /^The hooks stop a direct push to main,/);
  assert.equal(lines[3], 'Turning the queue off takes back what was written.');
  assert.match(text.turnOnEffects(repository({ branch: null }), 'approve', 'merge-queue')[1], /push to the target branch,/);

  const integration = text.turnOnEffects(repository({ shared: { projects: ['Shop'], landing: 'direct' } }), 'integration', 'merge-queue');
  assert.match(integration[1], /push to merge-queue,/);
  assert.equal(integration[2], 'Creates the branch merge-queue on origin, if it is not there.');
  assert.match(integration[4], /once no project of this repository has it on\.$/);
});

test('a repository with a file or hooks of its own gets only what is missing', () => {
  const first = (more) => text.turnOnEffects(repository(more), 'direct', 'merge-queue')[0];
  assert.equal(first({ ownConfig: '[gate]' }), 'Installs two git hooks in the repository.');
  assert.equal(first({ noHooks: NONE }), 'Writes .mq.toml in the main folder, kept out of git.');
  assert.equal(first({ ownConfig: '[gate]', noHooks: NONE }), NONE);
});

test('before it is turned off, the question names who keeps it on and the commits that will not land', () => {
  const state = (items, sharedWith = []) => ({ items: items.map((one) => ({ state: one })), sharedWith });
  assert.equal(text.turnOffQuestion(state(['landed'])), 'Turn off the merge queue of this project? Its hooks and its .mq.toml are taken back, and sessions push again as before.');
  assert.match(text.turnOffQuestion(state(['queued'])), /\? 1 commit is waiting: it will not land\. .* as before\.$/);
  assert.match(text.turnOffQuestion(state(['queued', 'verifying'])), /\? 2 commits are waiting: they will not land\./);
  assert.match(text.turnOffQuestion(state(['queued'], ['Shop'])), /The queue stays on for Shop, which has the same repository/);
});
