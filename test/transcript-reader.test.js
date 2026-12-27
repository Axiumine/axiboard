// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readTranscriptSince } = require(srcPaths.file('transcript-reader'));

function tempTranscript(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transcript-reader-'));
  const file = path.join(dir, 'session.jsonl');
  fs.writeFileSync(file, content);
  return file;
}

test('reads everything, then only what was appended', async () => {
  const file = tempTranscript('{"n":1}\n{"n":2}\n');
  const first = await readTranscriptSince(file, 0);
  assert.deepEqual(first.entries, [{ n: 1 }, { n: 2 }]);
  assert.equal(first.cursor, fs.statSync(file).size);
  assert.deepEqual((await readTranscriptSince(file, first.cursor)).entries, []);
  fs.appendFileSync(file, '{"n":3,"text":"città"}\n');
  const next = await readTranscriptSince(file, first.cursor);
  assert.deepEqual(next.entries, [{ n: 3, text: 'città' }]);
  assert.equal(next.reset, false);
});

test('a line still being written waits for the next read', async () => {
  const file = tempTranscript('{"n":1}\n{"n":2,"te');
  const first = await readTranscriptSince(file, 0);
  assert.deepEqual(first.entries, [{ n: 1 }]);
  fs.appendFileSync(file, 'xt":"done"}\n');
  assert.deepEqual((await readTranscriptSince(file, first.cursor)).entries, [{ n: 2, text: 'done' }]);
});

test('blank and broken lines are skipped', async () => {
  const file = tempTranscript('{"n":1}\n\nnot json\n{"n":2}\n');
  assert.deepEqual((await readTranscriptSince(file, 0)).entries, [{ n: 1 }, { n: 2 }]);
});

test('a rewritten, shorter file is read again from the top', async () => {
  const file = tempTranscript('{"n":1}\n{"n":2}\n{"n":3}\n');
  const { cursor } = await readTranscriptSince(file, 0);
  fs.writeFileSync(file, '{"n":9}\n');
  assert.deepEqual(await readTranscriptSince(file, cursor), { entries: [{ n: 9 }], cursor: 8, reset: true });
});

test('a bad cursor counts as the start', async () => {
  const file = tempTranscript('{"n":1}\n');
  assert.deepEqual((await readTranscriptSince(file, -5)).entries, [{ n: 1 }]);
  assert.deepEqual((await readTranscriptSince(file, 1.5)).entries, [{ n: 1 }]);
});

// --- viewer entries for any CLI ---

const { readViewerEntriesSince } = require(srcPaths.file('transcript-reader'));

test('a file-based CLI is read from its transcript and mapped by the harness', async () => {
  const file = tempTranscript('{"n":1}\n{"n":2}\n');
  const harness = {
    transcriptPath: (row) => (row.sessionId === 's1' ? file : null),
    toViewerEntries: (entries) => entries.map((e) => ({ mapped: e.n })),
  };
  const read = await readViewerEntriesSince(harness, { sessionId: 's1' }, 0);
  assert.deepEqual(read.entries, [{ mapped: 1 }, { mapped: 2 }]);
  assert.equal(read.cursor, fs.statSync(file).size);
  assert.equal(read.reset, false);
});

test('a CLI with its own reader is asked directly, with the cursor it gave', async () => {
  const calls = [];
  const harness = {
    transcriptPath: () => {
      throw new Error('no file to read');
    },
    toViewerEntries: () => {
      throw new Error('already viewer entries');
    },
    readEntriesSince: (row, cursor) => {
      calls.push([row.sessionId, cursor]);
      return { entries: [{ x: 1 }], cursor: 9, reset: false };
    },
  };
  assert.deepEqual(await readViewerEntriesSince(harness, { sessionId: 's1' }, 4), { entries: [{ x: 1 }], cursor: 9, reset: false });
  assert.deepEqual(await readViewerEntriesSince(harness, { sessionId: 's1' }), { entries: [{ x: 1 }], cursor: 9, reset: false });
  assert.deepEqual(calls, [
    ['s1', 4],
    ['s1', 0],
  ]);
});

// --- the last entries of a conversation, and the pages before them ---

const { conversationTail, conversationBefore } = require(srcPaths.file('transcript-reader'));

const says = (type, text, extra = {}) => ({ type, message: { role: type, content: [{ type: 'text', text }] }, ...extra });
const toolCall = (id) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: {} }] } });
const toolResult = (id) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
const textOf = (entry) => entry.message.content[0].text;
/** `count` messages, the user's and the agent's in turn: m1, m2, … */
const messages = (count) => Array.from({ length: count }, (_, i) => says(i % 2 ? 'assistant' : 'user', `m${i + 1}`));

test('the tail is the end of the conversation, whatever the CLI wrote for itself after it', () => {
  const service = Array.from({ length: 600 }, () => ({ type: 'data-flow-records' }));
  const tail = conversationTail([...messages(4), ...service], 500);
  assert.deepEqual(tail.entries.map(textOf), ['m1', 'm2', 'm3', 'm4']);
  assert.deepEqual([tail.before, tail.earlier], [0, 0]);
});

test('entries marked isMeta are not part of the conversation', () => {
  const tail = conversationTail([says('user', 'm1'), says('user', 'caveat', { isMeta: true }), says('assistant', 'm2')], 2);
  assert.deepEqual(tail.entries.map(textOf), ['m1', 'm2']);
});

test('the tail says where it starts, and how many messages come before it', () => {
  const tail = conversationTail([says('user', 'm1'), toolCall('t1'), toolResult('t1'), says('assistant', 'm2'), says('user', 'm3')], 1);
  assert.deepEqual(tail.entries.map(textOf), ['m3']);
  // Four entries before it, but two messages: a tool call and its result are not messages.
  assert.deepEqual([tail.before, tail.earlier], [4, 2]);
});

test('a page before holds as many messages as asked, with the tool calls between them', () => {
  const entries = [says('user', 'm1'), says('assistant', 'm2'), toolCall('t1'), toolResult('t1'), says('assistant', 'm3'), says('user', 'm4')];
  const page = conversationBefore(entries, 5, 2);
  assert.deepEqual(page.entries, entries.slice(1, 5));
  assert.deepEqual([page.before, page.earlier], [1, 1]);
});

test('pages follow each other up to the first message, none twice and none missing', () => {
  const entries = messages(25).flatMap((message, i) => [{ type: 'data-flow-records' }, message, toolCall(`t${i}`), toolResult(`t${i}`)]);
  const tail = conversationTail(entries, 6);
  let held = tail.entries;
  let { before, earlier } = tail;
  const sizes = [];
  while (earlier) {
    const page = conversationBefore(entries, before, 10);
    sizes.push(earlier - page.earlier);
    held = [...page.entries, ...held];
    ({ before, earlier } = page);
  }
  assert.deepEqual(sizes, [10, 10, 3]);
  assert.equal(before, 0);
  assert.deepEqual(
    held,
    entries.filter((e) => e.type !== 'data-flow-records'),
  );
});

test('entries written meanwhile do not move the pages before', () => {
  const entries = messages(8);
  const { before } = conversationTail(entries, 4);
  const page = conversationBefore([...entries, ...messages(5)], before, 2);
  assert.deepEqual(page.entries.map(textOf), ['m3', 'm4']);
});

/** What the entries take in an answer. */
const bytesOf = (entries) => entries.reduce((bytes, entry) => bytes + Buffer.byteLength(JSON.stringify(entry)), 0);

test('a tail holds no more than the size of an answer, and says what comes before it', () => {
  const entries = messages(10);
  const tail = conversationTail(entries, 8, bytesOf(entries.slice(-3)));
  assert.deepEqual(tail.entries.map(textOf), ['m8', 'm9', 'm10']);
  assert.deepEqual([tail.before, tail.earlier], [7, 7]);
});

test('a page before holds no more than the size of an answer, and the pages still reach the first message', () => {
  const entries = messages(9);
  let before = entries.length;
  const pages = [];
  while (before) {
    const page = conversationBefore(entries, before, 100, bytesOf(entries.slice(1, 5)));
    pages.push(page.entries.map(textOf));
    ({ before } = page);
  }
  assert.deepEqual(pages, [['m6', 'm7', 'm8', 'm9'], ['m2', 'm3', 'm4', 'm5'], ['m1']]);
});

test('an entry larger than an answer is read alone, so that the pages go on past it', () => {
  const entries = [says('user', 'm1'), says('assistant', 'x'.repeat(500)), says('user', 'm3')];
  assert.deepEqual(conversationTail(entries, 3, 200).entries, [entries[2]]);
  assert.deepEqual(conversationBefore(entries, 2, 10, 200).entries, [entries[1]]);
  assert.deepEqual(conversationBefore(entries, 1, 10, 200).entries, [entries[0]]);
});

test('the size of an answer is counted in bytes, not in characters', () => {
  const entries = [says('user', 'è'.repeat(100)), says('assistant', 'è'.repeat(100))];
  assert.equal(conversationTail(entries, 2, JSON.stringify(entries).length).entries.length, 1);
  assert.equal(conversationTail(entries, 2, bytesOf(entries)).entries.length, 2);
});

test('a page asked past the end of a rewritten transcript stops at its end', () => {
  const page = conversationBefore(messages(2), 50, 10);
  assert.deepEqual(page.entries.map(textOf), ['m1', 'm2']);
  assert.deepEqual([page.before, page.earlier], [0, 0]);
});

test('a message is something to read: text, a picture or a command, not what wraps it', () => {
  const picture = { type: 'user', message: { content: [{ type: 'image', source: { type: 'base64', data: 'AA' } }] } };
  const command = says('user', '<command-name>/compact</command-name>');
  const plain = { type: 'user', message: { content: 'just text' } };
  const read = [picture, command, plain];
  const notRead = [says('user', '<system-reminder>for the model</system-reminder>'), says('user', '<local-command-stdout>Compacted.</local-command-stdout>'), says('assistant', '  '), { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'hmm' }] } }, { type: 'user' }];
  const last = says('user', 'last');
  for (const entry of read) assert.equal(conversationTail([entry, last], 1).earlier, 1, JSON.stringify(entry));
  for (const entry of notRead) assert.equal(conversationTail([entry, last], 1).earlier, 0, JSON.stringify(entry));
});

test('a file without any complete line yet gives nothing and keeps the cursor where it was', async () => {
  const file = tempTranscript('{"n":1,"te');
  assert.deepEqual(await readTranscriptSince(file, 0), { entries: [], cursor: 0, reset: false });
  assert.deepEqual(await readTranscriptSince(file, 4), { entries: [], cursor: 4, reset: false });
});

// --- the end of a transcript, and all of it ---

const { readFromEnd, readTranscriptEntries } = require(srcPaths.file('transcript-reader'));

/** `count` lines of exactly `width` bytes with their newline: {"n":0,"pad":"..."}. */
function fixedLines(count, width = 256) {
  return Array.from({ length: count }, (_, n) => {
    const head = `{"n":${n},"pad":"`;
    return `${head}${'x'.repeat(width - head.length - 3)}"}\n`;
  }).join('');
}

test('the end of a short transcript is all of it', async () => {
  const file = tempTranscript('{"n":1}\n{"n":2}\n');
  let asked = 0;
  const seen = await readFromEnd(
    file,
    () => {
      asked += 1;
      return undefined;
    },
    (entries) => entries,
    false,
  );
  assert.deepEqual(seen, [{ n: 1 }, { n: 2 }]);
  assert.equal(asked, 0, 'the whole file is not asked about, it is the answer');
  assert.deepEqual(
    await readFromEnd(
      tempTranscript(''),
      () => undefined,
      (entries) => entries,
      true,
    ),
    [],
  );
});

test('the end of a long transcript is read from its last whole lines, as many as it takes', async () => {
  const file = tempTranscript(fixedLines(10000));
  const windows = [];
  const found = await readFromEnd(
    file,
    (entries) => {
      windows.push(entries.length);
      return entries.length >= 3000 ? entries : undefined;
    },
    () => assert.fail('the file is not all of it'),
    false,
  );
  assert.equal(windows.length, 2, 'the second window, four times the first, holds enough');
  assert.ok(windows[0] < 1100 && windows[1] >= 3000);
  assert.equal(found.at(-1).n, 9999);
  assert.deepEqual(
    found.map((entry) => entry.n),
    Array.from({ length: found.length }, (_, i) => 10000 - found.length + i),
    'whole lines in a row, none cut',
  );
  assert.equal(
    found.every((entry) => entry.pad.length === 256 - 3 - `{"n":${entry.n},"pad":"`.length),
    true,
  );
});

test('a window that begins exactly at the start of a line keeps that line, and one that begins inside a line leaves it out', async () => {
  const exact = tempTranscript(fixedLines(4000, 256));
  const first = await readFromEnd(
    exact,
    (entries) => entries,
    () => assert.fail('not the whole file'),
    false,
  );
  assert.equal(first.length, 1024);
  assert.equal(first[0].n, 4000 - 1024);
  const inside = tempTranscript(fixedLines(4000, 255));
  const cut = await readFromEnd(
    inside,
    (entries) => entries,
    () => assert.fail('not the whole file'),
    false,
  );
  const size = 4000 * 255;
  const firstWhole = Math.ceil((size - 256 * 1024) / 255);
  assert.equal(cut[0].n, firstWhole);
  assert.equal(cut.length, 4000 - firstWhole);
});

test('the end of a transcript counts the text after its last newline only when it is asked to', async () => {
  const file = tempTranscript('{"n":1}\n{"n":2}');
  assert.deepEqual(
    await readFromEnd(
      file,
      () => undefined,
      (entries) => entries,
      true,
    ),
    [{ n: 1 }, { n: 2 }],
  );
  assert.deepEqual(
    await readFromEnd(
      file,
      () => undefined,
      (entries) => entries,
      false,
    ),
    [{ n: 1 }],
  );
});

test('all the entries of a transcript, the last line with no newline too, and a file that is not there is an error', async () => {
  assert.deepEqual(await readTranscriptEntries(tempTranscript('{"n":1}\n\nbroken\n{"n":2}')), [{ n: 1 }, { n: 2 }]);
  assert.deepEqual(await readTranscriptEntries(tempTranscript('')), []);
  await assert.rejects(readTranscriptEntries(path.join(os.tmpdir(), 'no-such-transcript.jsonl')), /ENOENT/);
  await assert.rejects(readTranscriptSince(path.join(os.tmpdir(), 'no-such-transcript.jsonl')), /ENOENT/);
  await assert.rejects(
    readFromEnd(
      path.join(os.tmpdir(), 'no-such-transcript.jsonl'),
      () => undefined,
      () => 0,
      true,
    ),
    /ENOENT/,
  );
});
