// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AGE_CHOICES, NEW_FORM, chosenParts, formDay, partLines, togglePart, withAge } from '../../../src/views/database/old-data-form';

const old = { actions: 3, sessions: 1, reviews: 0, jobs: 0, phases: 2, todos: 0 };

test('how old is chosen from the same ages as everywhere', () => {
  assert.deepEqual(AGE_CHOICES[0], { id: '1', title: '1 month' });
  assert.equal(formDay(NEW_FORM, new Date(2026, 5, 15)), '2026-03-15');
  assert.equal(formDay(withAge(NEW_FORM, '12'), new Date(2026, 5, 15)), '2025-06-15');
});

test('a part is left out, then taken again', () => {
  const without = togglePart(NEW_FORM, 'plan');
  assert.deepEqual(without.left, ['plan']);
  assert.deepEqual(togglePart(without, 'plan').left, []);
});

test('each part says how much it has; one with nothing cannot be chosen', () => {
  assert.deepEqual(
    partLines(NEW_FORM, old, false).map((line) => [line.line, line.checked, line.disabled]),
    [
      ['Activity: 3 actions in 1 session', true, false],
      ['Software factory: nothing that old', false, true],
      ['Plan archive: 2 phases', true, false],
    ],
  );
  const counting = partLines(togglePart(NEW_FORM, 'activity'), null, false);
  assert.deepEqual(
    counting.map((line) => [line.line, line.checked]),
    [
      ['Activity: counting…', false],
      ['Software factory: counting…', true],
      ['Plan archive: counting…', true],
    ],
  );
  assert.equal(partLines(NEW_FORM, old, true)[0]?.disabled, true);
});

test('only what is chosen and has something is deleted', () => {
  assert.deepEqual(chosenParts(NEW_FORM, old), { parts: ['activity', 'plan'], counts: ['3 actions in 1 session', '2 phases'] });
  assert.deepEqual(chosenParts(togglePart(NEW_FORM, 'plan'), old).parts, ['activity']);
  assert.deepEqual(chosenParts(NEW_FORM, null), { parts: [], counts: [] });
});
