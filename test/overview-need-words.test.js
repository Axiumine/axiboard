// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A thing that waits, in words (shared/src/overview/need-words.ts): the permission answered in place, and what stands
// under the title of a need.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { askTitle, needSub, onlyTerminal, permissionOf, yesFirst } = require('../shared/src/overview/need-words');

const answer = (yes) => ({ label: yes ? 'Allow' : 'Deny', action: { op: 'answer-permission', sessionId: 's1', callId: 'c1', yes } });
const row = (key, rest = {}) => ({ key, text: 'Fix', icon: 'shield', ...rest });
const asked = row('permission:s1:c1', { detail: 'Bash: npm test -- a: b\n--all', buttons: [answer(false), answer(true)] });
const open = { label: 'Open', action: { op: 'open-session', id: 's1' } };

test('a permission is answered in place only with the buttons that answer it, and with all it is for', () => {
  assert.deepEqual(permissionOf(asked), { sessionId: 's1', callId: 'c1', tool: 'Bash', text: 'npm test -- a: b\n--all' });
  assert.equal(permissionOf(row('permission:s1:', { detail: 'asks for a permission', buttons: [open] })), null);
  assert.equal(permissionOf(row('plan:s1:')), null);
});

test('under the title: the project and what is asked', () => {
  assert.equal(needSub({ project: 'Web', row: asked }), 'Web · wants to run');
  assert.equal(needSub({ project: '', row: row('permission:s1:c2', { detail: 'Read: /a', buttons: [answer(true)] }) }), 'wants to use Read');
  assert.equal(needSub({ project: 'Web', row: row('j1', { detail: 'Which one?', state: 'needs you' }) }), 'Web · Which one? · needs you');
  assert.equal(needSub({ project: '', row: row('j1') }), '');
});

test('the title of a permission, the order of its buttons, and what only a terminal answers', () => {
  assert.equal(askTitle('Bash'), 'Claude wants to run a command');
  assert.equal(askTitle('Edit'), 'Claude wants to use Edit');
  assert.deepEqual(
    yesFirst(asked.buttons).map(({ label }) => label),
    ['Allow', 'Deny'],
  );
  assert.equal(onlyTerminal(row('permission:s1:')), true);
  assert.equal(onlyTerminal(row('attention:s1:')), true);
  assert.equal(onlyTerminal(asked), false);
  assert.equal(onlyTerminal(row('plan:s1:')), false);
});
