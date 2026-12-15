// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The modules that hold types only. Nothing imports them as values (`import type` is erased), so a run that never
// loads them reads every line of them as not run; loading them once is their whole behaviour.
const test = require('node:test');
const assert = require('node:assert/strict');

test('the type-only modules load and export no value', () => {
  assert.deepEqual(Object.keys(require('../src/common/genui-types.ts')), []);
  assert.deepEqual(Object.keys(require('../src/common/ipc/types.ts')), []);
});
