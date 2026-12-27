// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-settings.ts that test/remote-settings.test.js leaves out: a patch that cannot be
// turned into JSON to measure it.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

require(srcPaths.file('remote-settings'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

test('a patch that cannot be written as JSON is refused, not measured', async () => {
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
  assert.deepEqual(await api.call('set-global-settings', [loop]), { error: 'Wrong parameter 1 for set-global-settings' });
  assert.deepEqual(await api.call('set-global-settings', [{ size: 1n }]), { error: 'Wrong parameter 1 for set-global-settings' });
  assert.deepEqual(calls, []);
});
