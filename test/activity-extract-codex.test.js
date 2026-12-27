// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions and the tokens of a Codex rollout (src/main/activity/extract-codex.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { codexReader } = require(paths.file('src/main/activity/extract-codex'));

const T = (n) => `2026-12-01T10:00:${String(n).padStart(2, '0')}.000Z`;

function read(lines, { agent = null, saved } = {}) {
  const found = [];
  const reader = codexReader((event) => found.push(event), { agent }, saved);
  for (const line of lines) reader.line(typeof line === 'string' ? line : JSON.stringify(line));
  return { found, state: JSON.parse(JSON.stringify(reader.state())) };
}

const item = (n, payload) => ({ timestamp: T(n), type: 'response_item', payload });
const event = (n, payload) => ({ timestamp: T(n), type: 'event_msg', payload });
const meta = (n, payload = {}) => ({ timestamp: T(n), type: 'session_meta', payload });
const turn = (n, model) => ({ timestamp: T(n), type: 'turn_context', payload: { model } });
const call = (n, id, name, args) => item(n, { type: 'function_call', call_id: id, name, arguments: args });
const output = (n, id, text) => item(n, { type: 'function_call_output', call_id: id, output: text });
const tokens = (n, total, last) => event(n, { type: 'token_count', info: { total_token_usage: total, last_token_usage: last } });

test('a call is kept when its answer comes, with how it ended', () => {
  const { found } = read([call(1, 'c1', 'shell', JSON.stringify({ command: ['bash', '-lc', 'ls -la'] })), output(3, 'c1', 'Exit code: 0\nfiles'), call(4, 'c2', 'exec_command', JSON.stringify({ cmd: 'make' })), output(5, 'c2', '{"exit_code": 2, "stdout": ""}')], { agent: 'sub' });
  assert.deepEqual(found, [
    { kind: 'call', id: 'c1', at: T(1), agent: 'sub', tool: 'Bash', targets: ['ls -la'] },
    { kind: 'result', id: 'c1', at: T(3), state: 'ok', outputChars: 18 },
    { kind: 'call', id: 'c2', at: T(4), agent: 'sub', tool: 'Bash', targets: ['make'] },
    { kind: 'result', id: 'c2', at: T(5), state: 'error', outputChars: 30 },
  ]);
});

test('the command is taken from whatever shape Codex gave it', () => {
  const targetOf = (args) => read([call(1, 'c', 'shell_command', args), output(2, 'c', 'ok')]).found[0].targets[0];
  assert.equal(targetOf(JSON.stringify({ command: 'echo hi' })), 'echo hi');
  assert.equal(targetOf(JSON.stringify({ command: ['git', 'status'] })), 'git status');
  assert.equal(targetOf(JSON.stringify({ command: ['/bin/zsh', '-c', 'pwd'] })), 'pwd');
  assert.equal(targetOf(JSON.stringify({ command: ['bash', '-lc'] })), 'bash -lc');
  assert.equal(targetOf(JSON.stringify({ command: 4 })), '');
  assert.equal(targetOf(JSON.stringify({ command: [] })), '');
  assert.equal(targetOf('plain script text'), 'plain script text');
  assert.equal(targetOf({ command: 'object given' }), 'object given');
  assert.equal(targetOf('{broken'), '{broken');
});

test('a patch is an Edit of each file; exec keeps its script; another tool is named as it is', () => {
  const patch = '*** Begin Patch\n*** Update File: src/a.ts\n*** Add File: src/b.ts\n*** End Patch';
  const { found } = read([
    item(1, { type: 'custom_tool_call', call_id: 'p1', name: 'apply_patch', input: patch }),
    item(2, { type: 'custom_tool_call_output', call_id: 'p1', output: 'Done' }),
    item(3, { type: 'custom_tool_call', call_id: 'p2', name: 'apply_patch', arguments: JSON.stringify({ input: patch }) }),
    item(4, { type: 'custom_tool_call_output', call_id: 'p2', output: [{ text: 'Exit code: 1' }] }),
    item(5, { type: 'custom_tool_call', call_id: 'x1', name: 'exec', input: 'console.log(1)' }),
    item(6, { type: 'custom_tool_call_output', call_id: 'x1', output: 'ok' }),
    call(7, 'w1', 'web_search', JSON.stringify({ query: 'q' })),
    output(8, 'w1', 'ok'),
    call(9, 'g1', 'Grep', JSON.stringify({ pattern: 'foo', path: 'src' })),
    output(10, 'g1', 'ok'),
  ]);
  const calls = found.filter((e) => e.kind === 'call');
  assert.deepEqual(
    calls.map(({ tool, targets }) => [tool, targets]),
    [
      ['Edit', ['src/a.ts', 'src/b.ts']],
      ['Edit', ['src/a.ts', 'src/b.ts']],
      ['exec', ['console.log(1)']],
      ['web_search', ['']],
      ['Grep', ['foo in src']],
    ],
  );
  assert.deepEqual(
    found.filter((e) => e.kind === 'result').map((e) => e.state),
    ['ok', 'error', 'ok', 'ok', 'ok'],
  );
});

test('an exit code that is not zero is a failure, wherever it is said', () => {
  const stateOf = (text) => read([call(1, 'c', 'shell', '{}'), output(2, 'c', text)]).found[1].state;
  assert.equal(stateOf('Process exited with code 1'), 'error');
  assert.equal(stateOf('exit code: 0'), 'ok');
  assert.equal(stateOf('nothing said'), 'ok');
  assert.equal(stateOf([{ text: 'Exit code: 3' }, { text: 'more' }]), 'error');
  assert.equal(stateOf({ not: 'text' }), 'ok');
});

test('an answer with no call before it, or a call with no answer, tells nothing', () => {
  const { found, state } = read([output(1, 'ghost', 'ok'), call(2, 'c', 'shell', '{}'), item(3, { type: 'message' })]);
  assert.deepEqual(found, []);
  assert.equal(state.waiting.length, 1);
});

test('what an item completed is told, and replaces the call that waits for the same work', () => {
  const { found, state } = read([
    call(1, 'c1', 'shell', JSON.stringify({ command: 'ls' })),
    item(2, { type: 'custom_tool_call', call_id: 'p1', name: 'apply_patch', input: '*** Update File: a.ts' }),
    call(3, 'm1', 'Grep', JSON.stringify({ pattern: 'x' })),
    event(5, {
      type: 'item_completed',
      started_at_ms: Date.parse(T(4)),
      completed_at_ms: Date.parse(T(5)),
      item: { type: 'CommandExecution', id: 'i1', command: ['bash', '-lc', 'ls'], exit_code: 0, duration: { secs: 1, nanos: 500_000_000 } },
    }),
    output(6, 'm1', 'ok'),
  ]);
  assert.deepEqual(found, [
    { kind: 'call', id: 'i1', at: T(4), agent: null, tool: 'Bash', targets: ['ls'] },
    { kind: 'result', id: 'i1', at: T(5), state: 'ok', durationMs: 1500 },
    { kind: 'call', id: 'm1', at: T(3), agent: null, tool: 'Grep', targets: ['x'] },
    { kind: 'result', id: 'm1', at: T(6), state: 'ok', outputChars: 2 },
  ]);
  assert.deepEqual(state.waiting, []);
});

test('items of every kind are actions; the others are not', () => {
  const done = (n, i, extra = {}) => event(n, { type: 'item_completed', item: i, ...extra });
  const { found } = read([
    done(1, { type: 'McpToolCall', id: 'a', server: 'docs', tool: 'search', status: 'completed' }),
    done(2, { type: 'FileChange', id: 'b', changes: [{ path: 'x.ts' }, { path: '' }, { path: 'y.ts' }] }),
    done(3, { type: 'FileChange', id: 'c', changes: { 'z.ts': {}, 'w.ts': {} } }),
    done(4, { type: 'WebSearch', id: 'd', query: 'cats' }),
    done(5, { type: 'CommandExecution', id: 'e', command: 'false', exit_code: 1 }),
    done(6, { type: 'CommandExecution', id: 'f', command: 'x', status: 'failed' }),
    done(7, { type: 'CommandExecution', id: 'g', command: 'x', status: 'declined' }),
    done(8, { type: 'CommandExecution', id: 'h', command: 'x', exit_code: -1 }),
    done(9, { type: 'AgentMessage', id: 'i' }),
    done(10, { type: 'constructor', id: 'j' }),
  ]);
  const calls = found.filter((e) => e.kind === 'call');
  assert.deepEqual(
    calls.map(({ tool, targets }) => [tool, targets]),
    [
      ['mcp__docs__search', ['']],
      ['Edit', ['x.ts', 'y.ts']],
      ['Edit', ['z.ts', 'w.ts']],
      ['WebSearch', ['cats']],
      ['Bash', ['false']],
      ['Bash', ['x']],
      ['Bash', ['x']],
      ['Bash', ['x']],
    ],
  );
  assert.deepEqual(
    found.filter((e) => e.kind === 'result').map((e) => e.state),
    ['ok', 'ok', 'ok', 'ok', 'error', 'error', 'stopped', 'error'],
  );
  // Without times of its own, an item is at the time of its line; without a duration it has none.
  assert.equal(calls[0].at, T(1));
  assert.ok(!('durationMs' in found[1]));
});

test('a fork begins with a copy of the other conversation, which is not told again', () => {
  const lines = [meta(0, { forked_from_id: 'parent' }), call(0, 'old', 'shell', '{}'), output(0, 'old', 'ok'), event(0, { type: 'item_completed', item: { type: 'CommandExecution', id: 'o', command: 'old' } }), turn(0, 'gpt-5.4'), call(2, 'new', 'shell', JSON.stringify({ command: 'fresh' })), output(3, 'new', 'ok')];
  const { found } = read(lines);
  assert.deepEqual(
    found.map((e) => e.id),
    ['new', 'new'],
  );
  // A second meta does not move the beginning, and a thread that is not a fork has none.
  const again = read([meta(0, { forked_from_id: 'a' }), meta(5, { forked_from_id: 'b' }), call(2, 'n', 'shell', '{}'), output(3, 'n', 'ok')]);
  assert.equal(again.state.forkedAt, Date.parse(T(0)));
  assert.equal(again.found.length, 2);
  assert.equal(read([meta(0)]).state.forkedAt, null);
});

test('tokens: what each answer used is the growth of the total, with the cache taken out of the input', () => {
  const total = (input, cached, output, written = 0) => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: written, output_tokens: output });
  const { found, state } = read([turn(0, 'gpt-5.4'), tokens(1, total(1000, 400, 50, 100), total(1000, 400, 50, 100)), tokens(2, total(1800, 700, 90, 100), total(800, 300, 40)), tokens(3, total(1800, 700, 90, 100), total(800, 300, 40))]);
  assert.deepEqual(found, [
    { kind: 'usage', at: T(1), model: 'gpt-5.4', responses: 1, tokens: { input: 500, output: 50, cacheRead: 400, cacheWrite: 100, cacheWriteLong: 0 } },
    { kind: 'usage', at: T(2), model: 'gpt-5.4', responses: 1, tokens: { input: 500, output: 40, cacheRead: 300, cacheWrite: 0, cacheWriteLong: 0 } },
  ]);
  assert.deepEqual(state.totals, { input: 1800, cached: 700, written: 100, output: 90 });
});

test('tokens: a total that went back is read as a new count, and no model or no tokens tells nothing', () => {
  const total = (input, output) => ({ input_tokens: input, output_tokens: output });
  const { found } = read([tokens(0, total(10, 1), total(10, 1)), turn(1, 'gpt-5.4'), tokens(2, total(100, 10), total(100, 10)), tokens(3, total(30, 5), total(30, 5)), tokens(4, total(30, 5), total(0, 0)), event(5, { type: 'token_count', info: {} }), event(6, { type: 'token_count' }), event(7, { type: 'other' })]);
  assert.deepEqual(
    found.map((e) => e.tokens.input),
    [90, 30],
  );
  assert.equal(found.length, 2);
  assert.equal(read([turn(1, 'm'), turn(2, '')]).state.model, 'm');
});

test('a read goes on from the state the one before saved', () => {
  const first = read([turn(0, 'gpt-5.4'), call(1, 'c', 'shell', JSON.stringify({ command: 'ls' }))]);
  const second = read([output(2, 'c', 'ok'), tokens(3, { input_tokens: 10, output_tokens: 2 }, { input_tokens: 10, output_tokens: 2 })], { saved: first.state });
  assert.deepEqual(
    second.found.map((e) => e.kind),
    ['call', 'result', 'usage'],
  );
  assert.equal(second.found[2].model, 'gpt-5.4');
});

test('lines that are not JSON, or have no time, are left out', () => {
  assert.deepEqual(read(['', 'junk', '[1]', { type: 'event_msg', payload: { type: 'item_completed' } }, { timestamp: T(1), type: 'other' }]).found, []);
});
