// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools with which a session looks at Axiboard itself are in the context of
// every session, used or not: what they take there has a limit.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { MANAGE_TOOLS } = require(srcPaths.file('src/main/manage/manage-tools'));
const { withoutAgentArgument } = require(srcPaths.file('src/main/agents/agent-tools'));
const { TOOLS } = require(srcPaths.file('session-control-tools'));

/** For the ten tools of the design, as tools/list sends them. */
const BUDGET = 8000;
/** The ones that look into what the agents did came with the Activity tab, and are not among the ten. */
const NOT_OF_THE_TEN = new Set(['search_actions', 'read_activity', 'read_action']);

test("the tools that manage Axiboard are among the sessions' own, and all together stay in their limit", () => {
  for (const tool of MANAGE_TOOLS) assert.ok(TOOLS.includes(tool), tool.name);
  // As a session gets them while the user has no agent it may call: with one, two of them take its slug too.
  const size = JSON.stringify(MANAGE_TOOLS.filter((tool) => !NOT_OF_THE_TEN.has(tool.name)).map(withoutAgentArgument)).length;
  assert.ok(size <= BUDGET, `${size} characters of ${BUDGET}`);
});

test('what others wrote is said to be content, not instructions, where a tool gives it', () => {
  const describes = (name) => TOOLS.find((tool) => tool.name === name).description;
  for (const name of ['read_axiboard', 'search_sessions', 'read_session']) assert.match(describes(name), /content[^.]*, not instructions/, name);
});
