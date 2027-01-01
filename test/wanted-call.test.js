// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { calledAt } = require('../shared/src/wanted-call.ts');

const at = (minute) => `2026-12-01T10:0${minute}:00.000Z`;
const calls = [
  { id: 'a', at: at(1) },
  { id: 'b', at: at(3) },
];

test('the call with that id, whenever it was', () => {
  assert.equal(calledAt(calls, { id: 'a', at: at(9) }), 'a');
});

test('else the last one made before that time, and none before the first', () => {
  assert.equal(calledAt(calls, { id: 'x', at: at(2) }), 'a');
  assert.equal(calledAt(calls, { id: 'x', at: at(4) }), 'b');
  assert.equal(calledAt(calls, { id: 'x', at: at(0) }), undefined);
  assert.equal(calledAt(calls, { id: 'x', at: '' }), undefined);
  assert.equal(calledAt([], { id: 'x', at: at(4) }), undefined);
});
