// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue's tools as a session sees them: few words, and a size of their own.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { TOOLS } = require('../src/main/session-control-tools');
const { QUEUE_TOOLS } = require('../src/main/merge-queue/session-tools');
const forbid = require('../src/main/agent-forbid');

const BUDGET = 2500;

test('the queue tools stay within their size, and take no name a tool has', () => {
  const size = JSON.stringify(QUEUE_TOOLS).length;
  assert.ok(size <= BUDGET, `${size} characters of ${BUDGET}`);
  const names = QUEUE_TOOLS.map((tool) => tool.name);
  assert.deepEqual(names, ['land', 'landing_status', 'wait_for_landing', 'take_failure', 'withdraw', 'update_from_main']);
  assert.deepEqual(
    names.filter((name) => TOOLS.some((tool) => tool.name === name)),
    [],
  );
  // No tool takes a folder or an entry: a session acts on its own worktree.
  assert.deepEqual(
    QUEUE_TOOLS.flatMap((tool) => Object.keys(tool.inputSchema.properties)),
    ['timeoutSeconds'],
  );
});

test('the commands the tools tell an agent to run pass the guard of sessions started by sessions', () => {
  const rules = forbid.parseRules(forbid.DEFAULT_RULES);
  for (const command of ['git add src/a.js src/b.js', 'git commit --no-edit', 'git commit -m "fix: a"', 'git status']) {
    assert.equal(forbid.forbiddenBy(command, rules), null, command);
  }
});
