// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/earlier-messages.ts, loaded from its source: the choices of the
// earlier-messages button and the press on it.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shared/src/earlier-messages.ts');

test('the choices go up ten at a time, to a hundred, the last one all that are left', () => {
  assert.deepEqual(M.earlierChoices(519), [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  assert.deepEqual(M.earlierChoices(37), [10, 20, 30, 37]);
  assert.deepEqual(M.earlierChoices(4), [4]);
  assert.deepEqual(M.earlierChoices(0), []);
});

test('a press picks a choice by how far up it went, and is called off far enough below', () => {
  const choices = M.earlierChoices(37);
  assert.equal(M.earlierChoiceAt(choices, 0), 10);
  assert.equal(M.earlierChoiceAt(choices, M.EARLIER_STEP_PX), 20);
  assert.equal(M.earlierChoiceAt(choices, M.EARLIER_STEP_PX * 50), 37);
  assert.equal(M.earlierChoiceAt(choices, -(M.EARLIER_CANCEL_PX - 1)), 10);
  assert.equal(M.earlierChoiceAt(choices, -M.EARLIER_CANCEL_PX), null);
  assert.equal(M.earlierChoiceAt([], 100), null);
  assert.equal(M.earlierChoiceAt(choices, NaN), null);
});

test('the label says message in the singular for one', () => {
  assert.equal(M.earlierLabel(1), 'Load 1 earlier message');
  assert.equal(M.earlierLabel(20), 'Load 20 earlier messages');
});
