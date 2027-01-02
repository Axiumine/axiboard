// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The permission mode as the first steps ask about it (shared/src/first-steps.ts): which one the step selects, for whom,
// and what keeps Auto from being suggested. The desktop app and Axiboard Server show it.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { choicesWith, nameOfMode, noteOn, permissionNow } = require(paths.file('shared/src/first-steps.ts'));

const labels = (mode) => choicesWith(mode).map(({ label }) => label);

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
  assert.match(noteOn({ state: 'fix' }), /was not found/);
  assert.match(noteOn({ state: 'ok', version: '2.1.344' }), /needs Claude Code 2\.1\.345 or newer, and this computer has 2\.1\.344/);
  assert.equal(noteOn({ state: 'ok', version: '2.1.345' }), '');
  assert.equal(noteOn({ state: 'unknown' }), '');
  assert.equal(noteOn(undefined), '');
});

test('the four modes, and the one there was if it is another', () => {
  const four = ['Auto', 'Manual', 'Accept edits', 'Bypass'];
  assert.deepEqual(labels(undefined), four);
  assert.deepEqual(labels('default'), four);
  assert.deepEqual(labels(null), [...four, "Claude Code's own setting"]);
  assert.deepEqual(labels('plan'), [...four, 'Plan Mode']);
  assert.deepEqual(labels('from-the-future'), four);
  assert.deepEqual([nameOfMode('acceptEdits'), nameOfMode('plan'), nameOfMode(null), nameOfMode('from-the-future')], ['Accept edits', 'Plan Mode', "Claude Code's own setting", 'from-the-future']);
});
