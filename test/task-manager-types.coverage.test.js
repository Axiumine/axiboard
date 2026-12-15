// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// views/task-manager/types.ts holds only types: loaded as a module it has nothing at run time.
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

test('the task manager types module has no run-time exports', () => {
  const types = require(srcPaths.file('src/renderer/views/task-manager/types'));
  assert.deepEqual(Object.keys(types), []);
});
