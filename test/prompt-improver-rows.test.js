// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the prompt improver's settings (shared/prompt-improver-rows).
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shared/src/prompt-improver-rows.ts');

test('the improver says what it does, names every row and whose its prompt is', () => {
  assert.match(M.IMPROVER_INTRO, /Nothing is sent for you\.$/);
  for (const row of Object.values(M.IMPROVER)) assert.ok(row.label);
  assert.equal(M.templateOwner(true), 'Yours');
  assert.equal(M.templateOwner(false), 'The default one');
});
