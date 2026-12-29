// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEW_FORM, chosenParts, formDay, formFields, formFrom } from '../../../src/views/database/old-data-form';

const old = { actions: 3, sessions: 1, reviews: 0, jobs: 0, phases: 2, todos: 0 };
const now = new Date(2026, 5, 15);

test('how old is chosen from the same ages as everywhere', () => {
  assert.equal(formDay(NEW_FORM, now), '2026-03-15');
  assert.equal(formDay({ ...NEW_FORM, months: 12 }, now), '2025-06-15');
});

test('the fields are the age and a switch for each part, with how much it has', () => {
  const [age, ...parts] = formFields(NEW_FORM, old, now);
  assert.equal(age?.help, 'Before 2026-03-15');
  assert.equal(age.value, '3');
  assert.deepEqual(
    parts.map((field) => [field.id, field.label, field.value]),
    [
      ['activity', 'Activity: 3 actions in 1 session', true],
      ['factory', 'Software factory: nothing that old', true],
      ['plan', 'Plan archive: 2 phases', true],
    ],
  );
  const counting = formFields({ months: 1, left: ['activity'] }, null, now);
  assert.deepEqual(
    counting.slice(1).map((field) => [field.label, field.value]),
    [
      ['Activity: counting…', false],
      ['Software factory: counting…', true],
      ['Plan archive: counting…', true],
    ],
  );
});

test('the values of the fields say what is chosen', () => {
  assert.deepEqual(formFrom({ months: '6', activity: true, factory: false, plan: false }), { months: 6, left: ['factory', 'plan'] });
});

test('only what is chosen and has something is deleted', () => {
  assert.deepEqual(chosenParts(NEW_FORM, old), { parts: ['activity', 'plan'], counts: ['3 actions in 1 session', '2 phases'] });
  assert.deepEqual(chosenParts({ months: 3, left: ['plan'] }, old).parts, ['activity']);
  assert.deepEqual(chosenParts(NEW_FORM, null), { parts: [], counts: [] });
});
