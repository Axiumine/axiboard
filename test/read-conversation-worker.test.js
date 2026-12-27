// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The transcript worker (workers/read-conversation.ts) started for real, through the client the main thread uses
// (transcript-reads.ts): the reads of a Claude transcript on a worker thread give what reading the file whole gives, a
// read that fails says why, a long read does not hold up a short one, and a start outside a worker thread is refused.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const appPaths = require(srcPaths.file('src/main/app-paths'));
const { createTranscriptReads } = require(srcPaths.file('transcript-reads'));
const { conversationBefore, conversationTail } = require(srcPaths.file('transcript-reader'));

const says = (type, text) => ({ type, message: { role: type, content: [{ type: 'text', text }] } });

function transcript(t, entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'read-conversation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'session.jsonl');
  fs.writeFileSync(file, `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n{broken\n`);
  return { file, row: { runtime: 'claude', sessionId: 'real-1', sessionFile: file } };
}

function reader(t) {
  const reads = createTranscriptReads();
  t.after(() => reads.close());
  return reads;
}

test('a Claude transcript is read on the worker thread: the tail, the pages before it, the cursor and the last answer', async (t) => {
  const entries = Array.from({ length: 60 }, (_, i) => says(i % 2 ? 'assistant' : 'user', `message ${i}`));
  const { file, row } = transcript(t, entries);
  const reads = reader(t);
  const tail = await reads.tail(row, 10);
  assert.deepEqual(tail, { ...conversationTail(entries, 10), cursor: fs.statSync(file).size });
  assert.deepEqual(await reads.before(row, tail.before, 10), conversationBefore(entries, tail.before, 10));
  const since = await reads.since(row, 0);
  assert.deepEqual([since.entries.length, since.cursor, since.reset], [60, tail.cursor, false]);
  assert.deepEqual(await reads.since(row, since.cursor), { entries: [], cursor: since.cursor, reset: false });
  assert.deepEqual(await reads.entries(row), entries);
  assert.deepEqual(await reads.lastAssistant(row), { text: 'message 59', truncated: false });
  const recent = await reads.recent(row, 5);
  assert.deepEqual(recent, { entries, complete: true });
  const messages = await reads.lastMessages(row, 3, (all, count) => all.slice(-count).map((entry) => entry.message.content[0].text));
  assert.deepEqual(messages, ['message 57', 'message 58', 'message 59']);
});

test('a read that cannot be done says why, and the worker is still there for the next one', async (t) => {
  const { file, row } = transcript(t, [says('user', 'hello')]);
  const reads = reader(t);
  await assert.rejects(reads.entries({ ...row, sessionFile: path.join(path.dirname(file), 'gone.jsonl') }), { code: 'ENOENT', message: /ENOENT/ });
  await assert.rejects(reads.tail({ runtime: 'codex' }, 5), /path/);
  assert.deepEqual(await reads.entries(row), [says('user', 'hello')]);
});

test('a short read is answered while a long one goes on, and what is asked twice at once is read once', async (t) => {
  const big = Array.from({ length: 60 }, (_, i) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'p'.repeat(1_000_000 + i) }] } }));
  const long = transcript(t, big);
  const short = transcript(t, [says('assistant', 'quick')]);
  const reads = reader(t);
  const first = reads.entries(long.row);
  let longDone = false;
  void first.then(() => {
    longDone = true;
  });
  assert.equal(reads.entries(long.row), first);
  const quick = await reads.lastAssistant(short.row);
  assert.deepEqual(quick, { text: 'quick', truncated: false });
  assert.equal(longDone, false, 'the long read was still going when the short one was answered');
  assert.equal((await first).length, 60);
});

test('the worker is not started outside a worker thread', () => {
  assert.throws(() => require(appPaths.worker('read-conversation')), /read-conversation must run in a worker thread/);
});
