// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One action read again from its transcript (src/main/activity/read-action.ts).
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { readActionText } = require(paths.file('src/main/activity/read-action'));

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'activity-read-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const transcript = (lines, { endsWithNewline = true } = {}) => {
  const file = path.join(dir, 't.jsonl');
  fs.writeFileSync(file, lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n') + (endsWithNewline ? '\n' : ''));
  return file;
};
const use = (id, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input }] } });
const answer = (id, content) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } });
const read = (file, callId, cli = 'claude', source = {}) => readActionText(source, { path: file, cli, callId });

const aws = ['AK', 'IA', 'IOSFODNN7', 'EXAMPLE'].join('');

test('Claude: what a tool was given and what it answered', () => {
  const file = transcript([use('t1', { command: 'ls' }), use('t2', { command: 'pwd' }), answer('t2', 'the folder'), answer('t1', 'a b c')]);
  assert.deepEqual(read(file, 't1'), { input: '{"command":"ls"}', output: 'a b c' });
  assert.deepEqual(read(file, 't2'), { input: '{"command":"pwd"}', output: 'the folder' });
});

test('Claude: a call that has no answer yet, or is not there, gives what there is', () => {
  const file = transcript([use('t1', { command: 'ls' })]);
  assert.deepEqual(read(file, 't1'), { input: '{"command":"ls"}', output: null });
  assert.deepEqual(read(file, 'nobody'), { input: null, output: null });
  assert.deepEqual(read(transcript([answer('t9', 'late')]), 't9'), { input: null, output: 'late' });
});

test('Claude: a call written without arguments is one with none', () => {
  assert.deepEqual(read(transcript([use('t1'), answer('t1', 'done')]), 't1'), { input: '""', output: 'done' });
});

test('Claude: the last line is read when it has no end of line, and a line with another call or no JSON is passed', () => {
  const file = transcript([use('t1', { command: 'ls' }), `not json but has t1 in it`, '{"type":"user","message":"t1"}', answer('t1', 'done')], { endsWithNewline: false });
  assert.deepEqual(read(file, 't1'), { input: '{"command":"ls"}', output: 'done' });
});

test('Claude: a result in parts is its texts, with what is not text named', () => {
  const file = transcript([answer('t1', [{ type: 'text', text: 'first' }, { type: 'image' }, {}, { type: 'text', text: 'last' }])]);
  assert.equal(read(file, 't1').output, 'first\n[image]\n[part]\nlast');
  assert.equal(read(transcript([answer('t2', { odd: 1 })]), 't2').output, '{"odd":1}');
  assert.equal(read(transcript([{ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't3' }] } }]), 't3').output, '""');
});

test('a long text is given by its start and its end, with how much was left out', () => {
  const long = `${'a'.repeat(3000)}${'m'.repeat(4000)}${'z'.repeat(3000)}`;
  const { output } = read(transcript([answer('t1', long)]), 't1');
  assert.equal(output, `${'a'.repeat(3000)}\n[… 4000 characters left out …]\n${'z'.repeat(3000)}`);
  const exact = 'b'.repeat(6000);
  assert.equal(read(transcript([answer('t2', exact)]), 't2').output, exact);
});

test('the secrets of an input and of an output are masked before they leave', () => {
  const file = transcript([use('t1', { command: `deploy --token=hunter22 ${aws}` }), answer('t1', `Authorization: Bearer abcdef123456 and ${aws}`)]);
  const { input, output } = read(file, 't1');
  assert.ok(!input.includes('hunter22') && !input.includes(aws));
  assert.ok(!output.includes('abcdef123456') && !output.includes(aws));
  assert.match(input, /\*\*\*/);
});

test('a secret on the edge of what is left out is masked, whichever side it is on', () => {
  const secret = ['gh', 'p_', 'a1b2c3d4e5f6'].join('');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a made-up token, joined on the line above, that the test proves is masked
  const { output } = read(transcript([answer('t1', `${'a'.repeat(2993)} ${secret} ${'m'.repeat(5000)} ${secret} ${'z'.repeat(2990)}`)]), 't1');
  assert.equal(output.includes('a1b2c3'), false);
  assert.equal(output.includes('5f6'), false);
});

test('Codex: the item that completed holds both, and a call and its answer hold one each', () => {
  const done = { type: 'event_msg', payload: { type: 'item_completed', item: { id: 'i1', type: 'CommandExecution', command: 'ls -la', aggregated_output: 'total 0' } } };
  const patch = { type: 'event_msg', payload: { item: { id: 'i2', changes: [{ path: 'a.ts' }], result: { ok: true } } } };
  const bare = { type: 'event_msg', payload: { item: { id: 'i3' } } };
  const call = { type: 'response_item', payload: { type: 'function_call', call_id: 'c1', name: 'shell', arguments: '{"command":"pwd"}' } };
  const customCall = { type: 'response_item', payload: { type: 'custom_tool_call', call_id: 'c2', name: 'apply_patch', input: '*** Update File: a.ts' } };
  const output = { type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: [{ text: 'Exit code: 0' }, { text: 'ok' }] } };
  const noCall = { type: 'response_item', payload: { type: 'message', call_id: 'c3' } };
  const mention = { type: 'response_item', payload: { type: 'function_call_output', call_id: 'other', output: 'it talks of c1 and i1' } };
  const file = transcript([mention, done, patch, bare, call, customCall, output, noCall, { type: 'event_msg', payload: 'text' }]);
  assert.deepEqual(read(file, 'i1', 'codex'), { input: 'ls -la', output: 'total 0' });
  assert.deepEqual(read(file, 'i2', 'codex'), { input: '[{"path":"a.ts"}]', output: '{"ok":true}' });
  assert.deepEqual(read(file, 'i3', 'codex'), { input: '', output: '' });
  assert.deepEqual(read(file, 'c1', 'codex'), { input: '{"command":"pwd"}', output: 'Exit code: 0\nok' });
  assert.deepEqual(read(file, 'c2', 'codex'), { input: '*** Update File: a.ts', output: null });
  assert.deepEqual(read(file, 'c3', 'codex'), { input: '', output: null });
  assert.deepEqual(read(file, 'zzz', 'codex'), { input: null, output: null });
});

test('OpenCode: what the database holds of the part', () => {
  const messages = [
    { data: { content: [{ type: 'text' }, { type: 'tool', id: 'p1', state: { input: { command: 'ls' }, content: 'a b' } }] } },
    {
      data: {
        content: [
          { type: 'tool', id: 'p2', state: { input: { command: 'false' }, error: { message: 'it failed' } } },
          { type: 'tool', id: 'p3', state: { input: { command: 'sleep' } } },
        ],
      },
    },
    { data: { content: 'not a list' } },
    { data: { content: [{ type: 'tool', id: 'p4', state: { content: 'no input' } }] } },
  ];
  const asked = [];
  const source = {
    readMessagesSince: (sessionId, cursor) => {
      asked.push([sessionId, cursor]);
      return { messages };
    },
  };
  const of = (callId) => readActionText(source, { path: 'opencode:o1', cli: 'opencode', callId });
  assert.deepEqual(of('p1'), { input: '{"command":"ls"}', output: 'a b' });
  assert.deepEqual(of('p2'), { input: '{"command":"false"}', output: 'it failed' });
  assert.deepEqual(of('p3'), { input: '{"command":"sleep"}', output: null });
  assert.deepEqual(of('p4'), { input: null, output: null });
  assert.deepEqual(of('nobody'), { input: null, output: null });
  assert.deepEqual(asked[0], ['o1', 0]);
  assert.deepEqual(readActionText({}, { path: 'opencode:o1', cli: 'opencode', callId: 'p1' }), { input: null, output: null });
});
