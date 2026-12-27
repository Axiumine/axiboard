// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions and the tokens of a Claude Code transcript (src/main/activity/extract-claude.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { claudeReader } = require(paths.file('src/main/activity/extract-claude'));

const AT = '2026-12-01T10:00:00.000Z';

/** Reads lines (objects or text) and returns the events and the reader's state, as it is saved between two reads. */
function read(lines, { agent = null, saved } = {}) {
  const found = [];
  const reader = claudeReader((event) => found.push(event), { agent }, saved);
  for (const line of lines) reader.line(typeof line === 'string' ? line : JSON.stringify(line));
  return { found, state: JSON.parse(JSON.stringify(reader.state())) };
}

const toolUse = (id, name, input, extra = {}) => ({
  type: 'assistant',
  timestamp: AT,
  message: { content: [{ type: 'tool_use', id, name, input }] },
  ...extra,
});
const toolResult = (id, content, extra = {}, block = {}) => ({
  type: 'user',
  timestamp: '2026-12-01T10:00:02.000Z',
  message: { content: [{ type: 'tool_result', tool_use_id: id, content, ...block }] },
  ...extra,
});
const answer = (id, usage, extra = {}) => ({
  type: 'assistant',
  timestamp: AT,
  message: { id, model: 'claude-opus-4-5', usage, content: [{ type: 'text', text: 'hi' }], ...extra },
});

test('a call and its result are two events with the same id', () => {
  const { found } = read([toolUse('t1', 'Bash', { command: 'ls' }), toolResult('t1', 'a b')]);
  assert.deepEqual(found, [
    { kind: 'call', id: 't1', at: AT, tool: 'Bash', targets: ['ls'], agent: null },
    { kind: 'result', id: 't1', at: '2026-12-01T10:00:02.000Z', state: 'ok', outputChars: 3 },
  ]);
});

test('a result with is_error failed; a refused or interrupted call was stopped', () => {
  const stateOf = (content, extra, block) => read([toolResult('t', content, extra, block)]).found[0].state;
  assert.equal(stateOf('boom', {}, { is_error: true }), 'error');
  assert.equal(stateOf('fine'), 'ok');
  assert.equal(stateOf("The user doesn't want to proceed with this tool use.", {}, { is_error: true }), 'stopped');
  assert.equal(stateOf([{ type: 'text', text: '[Request interrupted by user for tool use]' }], {}, { is_error: true }), 'stopped');
  assert.equal(stateOf('partial', { toolUseResult: { interrupted: true } }), 'stopped');
  assert.equal(stateOf([], {}, { is_error: true }), 'error');
  assert.equal(stateOf({ not: 'text' }), 'ok');
});

test("the agent of a call is the transcript's, unless the line names one", () => {
  const own = read([toolUse('a', 'Read', { file_path: '/Users/demo/x' })], { agent: 'abc123' }).found[0];
  assert.equal(own.agent, 'abc123');
  const named = read([toolUse('b', 'Read', { file_path: '/Users/demo/x' }, { agentId: 'zzz' })], { agent: 'abc123' }).found[0];
  assert.equal(named.agent, 'zzz');
});

test('an answer written on several lines is counted once', () => {
  const usage = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 40 };
  const { found } = read([answer('m1', usage), answer('m1', usage), answer('m1', usage)]);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0], {
    kind: 'usage',
    at: AT,
    model: 'claude-opus-4-5',
    responses: 1,
    answer: 'm1',
    tokens: { input: 10, output: 20, cacheRead: 30, cacheWrite: 40, cacheWriteLong: 0 },
  });
});

test('an answer is counted once also across two reads of a growing file', () => {
  const usage = { input_tokens: 5, output_tokens: 7 };
  const first = read([answer('m1', usage)]);
  assert.equal(first.found.length, 1);
  const second = read([answer('m1', usage), answer('m2', usage)], { saved: first.state });
  assert.deepEqual(
    second.found.map((event) => event.responses),
    [1],
  );
  assert.deepEqual(
    second.state.counted.map(([id]) => id),
    ['m1', 'm2'],
  );
});

test('an answer that grows adds only the difference, and nothing when nothing grew', () => {
  const { found } = read([answer('m1', { input_tokens: 10, output_tokens: 5 }), answer('m1', { input_tokens: 10, output_tokens: 25, cache_read_input_tokens: 4 }), answer('m1', { input_tokens: 10, output_tokens: 25, cache_read_input_tokens: 4 })]);
  assert.equal(found.length, 2);
  assert.deepEqual(found[1].tokens, { input: 0, output: 20, cacheRead: 4, cacheWrite: 0, cacheWriteLong: 0 });
  assert.equal(found[1].responses, 0);
  assert.equal(found[1].answer, 'm1');
  assert.deepEqual(found[1].before, { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0 });
  assert.equal(found[0].before, undefined);
});

test('only the last sixteen answers are remembered', () => {
  const lines = Array.from({ length: 18 }, (_, i) => answer(`m${i}`, { output_tokens: 1 }));
  const { state } = read(lines);
  assert.equal(state.counted.length, 16);
  assert.equal(state.counted[0][0], 'm2');
});

test('the cache written for an hour is told apart, never more than was written', () => {
  const usage = { cache_creation_input_tokens: 100, cache_creation: { ephemeral_1h_input_tokens: 30 } };
  assert.deepEqual(read([answer('a', usage)]).found[0].tokens, { input: 0, output: 0, cacheRead: 0, cacheWrite: 70, cacheWriteLong: 30 });
  const more = { cache_creation_input_tokens: 10, cache_creation: { ephemeral_1h_input_tokens: 50 } };
  assert.deepEqual(read([answer('b', more)]).found[0].tokens, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 10 });
});

test('the faster mode is told, on the answer and on its corrections', () => {
  const { found } = read([answer('m', { output_tokens: 1, speed: 'fast' }), answer('m', { output_tokens: 3, speed: 'fast' }), answer('n', { output_tokens: 1, speed: 'standard' })]);
  assert.deepEqual(
    found.map((event) => event.fast),
    [true, true, undefined],
  );
});

test('what is not an answer with a model and tokens is left out', () => {
  const { found } = read([
    answer('s', { output_tokens: 1 }, { model: '<synthetic>' }),
    answer('n', { output_tokens: 1 }, { model: 7 }),
    { type: 'assistant', timestamp: AT, message: { id: 'u', model: 'claude-opus-4-5', content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: {} }] } },
    { ...answer('v', { output_tokens: 1 }), type: 'user' },
  ]);
  assert.deepEqual(
    found.map((event) => event.kind),
    ['call'],
  );
});

test('lines of a fork that belong to the conversation it came from are skipped', () => {
  const { found } = read([toolUse('t1', 'Bash', { command: 'ls' }, { forkedFrom: { sessionId: 'old' } }), toolResult('t1', 'ok', { forkedFrom: { sessionId: 'old' } }), answer('m1', { output_tokens: 3 }, {}), { ...answer('m2', { output_tokens: 3 }), forkedFrom: { sessionId: 'old' } }]);
  assert.deepEqual(
    found.map((event) => event.kind),
    ['usage'],
  );
});

test('lines with nothing to tell, with no time or no JSON are not an error', () => {
  const { found, state } = read([
    '',
    '{"type":"user","timestamp":"x","message":{"content":"plain text"}}',
    '{"tool_use": broken',
    '"tool_use" but not json',
    `{"type":"user","timestamp":"${AT}","message":{"content":"plain"},"usage":1}`,
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: {} }] } },
    { type: 'user', timestamp: AT, message: { content: 'a "tool_result" in words' } },
    { type: 'user', timestamp: AT, message: { content: [3, 'x', { type: 'text', text: 'a "usage" word' }] } },
  ]);
  assert.deepEqual(found, []);
  assert.deepEqual(state, { counted: [], origins: [] });
});

test('a state that was saved in another shape starts again from nothing', () => {
  assert.deepEqual(read([], { saved: 'junk' }).state, { counted: [], origins: [] });
  assert.deepEqual(read([], { saved: { counted: 'x' } }).state, { counted: [], origins: [] });
  assert.deepEqual(read([]).state, { counted: [], origins: [] });
});
