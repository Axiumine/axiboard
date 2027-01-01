// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEW_FORM, chosenParts, dayProblem, formDay, formFields, formFrom } from '../../../src/views/database/old-data-form';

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
  const counting = formFields({ months: 1, own: null, left: ['activity'] }, null, now);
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
  assert.deepEqual(formFrom({ months: '6', activity: true, factory: false, plan: false }), { months: 6, own: null, left: ['factory', 'plan'] });
  assert.deepEqual(formFrom({ months: 'day', day: '2026-01-31' }), { months: null, own: '2026-01-31', left: [] });
});

test("a day of one's own starts at the usual age, is written as YYYY-MM-DD and leaves the last days", () => {
  const own = formFrom({ months: 'day' });
  assert.equal(formDay(own, now), '2026-03-15');
  assert.equal(dayProblem(own, now), '');
  const [age, day] = formFields(own, old, now);
  assert.deepEqual([age?.value, day?.id, day?.value], ['day', 'day', '2026-03-15']);
  for (const written of ['', 'last week', '2026-13-40', '2026-02-30', '2026-2-3', '2026-06-14']) assert.match(dayProblem({ ...own, own: written }, now), /no later than 2026-06-08/);
  assert.equal(formFields({ ...own, own: 'x' }, old, now)[0]?.help, 'Write a day as YYYY-MM-DD, no later than 2026-06-08.');
});

test('only what is chosen and has something is deleted', () => {
  assert.deepEqual(chosenParts(NEW_FORM, old), { parts: ['activity', 'plan'], counts: ['3 actions in 1 session', '2 phases'] });
  assert.deepEqual(chosenParts({ months: 3, own: null, left: ['plan'] }, old).parts, ['activity']);
  assert.deepEqual(chosenParts(NEW_FORM, null), { parts: [], counts: [] });
});
