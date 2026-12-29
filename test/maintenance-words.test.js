// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is asked and said when old data is deleted or the database compacted (shared/src/maintenance-text.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { OLD_DATA_WARNING, notCompactedText, oldDataQuestion, oldPartLine } = require(srcPaths.file('shared/src/maintenance-text'));

test('a part says how much there is of it, or that it is counted', () => {
  assert.equal(oldPartLine('Activity', null), 'Activity: counting…');
  assert.equal(oldPartLine('Activity', ''), 'Activity: nothing that old');
  assert.equal(oldPartLine('Activity', '1 review'), 'Activity: 1 review');
});

test('deleting asks first, with what goes', () => {
  assert.deepEqual(oldDataQuestion('2026-01-02', ['1 job', '2 todos']), { title: 'Delete what is from before 2026-01-02?', text: `1 job, 2 todos.\n\n${OLD_DATA_WARNING}`, yes: 'Delete' });
});

test('a refusal to compact keeps its reason', () => {
  assert.equal(notCompactedText('It is busy'), 'It was not compacted. It is busy');
});

const { OLD_DATA_AGES, OLD_DATA_HELP, OLD_DATA_PARTS, USUAL_AGE, compactedText, deletedText, oldPartText, projectSpaceText, spaceText } = require(srcPaths.file('shared/src/maintenance-text'));

const MB = 1024 * 1024;
const part = (name, bytes) => ({ part: name, bytes });
const old = (change) => ({ actions: 0, sessions: 0, reviews: 0, jobs: 0, phases: 0, todos: 0, ...change });

test('the database says its size, what of it is empty and what fills it, the small parts together', () => {
  const parts = [part('search', 142 * MB), part('sessions', 37 * MB), part('plans', 100 * 1024), part('other', 2 * MB)];
  assert.equal(spaceText({ bytes: 200 * MB, freeBytes: 0, parts }), '200 MB: search index 142 MB, sessions 37 MB, the rest 2 MB.');
  assert.equal(spaceText({ bytes: 200 * MB, freeBytes: 60 * MB, parts: [part('activity', 3 * MB)] }), '200 MB, at least 60 MB of it empty: activity 3 MB.');
  assert.equal(spaceText({ bytes: 500 * 1024, freeBytes: 100, parts: [part('other', 5 * MB), part('plans', 10)] }), '500 KB.');
  assert.equal(compactedText({ before: 3 * 1024 * MB, after: 2 * 1024 * MB }), 'It took 3.00 GB, now 2.00 GB.');
  assert.equal(projectSpaceText(5 * MB), "About 5 MB of the database: the activity, the factory's jobs and the plan. The texts of its sessions are not counted.");
});

test('old data is counted part by part, and what was deleted said in one line', () => {
  assert.equal(oldPartText('activity', old({ actions: 1200, sessions: 1, reviews: 2 })), '1,200 actions in 1 session, 2 reviews');
  assert.equal(oldPartText('factory', old({ jobs: 1 })), '1 job');
  assert.equal(oldPartText('factory', old()), '');
  assert.equal(oldPartText('plan', old({ phases: 2 })), '2 phases');
  assert.equal(deletedText(old()), 'There was nothing to delete.');
  assert.equal(deletedText(old({ actions: 3, sessions: 2, jobs: 1, todos: 4 })), 'Deleted 3 actions in 2 sessions, 1 job, 4 todos.');
});

test('the choices of what to delete: the ages, three months to start with, and the three parts', () => {
  assert.deepEqual(
    OLD_DATA_AGES.map(({ months }) => months),
    [1, 3, 6, 12],
  );
  assert.equal(USUAL_AGE, 3);
  assert.deepEqual(
    OLD_DATA_PARTS.map(({ part: name, label }) => [name, label]),
    [
      ['activity', 'Activity'],
      ['factory', 'Software factory'],
      ['plan', 'Plan archive'],
    ],
  );
  assert.match(OLD_DATA_HELP, /from before a day you choose/);
});
