// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Codex harness where its other tests do not go: the title index with lines that name nothing, the date folders,
// rollouts with no timestamps or no conversation text, the viewer's tool records without ids, the first line of a
// rollout that says little, the model cache of another shape, and an MCP server that has no arguments.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const codex = require(srcPaths.file('harnesses/codex'));

const dirs = [];
const previousHome = process.env.CODEX_HOME;
function home() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-cov-'));
  dirs.push(dir);
  process.env.CODEX_HOME = dir;
  return dir;
}
afterEach(() => {
  if (previousHome === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = previousHome;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const ID = '01a03f6c-fdf9-7c83-86e3-c388f81d765c';
const NAME = `rollout-2026-08-26T11-55-02-${ID}.jsonl`;
const jsonl = (...records) => records.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';
const message = (role, text, extra = {}) => ({ type: 'response_item', payload: { type: 'message', role, content: [{ type: 'text', text }] }, ...extra });

// --- the title index ---

test('an index that cannot be read as a file is no index at all', () => {
  fs.mkdirSync(path.join(home(), 'session_index.jsonl'));
  assert.equal(codex.readSessionTitles(), null);
});

test('index lines that name nothing are skipped, an empty title clears, the newest record wins', () => {
  const dir = home();
  fs.writeFileSync(path.join(dir, 'session_index.jsonl'), jsonl(
    '', 'not json', 'null', { id: 5, thread_name: 'numeric id' }, { id: 'no-name' },
    { id: 'a', thread_name: ' Old ' }, { id: 'c', thread_name: '   ' }, { id: 'a', thread_name: 'Newest' },
  ));
  const titles = codex.readSessionTitles();
  assert.deepEqual([...titles], [['a', 'Newest'], ['c', null]]);
});

// --- the date folders ---

test('only year/month/day folders are listed, as stored keys', () => {
  const dir = home();
  for (const rel of ['sessions/2026/08/26', 'sessions/2026/08/zz', 'sessions/2026/xx/01', 'sessions/notes/08/26', 'sessions/2025/12/31']) {
    fs.mkdirSync(path.join(dir, rel), { recursive: true });
  }
  fs.writeFileSync(path.join(dir, 'sessions', '2026', 'loose.txt'), '');
  assert.deepEqual(codex.listFolders().sort(), ['codex/2025/12/31', 'codex/2026/08/26']);
});

// --- rollouts ---

function read(body, name = NAME) {
  const dir = home();
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return { row: codex.readSessionFile(file, 'codex/2026/08/26'), file };
}

test('a file whose name has no session id is no session', () => {
  const { row } = read(jsonl({ type: 'session_meta', payload: { cwd: '/p' } }, message('user', 'hi')), 'notes.jsonl');
  assert.equal(row, null);
});

test('a rollout with no timestamps takes its dates from the file; a payload-less line is skipped', () => {
  const { row, file } = read(jsonl(
    { type: 'event_msg' },
    { type: 'session_meta', payload: { cwd: '/p' } },
    message('user', 'hello'),
    { type: 'response_item', payload: { type: 'message', role: 'assistant' } },
  ));
  const born = fs.statSync(file).birthtime.toISOString();
  assert.equal(row.created, born);
  assert.equal(row.modified, born);
  assert.equal(row.messageCount, 2, 'the assistant record with no content counts, with no text');
  assert.equal(row.textContent, 'hello');
});

test('a rollout whose messages carry no time is modified when it was first written to', () => {
  const { row } = read(jsonl(
    { timestamp: '2026-08-26T10:00:00.000Z', type: 'session_meta', payload: { cwd: '/p' } },
    message('user', 'hello'),
  ));
  assert.equal(row.created, '2026-08-26T10:00:00.000Z');
  assert.equal(row.modified, '2026-08-26T10:00:00.000Z');
});

// --- the viewer ---

const item = (payload) => ({ timestamp: 'T', type: 'response_item', payload });

test('a reasoning record shows only the parts that have text', () => {
  const out = codex.toViewerEntries([
    item({ type: 'reasoning' }),
    item({ type: 'reasoning', summary: [null, { type: 'summary_text', text: 'weighed' }, { type: 'summary_text' }] }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].message.content[0].thinking, 'weighed');
});

test('tool records fall back from call_id to id, to nothing, and from input to arguments, to empty', () => {
  const out = codex.toViewerEntries([
    item({ type: 'function_call', id: 'fc_1', name: 'shell', arguments: '{"cmd":"ls"}' }),
    item({ type: 'custom_tool_call' }),
    item({ type: 'function_call_output', id: 'fc_1', output: 'ok' }),
    item({ type: 'custom_tool_call_output' }),
  ]).map((entry) => entry.message.content[0]);
  assert.deepEqual(out[0], { type: 'tool_use', id: 'fc_1', name: 'shell', input: '{"cmd":"ls"}' });
  assert.deepEqual(out[1], { type: 'tool_use', id: null, name: 'tool', input: '' });
  assert.deepEqual(out[2], { type: 'tool_result', tool_use_id: 'fc_1', content: 'ok' });
  assert.deepEqual(out[3], { type: 'tool_result', tool_use_id: null, content: '' });
});

// --- launch ---

test('only a new session needs its id found', () => {
  assert.equal(codex.needsIdDetection({ isNew: true }), true);
  assert.equal(codex.needsIdDetection({ isNew: false }), false);
});

test('a first line that is not a record, or says little, gives little', () => {
  const dir = home();
  const signals = (body) => {
    const file = path.join(dir, NAME);
    fs.writeFileSync(file, body);
    return codex.readLaunchSignals(file);
  };
  assert.equal(signals('{"type":\n'), null);
  assert.deepEqual(signals('{"type":"session_meta"}\n'),
    { sessionId: ID, originator: null, forkedFrom: null, cwd: null, startedAt: null, isSubagent: false });
  const stamped = signals('{"type":"session_meta","timestamp":"2026-08-26T10:00:00Z","payload":{"cwd":"/p"}}\n');
  assert.equal(stamped.startedAt, '2026-08-26T10:00:00Z');
  assert.equal(stamped.cwd, '/p');
});

test('a model cache that is not a list of models, or a model with no levels, gives what it can', () => {
  const dir = home();
  const cache = path.join(dir, 'models_cache.json');
  fs.writeFileSync(cache, 'null');
  assert.deepEqual(codex.readModelCatalog(), []);
  fs.writeFileSync(cache, JSON.stringify({ models: { slug: 'x' } }));
  assert.deepEqual(codex.readModelCatalog(), []);
  fs.writeFileSync(cache, JSON.stringify({ models: [null, { slug: 'solo' }] }));
  assert.deepEqual(codex.readModelCatalog(), [{ slug: 'solo', label: 'solo', efforts: [], defaultEffort: null, visible: true }]);
});

test('a program MCP server with no arguments passes an empty list', () => {
  const args = codex.buildLaunchArgs({ sessionId: 's', isNew: true, options: { mcpServers: [{ name: 'tool', command: 'serve' }] } });
  assert.ok(args.includes('mcp_servers.tool.command="serve"'));
  assert.ok(args.includes('mcp_servers.tool.args=[]'));
});
