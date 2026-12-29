// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { isList, isRecord } = require('../shared/src/is-record.ts');

test('an object can be read, anything else cannot', () => {
  assert.deepEqual([{}, [], null, undefined, 'a', 1].map(isRecord), [true, true, false, false, false, false]);
  assert.deepEqual([[], {}, 'a', null].map(isList), [true, false, false, false]);
});
