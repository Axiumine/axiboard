// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const fields = require('../shared/src/git-graph-settings-fields.ts');

test('every setting of the Git Graph has one key and a label', () => {
  const lists = [fields.DISPLAY_SWITCHES, fields.OPEN_SWITCHES, fields.FETCH_SWITCHES, fields.GLOBAL_CHOICES, fields.GLOBAL_SWITCHES, fields.GLOBAL_COUNTS];
  const keys = lists.flatMap((list) => list.map(([key]) => key));
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(lists.every((list) => list.every(([, label]) => label)));
  assert.ok([fields.COMMIT_ORDERS, ...fields.GLOBAL_CHOICES.map(([, , options]) => options)].every((options) => options.length > 1));
});
