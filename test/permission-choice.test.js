// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The permission mode as it is asked about (shared/src/permission-choice.ts): which one the step selects, for whom, and
// what keeps Auto from being suggested. The desktop app and Axiboard Server show it.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { claudeNote, modeName, permissionNow, stepChoices } = require(paths.file('shared/src/permission-choice.ts'));

const labels = (mode) => stepChoices(mode).map(({ label }) => label);

test('Auto is suggested at the first start with none saved, and nowhere else', () => {
  const asked = (saved, isFirstTime, note = '') => permissionNow({ saved, chosen: undefined, isFirstTime, note });
  assert.deepEqual(asked(undefined, true), { current: null, isToChoose: true, picked: 'auto' });
  assert.deepEqual(asked(undefined, true, 'too old'), { current: null, isToChoose: true, picked: undefined });
  assert.deepEqual(asked(undefined, false), { current: null, isToChoose: false, picked: null });
  assert.deepEqual(asked(null, true), { current: null, isToChoose: false, picked: null });
  assert.deepEqual(asked('plan', true), { current: 'plan', isToChoose: false, picked: 'plan' });
  assert.equal(permissionNow({ saved: 'plan', chosen: null, isFirstTime: false, note: '' }).picked, null);
});

test('what keeps Auto from being suggested', () => {
  assert.match(claudeNote({ state: 'fix' }), /was not found/);
  assert.match(claudeNote({ state: 'ok', version: '2.1.344' }), /needs Claude Code 2\.1\.345 or newer, and this computer has 2\.1\.344/);
  assert.equal(claudeNote({ state: 'ok', version: '2.1.345' }), '');
  assert.equal(claudeNote({ state: 'unknown' }), '');
  assert.equal(claudeNote(undefined), '');
});

test('the four modes, and the one there was if it is another', () => {
  const four = ['Auto', 'Manual', 'Accept edits', 'Bypass'];
  assert.deepEqual(labels(undefined), four);
  assert.deepEqual(labels('default'), four);
  assert.deepEqual(labels(null), [...four, "Claude Code's own setting"]);
  assert.deepEqual(labels('plan'), [...four, 'Plan Mode']);
  assert.deepEqual(labels('from-the-future'), four);
  assert.deepEqual([modeName('acceptEdits'), modeName('plan'), modeName(null), modeName('from-the-future')], ['Accept edits', 'Plan Mode', "Claude Code's own setting", 'from-the-future']);
});
