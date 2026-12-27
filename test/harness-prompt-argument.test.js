// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A first prompt that starts with "-" (src/main/harnesses/prompt-argument.ts): Claude Code and Codex must not take it for an option.
// Run: node testing/run-node-tests.mjs test/harness-prompt-argument.test.js
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const LIST = '- fix the login\n- add the tests';

for (const id of ['claude', 'codex']) {
  const harness = require(srcPaths.file(`harnesses/${id}`));
  const last = (input) => harness.buildLaunchArgs({ sessionId: 'abc', ...input }).at(-1);

  test(`${id}: a prompt that is a list, or looks like an option, starts with a space; any other is as written`, () => {
    for (const [initialPrompt, given] of [
      [LIST, ` ${LIST}`],
      ['--help', ' --help'],
      ['-', ' -'],
      ['Fix - it', 'Fix - it'],
      [' - one', ' - one'],
    ]) {
      assert.equal(last({ isNew: true, options: { initialPrompt } }), given);
      assert.equal(last({ isNew: false, options: { initialPrompt } }), given);
      assert.equal(last({ isNew: true, options: { forkFrom: 'src', initialPrompt } }), given);
    }
  });
}
