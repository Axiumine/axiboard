// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is said beside a template of a scheduled task.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { templateNote } = require(srcPaths.file('shared/src/schedule-templates.ts'));

const note = (more) => templateNote({ off: false, checking: false, plain: false, own: false, ...more });

test('it says what the template asks, or that the prompt is the user’s now', () => {
  assert.match(note({}), /^It asks the agent to change nothing\./);
  assert.match(note({ own: true }), /^The prompt is not the template’s as written/);
});

test('it says what is being checked, and why no condition was added', () => {
  assert.match(note({ checking: true }), /Checking what can be watched here…$/);
  assert.match(note({ plain: true }), /GitHub or GitLab cannot be checked here, so the template adds no condition\.$/);
  assert.match(note({ plain: true, off: true }), /Conditions are off in Settings › Features, so the template adds no condition\.$/);
});
