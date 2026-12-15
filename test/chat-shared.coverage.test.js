// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/chat/transcript.ts and tool-details.ts, loaded from their source:
// the helpers the chat-model tests reach only through the classes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { stripAnsi, isCompactSummary, Transcript } = require('../shared/src/chat/transcript.ts');
const { diffLines, commandOf } = require('../shared/src/chat/tool-details.ts');

test('stripAnsi drops colour codes and keeps the text', () => {
  assert.equal(stripAnsi('\u001b[31mred\u001b[0m and plain'), 'red and plain');
  assert.equal(stripAnsi('plain'), 'plain');
});

test('a compaction summary is a user entry marked so, or one that starts with the known sentence', () => {
  assert.equal(isCompactSummary({ type: 'user', isCompactSummary: true }, 'anything'), true);
  assert.equal(isCompactSummary({ type: 'user' }, 'This session is being continued from a previous conversation that ran out'), true);
  assert.equal(isCompactSummary({ type: 'user' }, 'Hello'), false);
  assert.equal(isCompactSummary({ type: 'assistant', isCompactSummary: true }, 'x'), false);
  assert.equal(isCompactSummary(undefined, 'This session is being continued from a previous conversation'), false);
});

test('a transcript turns a compaction summary entry into a compact item', () => {
  const t = new Transcript();
  const changed = t.addEntry({
    type: 'user',
    uuid: 'c1',
    isCompactSummary: true,
    message: { role: 'user', content: [{ type: 'text', text: 'Summary of the work so far' }] },
  });
  assert.equal(changed, true);
  assert.deepEqual(t.items.map((item) => [item.kind, item.text]), [['compact', 'Summary of the work so far']]);
});

test('a notebook edit shows its new source as added lines, from an object or from JSON text', () => {
  const expected = { lines: [{ sign: '+', text: 'a = 1' }, { sign: '+', text: 'b = 2' }], more: 0 };
  assert.deepEqual(diffLines('NotebookEdit', { new_source: 'a = 1\nb = 2\n' }), expected);
  assert.deepEqual(diffLines('NotebookEdit', JSON.stringify({ new_source: 'a = 1\nb = 2' })), expected);
  assert.deepEqual(diffLines('NotebookEdit', 'not json'), { lines: [], more: 0 });
});

test('the command of a shell tool comes from command, cmd or the script of bash -lc', () => {
  assert.equal(commandOf({ command: 'ls -la' }), 'ls -la');
  assert.equal(commandOf(JSON.stringify({ cmd: ['bash', '-lc', 'echo hi'] })), 'echo hi');
  assert.equal(commandOf({ cmd: ['git', 'status'] }), 'git status');
  assert.equal(commandOf({ command: 5 }), '');
  assert.equal(commandOf(null), '');
});
