// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-events.ts: the stream of `opencode run --format json` read in pieces, and what each error means for the factory.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { classifyError, createOpenCodeReader } = require(srcPaths.file('factory/opencode-events'));

const line = (object) => `${JSON.stringify(object)}\n`;
const finish = (cost, tokens, reason = 'tool-calls') => line({ type: 'step_finish', part: { type: 'step-finish', reason, cost, tokens } });

test('cost and tokens are added up step by step, and the last step that wrote text is the answer', () => {
  const reader = createOpenCodeReader();
  reader.push(line({ type: 'step_start', part: {} }));
  reader.push(line({ type: 'text', part: { text: 'thinking aloud' } }));
  reader.push(finish(0.01, { input: 100, output: 10, reasoning: 5, cache: { read: 50, write: 0 } }));
  reader.push(line({ type: 'step_start', part: {} }));
  reader.push(line({ type: 'text', part: { text: '{"a":' } }));
  reader.push(line({ type: 'text', part: { text: '1}' } }));
  reader.push(finish(0.002, { input: 20, output: 4, reasoning: 0, cache: { read: 0, write: 0 } }, 'stop'));
  reader.end();
  const got = reader.reading();
  assert.equal(got.events, 7);
  assert.ok(Math.abs(got.costUsd - 0.012) < 1e-12);
  assert.deepEqual(got.usage, { input: 120, cachedInput: 50, output: 14, reasoning: 5 });
  assert.equal(got.text, '{"a":1}');
  assert.equal(got.finished, true);
  assert.equal(got.error, null);
});

test('a step that ends with no tokens at all adds nothing', () => {
  const reader = createOpenCodeReader();
  reader.push(line({ type: 'step_finish', part: { reason: 'stop', cost: 'free' } }));
  reader.push(line({ type: 'step_finish', part: { reason: 'stop', tokens: 'many' } }));
  assert.deepEqual(reader.reading().usage, { input: 0, cachedInput: 0, output: 0, reasoning: 0 });
  assert.equal(reader.reading().costUsd, 0);
});

test('a step with no text keeps the text of the step before; the first step starts with none', () => {
  const reader = createOpenCodeReader();
  assert.equal(reader.reading().text, '');
  reader.push(line({ type: 'step_start', part: {} }) + line({ type: 'text', part: { text: 'ANSWER' } }) + finish(0, {}));
  reader.push(line({ type: 'step_start', part: {} }) + finish(0, {}, 'stop'));
  assert.equal(reader.reading().text, 'ANSWER');
});

test('pieces of any size: a line is read when it is whole, and the last one when the stream ends', () => {
  const reader = createOpenCodeReader();
  const text = line({ type: 'text', part: { text: 'whole' } }).trimEnd();
  reader.push(text.slice(0, 7));
  assert.equal(reader.reading().events, 0);
  reader.push(`${text.slice(7)}\n${line({ type: 'step_start', part: {} }).trimEnd()}`);
  assert.equal(reader.reading().events, 1);
  reader.end();
  assert.equal(reader.reading().events, 2);
  reader.end();
  assert.equal(reader.reading().events, 2);
});

test('lines that are not events are ignored: a banner, JSON that is not an object, an object with no type', () => {
  const reader = createOpenCodeReader();
  reader.push('Last login: today\n[1,2]\n{"no":"type"}\nnull\n');
  assert.equal(reader.reading().events, 0);
});

test('an error event keeps its type, message, status and retry time; odd fields are tolerated', () => {
  const reader = createOpenCodeReader();
  reader.push(line({ type: 'error', error: { type: 'provider.free-limit', message: 'x'.repeat(400), status: 429, retryAfterMs: 4430000 } }));
  assert.deepEqual(reader.reading().error, { type: 'provider.free-limit', message: 'x'.repeat(300), status: 429, retryAfterMs: 4430000 });
  reader.push(line({ type: 'error', error: 'broken' }));
  assert.deepEqual(reader.reading().error, { type: 'unknown', message: '', status: null, retryAfterMs: null });
  reader.push(line({ type: 'error', error: { type: 'x', message: 'm', retryAfterMs: -5 } }));
  assert.equal(reader.reading().error.retryAfterMs, null);
});

test('a retry event is not an error; the run may still go on', () => {
  const reader = createOpenCodeReader();
  reader.push(line({ type: 'retry', attempt: 2, error: { type: 'provider.rate-limit' } }));
  assert.equal(reader.reading().error, null);
  assert.equal(reader.reading().events, 1);
});

test('the tool calls the rules refused are listed with what they asked for; a call that failed otherwise is not one', () => {
  const reader = createOpenCodeReader();
  const call = (tool, state) => line({ type: 'tool_use', part: { type: 'tool', tool, state } });
  reader.push(call('read', { status: 'error', error: 'Permission denied: external_directory', input: { path: '../x' } }));
  reader.push(call('bash', { status: 'error', error: 'Permission denied: shell', input: { command: 'touch f' } }));
  reader.push(call('grep', { status: 'error', error: 'Permission denied: grep', input: { pattern: 'TOKEN' } }));
  reader.push(call('edit', { status: 'error', error: 'Permission denied: edit', input: { filePath: '/a/b' } }));
  reader.push(call('glob', { status: 'error', error: 'Permission denied: glob', input: {} }));
  reader.push(line({ type: 'tool_use', part: { state: { status: 'error', error: 'Permission denied: x' } } }));
  reader.push(call('read', { status: 'error', error: 'file not found', input: { path: 'nope' } }));
  reader.push(call('read', { status: 'completed', input: { path: 'a.txt' }, output: 'text' }));
  reader.push(line({ type: 'tool_use', part: { tool: 'read' } }));
  assert.deepEqual(reader.reading().denials, [
    'read: ../x', 'bash: touch f', 'grep: TOKEN', 'edit: /a/b', 'glob', 'unknown tool',
  ]);
});

test('a reading is a copy: what the caller does to it does not reach the reader', () => {
  const reader = createOpenCodeReader();
  reader.push(finish(1, { input: 1 }));
  const got = reader.reading();
  got.usage.input = 99;
  got.denials.push('x');
  assert.equal(reader.reading().usage.input, 1);
  assert.deepEqual(reader.reading().denials, []);
});

test('classifyError tells quota and auth (they pause the provider) from rate and transient failures', () => {
  const error = (type, status = null, message = 'm') => ({ type, status, message, retryAfterMs: null });
  assert.equal(classifyError(error('provider.auth', 401), 'm').kind, 'auth');
  assert.equal(classifyError(error('unknown', 403), 'm').kind, 'auth');
  assert.equal(classifyError(error('provider.free-limit', 429), 'm').kind, 'quota');
  assert.equal(classifyError(error('provider.quota', 402), 'm').kind, 'quota');
  assert.equal(classifyError(error('unknown', 402), 'm').kind, 'quota');
  assert.equal(classifyError(error('provider.rate-limit', 429), 'm').kind, 'rate');
  assert.equal(classifyError(error('unknown', 429), 'm').kind, 'rate');
  assert.equal(classifyError(error('provider.invalid-output', 200, 'bad stream'), 'm').kind, 'transient');
  assert.equal(classifyError(error('unknown', 503), 'm').kind, 'transient');
  assert.deepEqual(classifyError(error('provider.no-route'), 'openrouter/x/y'), { message: 'OpenCode does not know the model openrouter/x/y. Choose another one.', kind: 'other' });
  assert.deepEqual(classifyError(error('boom', null, 'it broke'), 'm'), { message: 'OpenCode stopped with an error: it broke', kind: 'other' });
  assert.equal(classifyError(error('boom', null, ''), 'm').message, 'OpenCode stopped with an error: boom');
  assert.match(classifyError(error('provider.invalid-output', 200, ''), 'm').message, /provider failed \(provider.invalid-output\)/);
});
