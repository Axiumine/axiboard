// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The eval of the prompts of the factory's review and approve stages on a real model: a few small changes whose right answer
// is known (test/fixtures/factory-eval), run through the factory's own stage runner and the installed claude. Opt-in, as it
// spends the user's quota: one run a case, six in all, with the login of the user.
//   AXIBOARD_TEST_EVAL=1 node testing/run-node-tests.mjs test/factory-prompt-eval-real.test.js
// AXIBOARD_EVAL_CASE=<name> runs one case; AXIBOARD_EVAL_MODEL=haiku|sonnet|opus|fable runs every case on that model
// (by default the one the factory gives the stage); AXIBOARD_CLAUDE_BIN names another claude program.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const { loadCases } = require('../testing/factory-eval-cases');
const { CASE_TIMEOUT_MS, runCase, caseLine, report } = require('../testing/factory-eval');

const SKIP = process.env.AXIBOARD_TEST_EVAL !== '1' || process.platform === 'win32' ? 'opt-in: AXIBOARD_TEST_EVAL=1, not on Windows' : false;

const results = [];
after(() => {
  if (results.length > 0) process.stdout.write(`\n${report(results)}\n`);
});

const run = async (one, t) => {
  const result = await runCase(one, {
    binary: process.env.AXIBOARD_CLAUDE_BIN || 'claude',
    shell: process.env.SHELL || '/bin/sh',
    model: process.env.AXIBOARD_EVAL_MODEL || '',
  });
  results.push(result);
  t.diagnostic(caseLine(result));
  assert.deepEqual(result.problems, []);
};

if (SKIP) test('the factory prompts on a real model', { skip: SKIP }, () => {});
else for (const one of loadCases(process.env.AXIBOARD_EVAL_CASE || undefined)) test(one.name, { timeout: CASE_TIMEOUT_MS }, (t) => run(one, t));
