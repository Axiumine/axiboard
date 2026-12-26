// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The working rules of a project's brief: what they ask of the agent about memory.md and local.sh.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { briefRules } = require('../src/main/brief-rules');

const root = path.join('work', 'shop');
const rules = briefRules(root, 'note.md');

test('the rules name the memory file and the notes pad by their full path', () => {
  assert.ok(rules.includes(`goes in ${path.join(root, 'memory.md')}.`));
  assert.ok(rules.includes(`- ${path.join(root, 'note.md')} is the user's own notes pad`));
});

test('an earlier decision is searched in memory.md before it is relied on', () => {
  assert.match(rules, /Before you rely on an earlier decision, search memory\.md for it; read it whole only when\s+it is short\./);
});

test('every entry is dated and sourced, and a changed decision marks the old entry', () => {
  assert.match(rules, /Date every entry and name its source \(session or commit\)\./);
  assert.match(rules, /When a decision changes, mark the old entry as superseded instead of leaving both\./);
});

test('the rules say where environment variables go, without asking to read the file', () => {
  assert.ok(rules.includes(`go in ${path.join(root, 'local.sh')}, or in an attached`));
  assert.match(rules, /It can hold secrets: do not read\s+or print it\./);
});
