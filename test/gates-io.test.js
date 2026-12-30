// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/gates/io.ts: what the gate scripts share.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('../testing/gate-fixtures');

const load = () => loadScript('gates/io.ts');

test('byCodePoint orders by code point, not by locale', async () => {
  const { byCodePoint } = await load();
  assert.equal(byCodePoint('a', 'a'), 0);
  assert.equal(byCodePoint('a', 'b'), -1);
  assert.equal(byCodePoint('b', 'a'), 1);
  assert.deepEqual(['b', 'a', 'B', '_', 'A'].sort(byCodePoint), ['A', 'B', '_', 'a', 'b']);
});

test('STDIO writes a line to stdout, and one to stderr', async (t) => {
  const { STDIO } = await load();
  const stdout = t.mock.method(process.stdout, 'write', () => true);
  const stderr = t.mock.method(process.stderr, 'write', () => true);
  STDIO.out('hello');
  STDIO.err('oh');
  const outputs = [...stdout.mock.calls];
  const errors = [...stderr.mock.calls];
  stdout.mock.restore();
  stderr.mock.restore();
  assert.deepEqual(
    outputs.map((call) => call.arguments[0]),
    ['hello\n'],
  );
  assert.deepEqual(
    errors.map((call) => call.arguments[0]),
    ['oh\n'],
  );
});
