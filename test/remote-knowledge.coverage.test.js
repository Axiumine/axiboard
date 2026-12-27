// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-knowledge.ts that test/remote-knowledge.test.js leaves out: arguments that cannot be
// turned into JSON to measure them.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

require(srcPaths.file('remote-knowledge'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

test('the arguments of a query that cannot be written as JSON are refused, not measured', async () => {
  const calls = [];
  const api = createRemoteApi({
    getHandler: () => ({
      fn: (...args) => {
        calls.push(args);
        return { ok: true };
      },
    }),
  });
  const loop = {};
  loop.self = loop;
  assert.deepEqual(await api.call('knowledge-query', ['p1', '/code/api', 'trace_path', loop]), { error: 'Wrong parameter 4 for knowledge-query' });
  assert.deepEqual(await api.call('knowledge-query', ['p1', '/code/api', 'trace_path', { depth: 1n }]), { error: 'Wrong parameter 4 for knowledge-query' });
  assert.deepEqual(calls, []);
});
