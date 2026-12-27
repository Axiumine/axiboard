// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions and the tokens of an OpenCode session (src/main/activity/extract-opencode.ts)
// and OpenCode's tool names as Claude Code's (src/main/harnesses/opencode-tool-names.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { readOpencodeMessages } = require(paths.file('src/main/activity/extract-opencode'));
const { toolCall } = require(paths.file('src/main/harnesses/opencode-tool-names'));

const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();

let seq = 0;
const message = (data, extra = {}) => ({ id: `m${++seq}`, type: 'assistant', seq, time_created: T0 + seq * 1000, data, ...extra });
const tool = (id, name, state, time = {}) => ({ type: 'tool', id, name, state, time });

function read(messages, agent = null) {
  const found = [];
  readOpencodeMessages(messages, (event) => found.push(event), { agent });
  return found;
}

test('a tool that ran is a call with its result, named as Claude Code names it', () => {
  const found = read(
    [
      message({
        time: { created: T0 },
        content: [
          tool('p1', 'bash', { status: 'completed', input: { command: 'ls' } }, { created: T0 + 100, completed: T0 + 600 }),
          tool('p2', 'edit', { status: 'error', input: { filePath: '/Users/demo/a.ts', oldString: 'a', newString: 'b' } }, { created: T0 + 700 }),
          tool('p3', 'patch', { status: 'completed', input: { patchText: '*** Update File: b.ts' } }),
          tool('p4', 'read', { status: 'running', input: { path: '/Users/demo/c.ts' } }),
          { type: 'text', text: 'not a tool' },
          'junk',
        ],
      }),
    ],
    'child',
  );
  assert.deepEqual(
    found.filter((e) => e.kind === 'call').map(({ id, tool: name, targets, agent }) => [id, name, targets, agent]),
    [
      ['p1', 'Bash', ['ls'], 'child'],
      ['p2', 'Edit', ['/Users/demo/a.ts'], 'child'],
      ['p3', 'Edit', ['b.ts'], 'child'],
      ['p4', 'Read', ['/Users/demo/c.ts'], 'child'],
    ],
  );
  assert.deepEqual(
    found.filter((e) => e.kind === 'result').map(({ id, state, at }) => [id, state, at]),
    [
      ['p1', 'ok', iso(T0 + 600)],
      ['p2', 'error', iso(T0 + 700)],
      ['p3', 'ok', found.find((e) => e.id === 'p3').at],
    ],
  );
  assert.equal(found.find((e) => e.id === 'p1' && e.kind === 'call').at, iso(T0 + 100));
});

test('a tool with no time of its own is at the time of its message', () => {
  const m = message({ content: [tool('p', 'glob', { status: 'completed', input: { pattern: '*.ts' } })] });
  const [call] = read([m]);
  assert.equal(call.at, iso(m.time_created));
  assert.equal(call.tool, 'Glob');
});

test('the tokens of an answer are counted with the cost OpenCode gives', () => {
  const found = read([message({ time: { created: T0 }, model: { id: 'gpt-5.4' }, cost: 0.02, tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 40, write: 10 } } }), message({ model: { id: 'gpt-5.4' }, cost: 'free', tokens: { input: 1 } })]);
  assert.deepEqual(found, [
    { kind: 'usage', at: iso(T0), model: 'gpt-5.4', responses: 1, costUsd: 0.02, tokens: { input: 100, output: 25, cacheRead: 40, cacheWrite: 10, cacheWriteLong: 0 } },
    { kind: 'usage', at: found[1].at, model: 'gpt-5.4', responses: 1, tokens: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0 } },
  ]);
});

test('an answer with no model or no tokens counts nothing, and a message of the user is not read', () => {
  const found = read([message({ tokens: { input: 5 } }), message({ model: { id: 'm' }, tokens: {} }), message({ model: { id: 'm' } }), message({ content: [tool('x', 'bash', { status: 'completed', input: { command: 'ls' } })] }, { type: 'user' }), message({ content: 'not a list' })]);
  assert.deepEqual(found, []);
});

test('an end that is not known leaves the call open', () => {
  const found = read([message({ content: [tool('p', 'bash', { status: 'pending', input: { command: 'x' } }), tool('q', 'bash', { input: { command: 'y' } })] })]);
  assert.deepEqual(
    found.map((e) => e.kind),
    ['call', 'call'],
  );
});

test('the tools are named as Claude Code names them, with their arguments', () => {
  const as = (name, input) => toolCall({ name, state: { input } });
  assert.deepEqual(as('shell', { command: 'ls' }), { name: 'Bash', input: { command: 'ls' } });
  assert.deepEqual(as('write', { path: 'a', content: 'x' }), { name: 'Write', input: { file_path: 'a', content: 'x' } });
  assert.deepEqual(as('read', { filePath: 'a', offset: 1, limit: 2 }), { name: 'Read', input: { file_path: 'a', offset: 1, limit: 2 } });
  assert.deepEqual(as('grep', { pattern: 'p', path: 'd', include: '*.ts' }), { name: 'Grep', input: { pattern: 'p', path: 'd', glob: '*.ts' } });
  assert.deepEqual(as('list', { path: 'd' }), { name: 'LS', input: { path: 'd' } });
  assert.deepEqual(as('apply_patch', { patchText: 'P' }), { name: 'apply_patch', input: 'P' });
  assert.deepEqual(as('patch', {}), { name: 'apply_patch', input: '' });
  assert.deepEqual(as('apply_patch', {}), { name: 'apply_patch', input: '' });
  assert.deepEqual(as('webfetch', { url: 'u', format: 'md' }), { name: 'WebFetch', input: { url: 'u', prompt: 'md' } });
  assert.deepEqual(as('websearch', { query: 'q' }), { name: 'WebSearch', input: { query: 'q' } });
  assert.deepEqual(as('subagent', { agent: 'a', description: 'd', prompt: 'p' }), { name: 'Task', input: { subagent_type: 'a', description: 'd', prompt: 'p' } });
  assert.deepEqual(as('task', { subagent_type: 's' }), { name: 'Task', input: { subagent_type: 's' } });
  assert.deepEqual(as('task', { agent: 'a' }).input, { subagent_type: 'a' });
  assert.deepEqual(as('todowrite', { todos: [] }), { name: 'TodoWrite', input: { todos: [] } });
  assert.deepEqual(as('skill', { id: 'i' }), { name: 'Skill', input: { skill: 'i' } });
  assert.deepEqual(as('skill', { name: 'n' }), { name: 'Skill', input: { skill: 'n' } });
  assert.deepEqual(as('edit', { path: 'a', replaceAll: true }), { name: 'Edit', input: { file_path: 'a', replace_all: true } });
  assert.deepEqual(as('question', { questions: [{ q: 1, multiple: true }] }), { name: 'AskUserQuestion', input: { questions: [{ q: 1, multiSelect: true }] } });
  assert.deepEqual(as('question', { questions: 'x' }), { name: 'AskUserQuestion', input: { questions: 'x' } });
});

test('a tool that is not mapped, or has no arguments, keeps its name', () => {
  assert.deepEqual(toolCall({ name: 'custom', state: { input: { a: 1 } } }), { name: 'custom', input: { a: 1 } });
  assert.deepEqual(toolCall({ name: 'bash', state: {} }), { name: 'bash', input: '' });
  assert.deepEqual(toolCall({ name: 'bash', state: { input: 'text' } }), { name: 'bash', input: 'text' });
  assert.deepEqual(toolCall({ state: { input: { a: 1 } } }), { name: 'tool', input: { a: 1 } });
  assert.deepEqual(toolCall({}), { name: 'tool', input: '' });
});
