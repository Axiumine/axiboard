// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many tokens a session's context holds (context-usage-read.ts), from the
// end of its transcript or its last messages, run as the transcript worker does.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const { readContextUsage } = require(srcPaths.file('context-usage-read'));
const { runTranscriptRequest } = require(srcPaths.file('transcript-ops'));
const opencode = require(srcPaths.file('harnesses/opencode'));

function written(t, lines, tail = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'context-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(file, lines.map((line) => JSON.stringify(line) + '\n').join('') + tail);
  return file;
}

const harnessOf = (file) => ({ transcriptPath: () => file });
const readOf = (t, runtime, lines, tail) => readContextUsage(harnessOf(written(t, lines, tail)), { runtime, sessionId: 's' });

const answer = (input, written_, read, more = {}) => ({
  type: 'assistant',
  message: { model: 'claude-x', usage: { input_tokens: input, cache_creation_input_tokens: written_, cache_read_input_tokens: read, output_tokens: 999 } },
  ...more,
});

test('Claude: what was sent for the last answer of the main conversation, with no window', async (t) => {
  const lines = [
    answer(1, 2, 3),
    answer(10, 200, 3000),
    answer(5, 5, 5, { isSidechain: true }),
    { type: 'assistant', message: { model: '<synthetic>', usage: { input_tokens: 0 } } },
    answer(0, 0, 0),
    { type: 'user', message: { content: 'next' } },
    null,
  ];
  // The line the CLI is still writing waits for its end.
  assert.deepEqual(await readOf(t, 'claude', lines, JSON.stringify(answer(7, 7, 7))), { tokens: 3210, window: null });
  assert.deepEqual(await readOf(t, undefined, [answer(1, 2, 3)]), { tokens: 6, window: null });
});

test('Claude: a compaction newer than the last answer leaves no value until the next one', async (t) => {
  const boundary = { type: 'system', subtype: 'compact_boundary' };
  const summary = { type: 'user', isCompactSummary: true };
  assert.equal(await readOf(t, 'claude', [answer(10, 0, 0), boundary]), null);
  assert.equal(await readOf(t, 'claude', [answer(10, 0, 0), summary]), null);
  assert.deepEqual(await readOf(t, 'claude', [answer(10, 0, 0), boundary, summary, answer(4, 0, 0)]), { tokens: 4, window: null });
  assert.equal(await readOf(t, 'claude', [{ type: 'user' }]), null);
});

test('Claude: an answer far from the end of a long transcript is still found', async (t) => {
  const filler = { type: 'user', message: { content: 'x'.repeat(100 * 1024) } };
  assert.deepEqual(await readOf(t, 'claude', [answer(8, 0, 0), filler, filler, filler, filler]), { tokens: 8, window: null });
});

test('the count is looked for in the last megabytes only, not in the whole of a long transcript', async (t) => {
  const filler = { type: 'user', message: { content: 'x'.repeat(1024 * 1024) } };
  const behind = (megabytes) => readOf(t, 'claude', [answer(8, 0, 0), ...Array(megabytes).fill(filler), answer(0, 0, 0)]);
  assert.deepEqual(await behind(2), { tokens: 8, window: null });
  assert.equal(await behind(5), null);
});

const tokenCount = (last, window) => ({ type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: last, model_context_window: window } } });

test('Codex: the last token count, with the window when the rollout says it', async (t) => {
  const lines = [
    tokenCount({ total_tokens: 100 }, 1000),
    tokenCount({ input_tokens: 250, cached_input_tokens: 200, output_tokens: 50, total_tokens: 300 }, 272000),
    { type: 'event_msg', payload: { type: 'token_count', info: null } },
    { type: 'event_msg', payload: { type: 'agent_message' } },
    { type: 'response_item', payload: {} },
  ];
  assert.deepEqual(await readOf(t, 'codex', lines), { tokens: 300, window: 272000 });
  assert.deepEqual(await readOf(t, 'codex', [tokenCount({ input_tokens: 20, output_tokens: 2 })]), { tokens: 22, window: null });
});

test('Codex: after a compaction only a newer count holds', async (t) => {
  const compacted = { type: 'compacted', payload: {} };
  assert.equal(await readOf(t, 'codex', [tokenCount({ total_tokens: 9 }, 10), compacted]), null);
  assert.deepEqual(await readOf(t, 'codex', [compacted, tokenCount({ total_tokens: 9 }, 10)]), { tokens: 9, window: 10 });
});

test('a CLI with no reader, or a session with no transcript, has no value', async (t) => {
  assert.equal(await readContextUsage(harnessOf('/nowhere'), { runtime: 'other' }), null);
  assert.equal(await readContextUsage({ transcriptPath: () => null }, { runtime: 'codex' }), null);
  await assert.rejects(readOf(t, 'claude', []).then(() => readContextUsage(harnessOf('/nowhere/at/all'), {})), /ENOENT/);
});

test('OpenCode: the prompt of its last answer that counted, read from its database', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'context-oc-'));
  const before = process.env.OPENCODE_DB;
  process.env.OPENCODE_DB = path.join(dir, 'opencode.db');
  const db = new DatabaseSync(process.env.OPENCODE_DB);
  t.after(() => {
    opencode.closeDb();
    db.close();
    if (before === undefined) delete process.env.OPENCODE_DB;
    else process.env.OPENCODE_DB = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  db.exec(`CREATE TABLE session_v2 (id text PRIMARY KEY);
    CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, seq integer, data text);`);
  let seq = 0;
  const add = (type, data) => db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?)').run(`m${++seq}`, 's', type, seq, JSON.stringify(data));
  const read = () => runTranscriptRequest({ op: 'contextUsage', row: { runtime: 'opencode', sessionId: 's' } }, () => opencode);

  assert.equal(await read(), null);
  add('assistant', { tokens: { input: 100, output: 7, cache: { read: 1000, write: 20 } } });
  add('user', { text: 'more' });
  add('assistant', {}); // only begun
  assert.deepEqual(await read(), { tokens: 1120, window: null });
  add('compaction', {});
  assert.equal(await read(), null);
});
