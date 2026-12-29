// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/agent-setup-text.ts: what the review of a project's agent setup says.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const M = require(paths.file('shared/src/agent-setup-text'));

test('whether something was left out of a change', () => {
  assert.equal(M.leavesOut([{ lines: [{ text: 'a' }] }]), false);
  assert.equal(M.leavesOut([{ lines: [{ text: 'a (hidden)' }] }]), true);
});

test('what is said of a file and of its lines', () => {
  assert.deepEqual(M.setupFileNotes({ reordered: false }), []);
  assert.deepEqual(M.setupFileNotes({ readOnComputer: true, reordered: true }), ['Its text is not sent here: read it on the computer.', 'Lines were reordered']);
  assert.equal(M.setupLineText({ sign: '+', text: 'a', line: 2 }), '+ 2  a');
  assert.equal(M.setupLineText({ sign: '~', text: 'a' }), '~   a (value changed)');
});

test('what is asked before the yes', () => {
  assert.equal(M.reviewQuestion([{ path: 'a' }]).text, 'Later warnings tell only what changes after this.');
  assert.equal(M.reviewQuestion([{ path: 'local.sh', readOnComputer: true }]).text, 'You have not read local.sh here: it is read on the computer.');
  for (const words of [M.SECRET_NOTE, M.LEFT_OUT_NOTE, M.NOTHING_CHANGED, M.CHANGED_AGAIN.title]) assert.ok(words);
});
