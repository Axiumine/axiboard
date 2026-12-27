// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// testing/compiler-worker.js: a test that fakes worker_threads.Worker can still require a module that tsx has to compile.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { spawnEnv } = require('../testing/spawn-env');

test('a module compiled while a fake Worker is in place does not leave the process waiting for ever', () => {
  // With no cache of tsx's, the module is compiled for sure; without the helper, this never ends.
  const result = spawnSync(process.execPath, [path.join(__dirname, 'fixtures', 'hang', 'fake-worker.fixture.js')], {
    env: spawnEnv({ ...process.env, TSX_DISABLE_CACHE: '1' }),
    encoding: 'utf8',
    timeout: 60000,
  });
  assert.equal(result.error, undefined, 'the process was not killed for hanging');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'required');
});
