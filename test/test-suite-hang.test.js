// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A test that never ends fails after the limit and does not hang the run, and no test is left out to get there
// (testing/node-test-flags.mjs, passed to `node --test` by testing/run-node-tests.mjs).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const fixture = (name) => path.join(__dirname, 'fixtures', 'hang', `${name}.fixture.js`);

/** `node --test` on a fixture with the suite's flags, the limit made short; killed after 20 s if it hangs. */
function runFixture(name, extra = {}) {
  return import('../testing/node-test-flags.mjs').then(({ TEST_FLAGS }) => {
    const started = Date.now();
    // Inside a test run, NODE_TEST_CONTEXT would make this `node --test` a child of that run, not a run of its own.
    const env = { ...process.env, ...extra };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ['--test', ...TEST_FLAGS, '--test-timeout=1000', fixture(name)], {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 60_000,
    });
    return { result, seconds: (Date.now() - started) / 1000, out: `${result.stdout}\n${result.stderr}` };
  });
}

test('the suite runs with a limit for a test, and never ends a file before its tests have run', async () => {
  const { TEST_FLAGS, TEST_TIMEOUT_MS, HANG_GUARD } = await import('../testing/node-test-flags.mjs');
  assert.deepEqual(TEST_FLAGS, [`--test-timeout=${TEST_TIMEOUT_MS}`, `--require=${HANG_GUARD}`]);
  assert.ok(fs.existsSync(HANG_GUARD));
  assert.ok(!TEST_FLAGS.includes('--test-force-exit'), '--test-force-exit leaves tests out without saying so');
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

test('the limit is for one test: a file of short tests may take longer than it', async () => {
  const { result, out } = await runFixture('many-short-tests');
  assert.equal(result.status, 0, out);
});

test('a file that stays open once its tests are done fails, is named, and no test is left out', async () => {
  const { result, out } = await runFixture('left-open', { AXIBOARD_TEST_GRACE_MS: '500' });
  assert.equal(result.error, undefined, 'the run was not killed for hanging');
  assert.equal(result.status, 1);
  assert.match(out, /left-open\.fixture\.js: its tests are done but it does not end\. Still open: .*TCPServerWrap/);
  assert.match(out, /fails with a server open/);
  assert.match(out, /comes after it/);
});

test('a file that is meant to stay open ends with what its tests gave, and says nothing', async () => {
  const env = { AXIBOARD_TEST_GRACE_MS: '500', AXIBOARD_TEST_LEFT_OPEN: 'expected' };
  const { result, out } = await runFixture('left-open', env);
  assert.equal(result.error, undefined, 'the run was not killed for hanging');
  assert.equal(result.status, 1, 'the failed test still fails the run');
  assert.doesNotMatch(out, /does not end/);
  const passing = await runFixture('left-open-passing', env);
  assert.equal(passing.result.error, undefined, 'the run was not killed for hanging');
  assert.equal(passing.result.status, 0, passing.out);
});

// server/'s test files are ES modules and TypeScript: the guard takes them too.
for (const name of ['left-open.test.mjs', 'left-open.test.ts']) {
  test(`the guard ends a file that stays open whatever it is written in: ${name}`, async (t) => {
    const { HANG_GUARD } = await import('../testing/node-test-flags.mjs');
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-hang-'));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    const file = path.join(folder, name);
    fs.writeFileSync(file, "import { createServer } from 'node:net';\nimport { test } from 'node:test';\ntest('leaves a server open', () => {\n  createServer().listen(0);\n});\n");
    const env = { ...process.env, AXIBOARD_TEST_GRACE_MS: '500' };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ['--test', `--require=${HANG_GUARD}`, file], { cwd: root, env, encoding: 'utf8', timeout: 60_000 });
    assert.equal(result.error, undefined, 'the run was not killed for hanging');
    assert.equal(result.status, 1);
    assert.ok(`${result.stdout}\n${result.stderr}`.includes(`${name}: its tests are done but it does not end.`), result.stdout);
  });
}
