// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// conversation-counts.ts: how many entries and messages a transcript has up to a place, counted once. That the lines counted
// are not read again is seen by changing them under it, at the same length: what it says does not change.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ConversationCounts } = require(srcPaths.file('conversation-counts'));

const line = (value) => `${JSON.stringify(value)}\n`;
const says = (text) => line({ type: 'user', message: { role: 'user', content: text } });
const result = () => line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] } });
const note = () => line({ type: 'summary', summary: 'of the CLI itself' });
/** As long as `text`, and no entry. */
const blank = (text) => `${' '.repeat(text.length - 1)}\n`;

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conversation-counts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return (name, text) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    return file;
  };
}

test('the entries of the conversation and its messages, without what the CLI writes for itself', async (t) => {
  const text = note() + says('one') + result() + note() + says('two');
  const file = folder(t)('a.jsonl', text);
  assert.deepEqual(await new ConversationCounts().upTo(file, text.length), { cursor: text.length, conversation: 3, messages: 2 });
});

test('what was counted is not read again: only the lines added are', async (t) => {
  const first = says('one') + result();
  const file = folder(t)('a.jsonl', first);
  const counts = new ConversationCounts();
  await counts.upTo(file, first.length);
  fs.writeFileSync(file, blank(first) + says('two'));
  assert.deepEqual(await counts.upTo(file, first.length), { cursor: first.length, conversation: 2, messages: 1 });
  const all = first.length + says('two').length;
  assert.deepEqual(await counts.upTo(file, all), { cursor: all, conversation: 3, messages: 2 });
});

test('a place before the one counted, and a file written again shorter, are counted from the start', async (t) => {
  const write = folder(t);
  const text = says('one') + says('two') + says('three');
  const file = write('a.jsonl', text);
  const counts = new ConversationCounts();
  await counts.upTo(file, text.length);
  const one = says('one').length;
  assert.deepEqual(await counts.upTo(file, one), { cursor: one, conversation: 1, messages: 1 });
  await counts.upTo(file, text.length);
  write('a.jsonl', says('new'));
  assert.deepEqual(await counts.upTo(file, text.length + 50), { cursor: says('new').length, conversation: 1, messages: 1 });
});

test('a file that cannot be read is an error, and is counted once it is there', async (t) => {
  const file = folder(t)('a.jsonl', '');
  fs.rmSync(file);
  const counts = new ConversationCounts();
  await assert.rejects(counts.upTo(file, 10), /ENOENT/);
  fs.writeFileSync(file, says('one'));
  assert.equal((await counts.upTo(file, says('one').length)).messages, 1);
});

test('two hundred transcripts are kept in mind: the one asked about least recently goes first', async (t) => {
  const write = folder(t);
  const text = says('one');
  const counts = new ConversationCounts();
  const files = Array.from({ length: 201 }, (_, i) => write(`${i}.jsonl`, text));
  for (const file of files.slice(0, 200)) await counts.upTo(file, text.length);
  await counts.upTo(files[0], text.length); // asked about again: the second is the oldest now
  await counts.upTo(files[200], text.length);
  for (const file of files) fs.writeFileSync(file, blank(text));
  const messages = async (i) => (await counts.upTo(files[i], text.length)).messages;
  assert.deepEqual([await messages(0), await messages(200), await messages(2)], [1, 1, 1]);
  assert.equal(await messages(1), 0);
});
