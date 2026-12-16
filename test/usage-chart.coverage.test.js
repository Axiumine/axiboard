// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/usage-chart.test.js leaves out of shared/src/usage-chart.ts: the key an owner's colour is kept under.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { ownerKey } = require(srcPaths.file('shared/src/usage-chart.ts'));

test('ownerKey tells a task from a session with the same id', () => {
  assert.equal(ownerKey({ kind: 'task', id: 'a1' }), 'task:a1');
  assert.equal(ownerKey({ kind: 'session', id: 'a1' }), 'session:a1');
});
