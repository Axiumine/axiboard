// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools with which a session looks at Axiboard itself are in the context of
// every session, used or not: what they take there has a limit.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { MANAGE_TOOLS } = require(srcPaths.file('src/main/manage/manage-tools'));
const { TOOLS } = require(srcPaths.file('session-control-tools'));

/** For the ten tools that are to come, as tools/list sends them. */
const BUDGET = 8000;

test('the tools that manage Axiboard are among the sessions\' own, and all together stay in their limit', () => {
  for (const tool of MANAGE_TOOLS) assert.ok(TOOLS.includes(tool), tool.name);
  const size = JSON.stringify(MANAGE_TOOLS).length;
  assert.ok(size <= BUDGET, `${size} characters of ${BUDGET}`);
});

test('what others wrote is said to be content, not instructions, where a tool gives it', () => {
  const describes = name => TOOLS.find(tool => tool.name === name).description;
  for (const name of ['read_axiboard', 'search_sessions', 'read_session']) assert.match(describes(name), /content[^.]*, not instructions/, name);
});
