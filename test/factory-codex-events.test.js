// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codex-events.ts: the events `codex exec --json` prints (shapes of the factory's Codex study), and why a run failed.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createCodexReader, errorKindOf, rejectionsIn } = require(srcPaths.file('factory/codex-events'));

const line = (object) => `${JSON.stringify(object)}\n`;
const USAGE = { input_tokens: 7028, cached_input_tokens: 700, cache_write_input_tokens: 0, output_tokens: 350, reasoning_output_tokens: 70 };
const GOOD = [
  { type: 'thread.started', thread_id: '01a2898e' },
  { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'i1', type: 'reasoning', text: 'thinking' } },
  { type: 'item.started', item: { id: 'i2', type: 'command_execution', command: 'npm test', aggregated_output: '', exit_code: null, status: 'in_progress' } },
  { type: 'item.completed', item: { id: 'i3', type: 'agent_message', text: 'first' } },
  { type: 'item.completed', item: { id: 'i4', type: 'agent_message', text: '{"status":"READY"}' } },
  { type: 'item.completed', item: { id: 'i5', type: 'error', message: 'loading hooks from both files' } },
  { type: 'item.completed', item: { id: 'i6', type: 'web_search' } },
  { type: 'turn.completed', usage: USAGE },
];

test('the thread, the last message, the tokens and the end of the turn are read', () => {
  const reader = createCodexReader();
  reader.push(GOOD.map(line).join(''));
  assert.deepEqual(reader.result(), {
    threadId: '01a2898e',
    message: '{"status":"READY"}',
    usage: { input: 7028, cachedInput: 700, output: 350, reasoning: 70 },
    completed: true,
    failure: null,
    denials: [],
  });
});

test('lines split across chunks are joined, a last line with no newline is read, and what is not an event is ignored', () => {
  const reader = createCodexReader();
  const text = ['not json\n', '[1]\n', '"x"\n', line({ type: 'mystery' }), ...GOOD.map(line)].join('').trimEnd();
  for (let at = 0; at < text.length; at += 17) reader.push(text.slice(at, at + 17));
  const read = reader.result();
  assert.equal(read.threadId, '01a2898e');
  assert.equal(read.completed, true);
  assert.equal(reader.result().threadId, '01a2898e', 'asking again changes nothing');
});

test('the listener hears of the thread once, as it starts', () => {
  const heard = [];
  const reader = createCodexReader((id) => heard.push(id));
  reader.push(line({ type: 'thread.started', thread_id: 'a' }).slice(0, 10));
  assert.deepEqual(heard, []);
  reader.push(`${line({ type: 'thread.started', thread_id: 'a' }).slice(10)}${line({ type: 'thread.started', thread_id: 'b' })}${line({ type: 'thread.started' })}`);
  assert.deepEqual(heard, ['a']);
  assert.equal(reader.result().threadId, 'b');
});

test('a failed turn says why, and the first failure stays; a turn with no message and no usage still reads', () => {
  const reader = createCodexReader();
  reader.push(line({ type: 'error', message: 'Quota exceeded. Check your plan and billing details.' }));
  reader.push(line({ type: 'error', message: 'later' }));
  assert.deepEqual(reader.result().failure, 'Quota exceeded. Check your plan and billing details.', 'an error with no end of turn is the failure');
  reader.push(line({ type: 'turn.failed', error: { message: 'The turn failed for real.' } }));
  reader.push(line({ type: 'turn.failed', error: { message: 'again' } }));
  const read = reader.result();
  assert.equal(read.failure, 'The turn failed for real.');
  assert.equal(read.completed, false);
  const bare = createCodexReader();
  bare.push(line({ type: 'turn.failed' }) + line({ type: 'turn.completed' }));
  assert.equal(bare.result().failure, 'The turn failed.');
  assert.deepEqual(bare.result().usage, { input: 0, cachedInput: 0, output: 0, reasoning: 0 });
});

test('an error that comes with a turn that completed is not its failure', () => {
  const reader = createCodexReader();
  reader.push(line({ type: 'error', message: 'warning' }) + line({ type: 'turn.completed', usage: USAGE }));
  assert.equal(reader.result().failure, null);
});

test('a message with no text keeps the one before it', () => {
  const reader = createCodexReader();
  reader.push(line({ type: 'item.completed', item: { type: 'agent_message', text: 'kept' } }) + line({ type: 'item.completed', item: { type: 'agent_message' } }) + line({ type: 'item.completed', item: 'x' }));
  assert.equal(reader.result().message, 'kept');
});

test('a command the sandbox refused is a hint: its command, cut, or a generic one', () => {
  const reader = createCodexReader();
  const refused = (extra) => line({ type: 'item.completed', item: { type: 'command_execution', status: 'failed', aggregated_output: 'cat: x: Operation not permitted\n', ...extra } });
  reader.push(refused({ command: '/bin/zsh -lc "cat ~/.ssh/id"' }) + refused({}) + refused({ command: 'x'.repeat(500) }));
  reader.push(line({ type: 'item.completed', item: { type: 'command_execution', command: 'ls', aggregated_output: 'fine' } }));
  reader.push(line({ type: 'item.completed', item: { type: 'command_execution', command: 'ls' } }));
  const { denials } = reader.result();
  assert.deepEqual(denials, ['Shell: /bin/zsh -lc "cat ~/.ssh/id"', 'Shell: a command', `Shell: ${'x'.repeat(200)}`]);
});

test('stderr lines that say the approval policy rejected a command are denials too', () => {
  const stderr = 'noise\nERROR codex_core::tools::router: approval policy is Never; reject command\nmore\nERROR reject command again\n';
  assert.deepEqual(rejectionsIn(stderr), ['Shell: a command that needed an approval', 'Shell: a command that needed an approval']);
  assert.deepEqual(rejectionsIn(''), []);
});

test('why a run failed, from the words of the CLI', () => {
  const cases = [
    ['Quota exceeded. Check your plan and billing details.', 'quota'],
    ['You have hit your usage limit', 'quota'],
    ['exceeded retry limit, last status: 429 Too Many Requests', 'rate'],
    ['rate limit reached', 'rate'],
    ['unexpected status 401 Unauthorized: Incorrect API key provided, url: x', 'auth'],
    ['Please log in again', 'auth'],
    ['you are not logged in', 'auth'],
    ["We're currently experiencing high demand, which may cause temporary errors.", 'transient'],
    ['unexpected status 503 Service Unavailable', 'transient'],
    ['stream disconnected before completion', 'transient'],
    ['The model refused', 'other'],
    ['', 'other'],
  ];
  for (const [text, kind] of cases) assert.equal(errorKindOf(text), kind, text);
});
