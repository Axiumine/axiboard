// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// transcript-ops.ts: the reads the transcript worker does, against what reading the whole file at once, as the app did
// before, gives: the same entries, cursors, places and messages, for a CLI that writes files and one that keeps a database.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { runTranscriptRequest } = require(srcPaths.file('transcript-ops'));
const { MAX_ANSWER_BYTES, conversationBefore, conversationTail } = require(srcPaths.file('transcript-reader'));
const { lastAssistantMessage } = require(srcPaths.file('session-preview'));

const says = (type, text, extra = {}) => ({ type, message: { role: type, content: [{ type: 'text', text }] }, ...extra });
const toolCall = (id) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: {} }] } });
const toolResult = (id, size = 10) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'o'.repeat(size) }] } });
/** A conversation of `turns` question and answer pairs, each with a tool call, and what the CLI writes for itself. */
function conversation(turns, { result = 10 } = {}) {
  return Array.from({ length: turns }, (_, i) => [{ type: 'summary', summary: `s${i}` }, says('user', `question ${i}`), toolCall(`t${i}`), toolResult(`t${i}`, result), says('assistant', `answer ${i}`)]).flat();
}

function fixture(t, entries, { tail = '' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transcript-ops-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'session.jsonl');
  fs.writeFileSync(file, `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\nnot json\n\n${tail}`);
  return file;
}

/** What the app read before: the whole file, split into lines, each parsed. */
const wholeFile = (file) =>
  fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return line.trim() ? [JSON.parse(line)] : [];
      } catch {
        return [];
      }
    });

/** A CLI that writes a file of Claude's format; its transcriptPath is the row's file. */
const claudeLike = { id: 'claude', transcriptPath: (row) => row.file, toViewerEntries: (entries) => entries };
const harnessOf = (harness) => () => harness;
const run = (harness, request) => runTranscriptRequest(request, harnessOf(harness));

test('the entries after a cursor and the cursor for the next read are what reading the file whole gives', async (t) => {
  const file = fixture(t, conversation(30));
  const row = { runtime: 'claude', file };
  const first = await run(claudeLike, { op: 'since', row, cursor: 0 });
  assert.deepEqual(first.entries, wholeFile(file));
  assert.equal(first.cursor, fs.statSync(file).size);
  assert.equal(first.reset, false);
  fs.appendFileSync(file, `${JSON.stringify(says('user', 'later'))}\n`);
  const next = await run(claudeLike, { op: 'since', row, cursor: first.cursor });
  assert.deepEqual(next.entries, [says('user', 'later')]);
  assert.deepEqual(await run(claudeLike, { op: 'since', row, cursor: 10 ** 9 }), { entries: wholeFile(file), cursor: fs.statSync(file).size, reset: true });
  assert.deepEqual((await run(claudeLike, { op: 'since', row })).entries, wholeFile(file), 'no cursor is the start');
});

test('more than an answer may hold since the cursor: the end of the conversation comes in its place, to start over from', async (t) => {
  const large = 3 * 1024 * 1024;
  const file = fixture(t, [says('user', 'first'), ...conversation(4, { result: large })]);
  const row = { runtime: 'claude', file };
  const size = fs.statSync(file).size;
  const read = await run(claudeLike, { op: 'since', row, cursor: 0 });
  assert.equal(read.reset, true);
  assert.equal(read.cursor, size, 'the next read goes on from the end');
  assert.ok(Buffer.byteLength(JSON.stringify(read)) <= MAX_ANSWER_BYTES + 200, 'no more than an answer');
  assert.deepEqual(read.entries.at(-1), says('assistant', 'answer 3'));
  assert.deepEqual(read, { ...conversationTail(wholeFile(file), 500), cursor: size, reset: true });
  assert.ok(read.earlier > 0 && read.before > 0, 'what is left out can be asked for');
  // What was written since the last read still comes alone.
  fs.appendFileSync(file, `${JSON.stringify(says('user', 'later'))}\n`);
  assert.deepEqual(await run(claudeLike, { op: 'since', row, cursor: read.cursor }), { entries: [says('user', 'later')], cursor: fs.statSync(file).size, reset: false });
});

test('a read that names the size of its answer holds no more than that, whichever part of the conversation it is', async (t) => {
  const file = fixture(t, conversation(8, { result: 1000 }));
  const row = { runtime: 'claude', file };
  const all = wholeFile(file);
  const maxBytes = 3000;
  const tail = await run(claudeLike, { op: 'tail', row, count: 500, maxBytes });
  assert.deepEqual(tail, { ...conversationTail(all, 500, maxBytes), cursor: fs.statSync(file).size });
  assert.ok(tail.before > 0, 'the conversation is larger than the answer');
  assert.deepEqual(await run(claudeLike, { op: 'before', row, before: tail.before, count: 100, maxBytes }), conversationBefore(all, tail.before, 100, maxBytes));
  assert.deepEqual(await run(claudeLike, { op: 'since', row, cursor: 0, maxBytes }), { ...tail, reset: true });
  assert.equal((await run(claudeLike, { op: 'since', row, cursor: 0 })).reset, false, 'without one, all of it still fits');
});

test('the tail, and the pages before it, are what the whole conversation gives', async (t) => {
  const file = fixture(t, conversation(60));
  const row = { runtime: 'claude', file };
  const all = wholeFile(file);
  const tail = await run(claudeLike, { op: 'tail', row, count: 7 });
  assert.deepEqual(tail, { ...conversationTail(all, 7), cursor: fs.statSync(file).size });
  assert.ok(tail.earlier > 0 && tail.before > 0);
  assert.deepEqual(await run(claudeLike, { op: 'before', row, before: tail.before, count: 5 }), conversationBefore(all, tail.before, 5));
  assert.deepEqual(await run(claudeLike, { op: 'before', row, before: 10 ** 6, count: 3 }), conversationBefore(all, 10 ** 6, 3));
});

test('the end of a conversation comes alone, and its place apart: together they are the tail', async (t) => {
  // Larger than the first windows read from the end, with the last line still being written.
  const file = fixture(t, conversation(300, { result: 4000 }), { tail: '{"type":"user"' });
  const row = { runtime: 'claude', file };
  const all = wholeFile(file);
  for (const [count, maxBytes] of [
    [1, undefined],
    [7, undefined],
    [500, undefined],
    [5000, undefined],
    [500, 9000],
  ]) {
    const { entries, cursor, messages, ...rest } = await run(claudeLike, { op: 'end', row, count, maxBytes });
    assert.deepEqual(rest, {}, 'where they start is not known yet');
    const place = await run(claudeLike, { op: 'place', row, cursor, shown: entries.length, messages });
    assert.deepEqual({ entries, ...place }, conversationTail(all, count, maxBytes), `${count} entries, ${maxBytes} bytes at most`);
    assert.equal(cursor, fs.statSync(file).size - 14, 'the line that is being written waits');
    assert.deepEqual(await run(claudeLike, { op: 'tail', row, count, maxBytes }), { entries, ...place, cursor });
  }
});

test('the end is read as far as it takes: as many entries as asked for, or as an answer holds', async (t) => {
  const open = fs.promises.open;
  let bytes = 0;
  t.mock.method(fs.promises, 'open', async (...args) => {
    const handle = await open.apply(fs.promises, args);
    const read = handle.read.bind(handle);
    handle.read = async (...of) => {
      const answer = await read(...of);
      bytes += answer.bytesRead;
      return answer;
    };
    return handle;
  });
  const size = (file) => fs.statSync(file).size;
  const read = async (file, request) => {
    bytes = 0;
    const end = await run(claudeLike, { op: 'end', row: { runtime: 'claude', file }, ...request });
    assert.deepEqual(end.entries, conversationTail(wholeFile(file), request.count, request.maxBytes).entries);
    return bytes;
  };
  const many = fixture(t, conversation(3000, { result: 2000 }));
  assert.ok((await read(many, { count: 50 })) < size(many) / 10);
  // Fewer than asked for in the whole file, each of them large.
  const few = fixture(t, conversation(30, { result: 400_000 }));
  assert.ok((await read(few, { count: 500, maxBytes: 600_000 })) < size(few) / 2);
});

test('the place is of the end that was shown, whatever was written since', async (t) => {
  const file = fixture(t, conversation(20));
  const row = { runtime: 'claude', file };
  const before = conversationTail(wholeFile(file), 5);
  const { entries, cursor, messages } = await run(claudeLike, { op: 'end', row, count: 5 });
  fs.appendFileSync(file, `${JSON.stringify(says('user', 'later'))}\n`);
  const place = { op: 'place', row, cursor, shown: entries.length, messages };
  assert.deepEqual(await run(claudeLike, place), { before: before.before, earlier: before.earlier });
  const next = await run(claudeLike, { op: 'tail', row, count: 5 });
  assert.equal(next.before, before.before + 1);
  assert.deepEqual(await run(claudeLike, place), { before: before.before, earlier: before.earlier }, 'asked again after the file was counted further');
});

test('a conversation with nothing in it has an end and a place', async (t) => {
  const file = fixture(t, [{ type: 'summary', summary: 's' }]);
  const row = { runtime: 'claude', file };
  const end = await run(claudeLike, { op: 'end', row, count: 5 });
  assert.deepEqual(end, { entries: [], messages: 0, cursor: fs.statSync(file).size });
  assert.deepEqual(await run(claudeLike, { op: 'place', row, cursor: end.cursor, shown: 0, messages: 0 }), { before: 0, earlier: 0 });
});

test('a CLI whose transcript is not the conversation line by line says at once where its end starts', async (t) => {
  const file = fixture(t, conversation(30));
  const mapped = { ...claudeLike, id: 'codex', toViewerEntries: (entries) => entries.map((entry) => ({ ...entry, viewer: true })) };
  const expected = { ...conversationTail(mapped.toViewerEntries(wholeFile(file)), 6), cursor: fs.statSync(file).size };
  for (const op of ['end', 'tail']) assert.deepEqual(await run(mapped, { op, row: { file }, count: 6 }), expected);
  const database = { ...claudeLike, id: 'opencode', readEntriesSince: () => ({ entries: wholeFile(file), cursor: 42, reset: false }) };
  for (const op of ['end', 'tail']) assert.deepEqual(await run(database, { op, row: {}, count: 6 }), { ...conversationTail(wholeFile(file), 6), cursor: 42 });
});

test('every entry of a session, the last line with no newline too, mapped by the CLI', async (t) => {
  const file = fixture(t, conversation(5), { tail: JSON.stringify(says('assistant', 'unfinished')) });
  const mapped = { ...claudeLike, toViewerEntries: (entries) => entries.map((entry) => ({ ...entry, viewer: true })) };
  const entries = await run(mapped, { op: 'entries', row: { file } });
  assert.deepEqual(
    entries,
    wholeFile(file).map((entry) => ({ ...entry, viewer: true })),
  );
  assert.equal(entries.at(-1).message.content[0].text, 'unfinished');
  await assert.rejects(run(claudeLike, { op: 'entries', row: { file: path.join(path.dirname(file), 'gone.jsonl') } }), /ENOENT/);
  await assert.rejects(run(claudeLike, { op: 'entries', row: { file: null } }), /path/);
});

test('the last thing the agent said is found from the end, with the whole conversation as the answer to compare to', async (t) => {
  const row = (file) => ({ runtime: 'claude', file });
  const near = fixture(t, conversation(40));
  assert.deepEqual(await run(claudeLike, { op: 'lastAssistant', row: row(near) }), lastAssistantMessage(wholeFile(near)));
  assert.equal((await run(claudeLike, { op: 'lastAssistant', row: row(near) })).text, 'answer 39');
  // A transcript larger than the first window: the answer is in the last of it, and the rest is not read.
  const large = fixture(t, conversation(200, { result: 3000 }));
  assert.ok(fs.statSync(large).size > 512 * 1024);
  assert.deepEqual(await run(claudeLike, { op: 'lastAssistant', row: row(large) }), lastAssistantMessage(wholeFile(large)));
  assert.equal((await run(claudeLike, { op: 'lastAssistant', row: row(large) })).text, 'answer 199');

  // The last answer is far from the end: a long tool result follows it, larger than the first windows.
  const far = fixture(t, [...conversation(3), toolCall('big'), toolResult('big', 3 * 1024 * 1024), toolResult('big2', 10)]);
  assert.deepEqual(await run(claudeLike, { op: 'lastAssistant', row: row(far) }), lastAssistantMessage(wholeFile(far)));
  assert.equal((await run(claudeLike, { op: 'lastAssistant', row: row(far) })).text, 'answer 2');

  // An answer that was cut off at the cut of a window is not mistaken for another.
  const cut = fixture(t, [says('assistant', 'only one'), ...Array.from({ length: 300 }, (_, i) => toolResult(`r${i}`, 2000))]);
  assert.deepEqual(await run(claudeLike, { op: 'lastAssistant', row: row(cut) }), { text: 'only one', truncated: false });

  const none = fixture(t, [says('user', 'hello'), toolCall('a')]);
  assert.deepEqual(await run(claudeLike, { op: 'lastAssistant', row: row(none) }), { text: '', truncated: false });
  const long = fixture(t, [says('assistant', 'z'.repeat(5000))]);
  const answer = await run(claudeLike, { op: 'lastAssistant', row: row(long) });
  assert.deepEqual([answer.text.length, answer.truncated], [4000, true]);
  const unfinished = fixture(t, [says('assistant', 'done')], { tail: JSON.stringify(says('assistant', 'still writing')) });
  assert.equal((await run(claudeLike, { op: 'lastAssistant', row: row(unfinished) })).text, 'still writing', 'as a transcript read whole to its end');
});

test('the recent entries hold at least the messages asked for, and say whether they are all there is', async (t) => {
  const mapped = { ...claudeLike, toViewerEntries: (entries) => entries.map((entry) => ({ ...entry, viewer: true })) };
  const big = fixture(t, conversation(400, { result: 3000 }));
  const row = { runtime: 'claude', file: big };
  const some = await run(mapped, { op: 'recent', row, messages: 20 });
  assert.equal(some.complete, false);
  assert.ok(some.entries.length < wholeFile(big).length / 2, 'only the end of the file');
  assert.equal(
    some.entries.every((entry) => entry.viewer),
    true,
  );
  assert.equal(some.entries.filter((entry) => entry.type === 'user' || entry.type === 'assistant').filter((entry) => entry.message?.content?.[0]?.type === 'text').length >= 20, true);
  assert.deepEqual(some.entries.at(-1), { ...wholeFile(big).at(-1), viewer: true });
  const everything = await run(mapped, { op: 'recent', row, messages: 10 ** 6 });
  assert.deepEqual(everything, { entries: wholeFile(big).map((entry) => ({ ...entry, viewer: true })), complete: true });
  // What the CLI has not finished writing waits for its newline, as in a read from a cursor.
  const open = fixture(t, conversation(2), { tail: JSON.stringify(says('assistant', 'still writing')) });
  assert.equal(
    (await run(claudeLike, { op: 'recent', row: { file: open }, messages: 10 ** 6 })).entries.some((entry) => entry.message?.content?.[0]?.text === 'still writing'),
    false,
  );
  // An entry that is not an object does not stop the count.
  const odd = fixture(t, [5, null, says('user', 'hello')]);
  assert.equal((await run(claudeLike, { op: 'recent', row: { file: odd }, messages: 1 })).complete, true);
});

test('a CLI that keeps its sessions in a database answers every read from its own reader, and no file is looked for', async () => {
  const calls = [];
  const entries = [says('user', 'asked'), says('assistant', 'answered'), says('user', 'again')];
  const database = {
    id: 'opencode',
    transcriptPath: () => {
      throw new Error('no file');
    },
    toViewerEntries: () => {
      throw new Error('already viewer entries');
    },
    readEntriesSince: (row, cursor) => {
      calls.push([row.sessionId, cursor]);
      return { entries, cursor: 3, reset: false };
    },
  };
  const row = { runtime: 'opencode', sessionId: 'ses_1' };
  assert.deepEqual(await run(database, { op: 'entries', row }), entries);
  assert.deepEqual(await run(database, { op: 'since', row, cursor: 2 }), { entries, cursor: 3, reset: false });
  assert.deepEqual(await run(database, { op: 'tail', row, count: 2 }), { ...conversationTail(entries, 2), cursor: 3 });
  assert.deepEqual(await run(database, { op: 'before', row, before: 2, count: 1 }), conversationBefore(entries, 2, 1));
  assert.deepEqual(await run(database, { op: 'lastAssistant', row }), { text: 'answered', truncated: false });
  assert.deepEqual(await run(database, { op: 'recent', row, messages: 1 }), { entries, complete: true });
  assert.deepEqual(
    calls.map(([, cursor]) => cursor),
    [0, 2, 0, 0, 0, 0],
  );
});

test("a read nobody knows is refused, and the CLI is the one of the session's row", async (t) => {
  await assert.rejects(runTranscriptRequest({ op: 'delete', row: {} }, harnessOf(claudeLike)), /Unknown transcript read: delete/);
  await assert.rejects(runTranscriptRequest({ op: 'constructor', row: {} }, harnessOf(claudeLike)), /Unknown transcript read: constructor/);
  const asked = [];
  const file = fixture(t, conversation(1));
  await runTranscriptRequest({ op: 'since', row: { runtime: 'codex', file }, cursor: 0 }, (runtime) => {
    asked.push(runtime);
    return claudeLike;
  });
  assert.deepEqual(asked, ['codex']);
});

test('the question the agent waits on is read with when the session was opened and the last stamp', async (t) => {
  const asks = { type: 'assistant', timestamp: new Date(10_000).toISOString(), message: { content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which?', options: [] }] } }] } };
  const row = { file: fixture(t, [asks]) };
  const read = await run(claudeLike, { op: 'openQuestion', row, since: 5000 });
  assert.equal(read.question.callId, 'q1');
  assert.deepEqual(await run(claudeLike, { op: 'openQuestion', row, since: 5000, stamp: read.stamp }), { stamp: read.stamp });
  assert.equal((await run(claudeLike, { op: 'openQuestion', row, since: 20_000 })).question, null);
});

test('one action is read again from the transcript it is in, as the CLI of its session wrote it', async (t) => {
  const file = fixture(t, [toolCall('t7'), toolResult('t7', 5), { type: 'event_msg', payload: { item: { id: 'i1', command: 'ls', aggregated_output: 'a b' } } }]);
  const action = (row, callId) => run(claudeLike, { op: 'action', row, action: { path: file, callId } });
  assert.deepEqual(await action({ runtime: 'claude', file }, 't7'), { input: '{}', output: 'ooooo' });
  assert.deepEqual(await action({ file }, 't7'), { input: '{}', output: 'ooooo' }, 'a row with no CLI is a Claude Code one');
  assert.deepEqual(await action({ runtime: 'codex', file }, 'i1'), { input: 'ls', output: 'a b' });
  assert.deepEqual(await action({ runtime: 'claude', file }, 'i1'), { input: null, output: null });
});

test('a read of an action that names no tool call is refused', async () => {
  await assert.rejects(async () => run(claudeLike, { op: 'action', row: {} }), /No tool call to read/);
});
