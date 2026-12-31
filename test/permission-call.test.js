// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// permission-call.ts: which tool call Claude Code asks a permission for, and when it is not said.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { askedCall } = require('../shared/src/permission-call');

const bash = (id, command) => ({ id, name: 'Bash', input: { command } });
const TO_USE_BASH = 'Claude needs your permission to use Bash';

test('the call is found by its tool and by the start of what it is for', () => {
  const pending = [bash('a', 'npm test'), bash('b', 'npm run\n  build'), { id: 'c', name: 'Edit', input: { file_path: '/shop/cart.ts' } }];
  assert.deepEqual(askedCall(pending, 'approve Bash: npm run build'), { callId: 'b', tool: 'Bash', text: 'npm run\n  build' });
  assert.deepEqual(askedCall(pending, 'approve Bash: npm te…'), { callId: 'a', tool: 'Bash', text: 'npm test' });
  assert.deepEqual(askedCall(pending, 'approve Edit'), { callId: 'c', tool: 'Edit', text: '/shop/cart.ts' });
  assert.deepEqual(askedCall([bash('a', 'ls')], TO_USE_BASH), { callId: 'a', tool: 'Bash', text: 'ls' });
  assert.deepEqual(askedCall([bash('a', 'ls')], 'Claude wants to enter the folder')?.callId, 'a');
});

test('nothing is said when two calls may be the one, when none is, or when it has an answer of its own', () => {
  assert.equal(askedCall([bash('a', 'ls'), bash('b', 'pwd')], TO_USE_BASH), null);
  assert.equal(askedCall([bash('a', 'ls')], 'approve WebFetch: https://example.com'), null);
  assert.equal(askedCall([{ id: 'p', name: 'ExitPlanMode', input: { path: 'plan' } }], 'Claude needs your permission'), null);
  assert.equal(askedCall([], TO_USE_BASH), null);
});

test('a subagent may be the one that asks: only its words say whose the call is', () => {
  const pending = [{ id: 't', name: 'Task', input: { path: 'x' } }, bash('a', 'npm test')];
  assert.equal(askedCall(pending, TO_USE_BASH), null);
  assert.equal(askedCall(pending, 'approve Bash: rm -r build'), null);
  assert.equal(askedCall(pending, 'approve Bash: npm test')?.callId, 'a');
});

test('what cannot be shown whole and as it is, is answered in the terminal', () => {
  for (const command of ['', 'x'.repeat(2001), 'echo \u202e txt.exe', 'echo \u001b[2K ok', 'a\u2028b']) assert.equal(askedCall([bash('a', command)], TO_USE_BASH), null, JSON.stringify(command));
  assert.equal(askedCall([{ id: 'a', name: 'Bash' }], TO_USE_BASH), null);
});

test('the reason of a command is told when it can be shown as it is, and left out when it cannot', () => {
  const because = (description) => askedCall([{ id: 'a', name: 'Bash', input: { command: 'ls', description } }], TO_USE_BASH);
  assert.equal(because('List the files\nof the shop').why, 'List the files of the shop');
  for (const said of ['', 'x'.repeat(201), 'List \u202e the files', 42]) assert.deepEqual(because(said), { callId: 'a', tool: 'Bash', text: 'ls' });
});
