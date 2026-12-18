// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A test that never ends, or a file that leaves a server open, ends the run with a failure or an exit, and does not
// hang it (testing/node-test-flags.mjs, passed to `node --test` by testing/run-node-tests.mjs).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const fixture = (name) => path.join(__dirname, 'fixtures', 'hang', `${name}.fixture.js`);

/** `node --test` on a fixture with the suite's flags, the limit made short; killed after 20 s if it hangs. */
function runFixture(name) {
  return import('../testing/node-test-flags.mjs').then(({ TEST_FLAGS }) => {
    const started = Date.now();
    // Inside a test run, NODE_TEST_CONTEXT would make this `node --test` a child of that run, not a run of its own.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ['--test', ...TEST_FLAGS, '--test-timeout=1000', fixture(name)], {
      cwd: root, env, encoding: 'utf8', timeout: 20000,
    });
    return { result, seconds: (Date.now() - started) / 1000, out: `${result.stdout}\n${result.stderr}` };
  });
}

test('the suite runs with a limit for a test and exits when a file is done', async () => {
  const { TEST_FLAGS, TEST_TIMEOUT_MS } = await import('../testing/node-test-flags.mjs');
  assert.deepEqual(TEST_FLAGS, [`--test-timeout=${TEST_TIMEOUT_MS}`, '--test-force-exit']);
  assert.ok(TEST_TIMEOUT_MS >= 60000, 'a limit under a minute would fail a slow test on a loaded runner');
  const runner = fs.readFileSync(path.join(root, 'testing', 'run-node-tests.mjs'), 'utf8');
  assert.match(runner, /'--test', \.\.\.TEST_FLAGS, \.\.\.flags/, 'the runner gives the flags to node --test, before the ones it was given');
});

test('a test that never ends fails with a timeout, and the file goes on', async () => {
  const { result, seconds, out } = await runFixture('never-ends');
  assert.equal(result.error, undefined, 'the run was not killed for hanging');
  assert.equal(result.status, 1);
  assert.match(out, /test timed out after 1000ms/);
  assert.match(out, /comes after it/);
  assert.ok(seconds < 15, `ended in ${seconds} s`);
});

test('a file that leaves a server open exits when its tests are done', async () => {
  const { result, seconds } = await runFixture('leaves-a-server');
  assert.equal(result.error, undefined, 'the run was not killed for hanging');
  assert.equal(result.status, 0);
  assert.ok(seconds < 15, `ended in ${seconds} s`);
});

test('the limit is for one test: a file of short tests may take longer than it', async () => {
  const { result, out } = await runFixture('many-short-tests');
  assert.equal(result.status, 0, out);
});
