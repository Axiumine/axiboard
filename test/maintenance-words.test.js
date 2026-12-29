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
