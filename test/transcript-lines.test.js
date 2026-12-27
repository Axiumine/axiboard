// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// transcript-lines.ts: a range of a transcript read a piece at a time and parsed a line at a time, whatever the size of
// the pieces, with the lines that do not parse, or are too long, left out.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { parseLines, MAX_LINE_BYTES } = require(srcPaths.file('transcript-lines'));

/** Parses bytes [from, to) of `text`, as the file has them, or all of it. */
async function parse(t, text, options = {}, range = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transcript-lines-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'session.jsonl');
  fs.writeFileSync(file, text);
  const handle = await fs.promises.open(file, 'r');
  try {
    return await parseLines(handle, range.from ?? 0, range.to ?? Buffer.byteLength(text), options);
  } finally {
    await handle.close();
  }
}

/** Collects what is said on the console while `run` goes on. */
async function warned(t, run) {
  const told = [];
  const warn = console.warn;
  console.warn = (...args) => told.push(args.join(' '));
  try {
    return { result: await run(), told };
  } finally {
    console.warn = warn;
  }
}

test('every complete line is an entry, and the end is just past the last newline', async (t) => {
  const text = '{"n":1}\n{"n":2}\n{"n":3,"te';
  assert.deepEqual(await parse(t, text), { entries: [{ n: 1 }, { n: 2 }], end: 16 });
});

test('the pieces can be as small as a byte: the lines, and the letters in them, come out the same', async (t) => {
  const text = '{"n":1,"s":"città ✓ 🎉"}\n\n{"n":2}\r\nnot json\n{"n":3}\n';
  const whole = await parse(t, text);
  assert.deepEqual(
    whole.entries.map((entry) => entry.n),
    [1, 2, 3],
  );
  assert.equal(whole.entries[0].s, 'città ✓ 🎉');
  for (const pieceBytes of [1, 2, 3, 5, 7, 64]) assert.deepEqual(await parse(t, text, { pieceBytes }), whole, `pieces of ${pieceBytes}`);
});

test('a blank line, a line of spaces and a line that is not JSON are left out', async (t) => {
  assert.deepEqual((await parse(t, '\n   \n\r\n{"a":1}\nbroken\n{"a":\n{"a":2}\n')).entries, [{ a: 1 }, { a: 2 }]);
});

test('a range starts where it is told, and the cursor it ends at counts from the file', async (t) => {
  const text = '{"n":1}\n{"n":2}\n{"n":3}\n';
  assert.deepEqual(await parse(t, text, {}, { from: 8 }), { entries: [{ n: 2 }, { n: 3 }], end: 24 });
  assert.deepEqual(await parse(t, text, {}, { from: 8, to: 16 }), { entries: [{ n: 2 }], end: 16 });
  assert.deepEqual(await parse(t, text, {}, { from: 3, to: 5 }), { entries: [], end: 3 }, 'no newline, no line: the end stays where it began');
  assert.deepEqual(await parse(t, '', {}), { entries: [], end: 0 });
});

test('the text after the last newline is a line when it is asked to be, and only when it parses', async (t) => {
  assert.deepEqual((await parse(t, '{"n":1}\n{"n":2}', { unterminated: true })).entries, [{ n: 1 }, { n: 2 }]);
  assert.deepEqual((await parse(t, '{"n":1}\n{"n":2', { unterminated: true })).entries, [{ n: 1 }]);
  assert.deepEqual((await parse(t, '{"n":1}\n   ', { unterminated: true })).entries, [{ n: 1 }]);
  assert.deepEqual((await parse(t, '{"n":1}\n', { unterminated: true })).entries, [{ n: 1 }]);
  assert.deepEqual((await parse(t, '{"n":1}\n{"n":2}', { unterminated: true, pieceBytes: 3 })).entries, [{ n: 1 }, { n: 2 }]);
  assert.deepEqual(await parse(t, '{"n":1}\n{"n":2}'), { entries: [{ n: 1 }], end: 8 }, 'not asked: it waits for its newline');
});

test('a range that began inside a line leaves that line out, whatever the pieces', async (t) => {
  const text = '{"n":1}\n{"n":2}\n{"n":3}\n';
  for (const pieceBytes of [1, 4, 1024]) {
    assert.deepEqual((await parse(t, text, { skipFirst: true, pieceBytes }, { from: 3 })).entries, [{ n: 2 }, { n: 3 }], `pieces of ${pieceBytes}`);
  }
  assert.deepEqual((await parse(t, text, { skipFirst: true }, { from: 7 })).entries, [{ n: 2 }, { n: 3 }], 'from the newline that ends the line before');
  assert.deepEqual((await parse(t, '{"n":1}\n{"n":2', { skipFirst: true, unterminated: true }, { from: 3 })).entries, [], 'one line, left out');
});

test('a line over the limit is left out and told, and the lines around it are read', async (t) => {
  const text = `{"n":1}\n{"big":"${'x'.repeat(100)}"}\n{"n":2}\n`;
  for (const pieceBytes of [1, 7, 4096]) {
    const { result, told } = await warned(t, () => parse(t, text, { maxLine: 50, pieceBytes, label: '/work/s.jsonl' }));
    assert.deepEqual(result.entries, [{ n: 1 }, { n: 2 }], `pieces of ${pieceBytes}`);
    assert.equal(result.end, Buffer.byteLength(text));
    assert.equal(told.length, 1);
    assert.match(told[0], /1 line\(s\) over 50 bytes left out of \/work\/s\.jsonl/);
  }
  const exact = '{"n":1}\n';
  assert.deepEqual((await parse(t, exact, { maxLine: 7 })).entries, [{ n: 1 }], 'a line as long as the limit is read');
});

test('a line over the limit with no newline yet is left out when the text after the last newline counts, and waits when it does not', async (t) => {
  const text = `{"n":1}\n${'y'.repeat(100)}`;
  const counted = await warned(t, () => parse(t, text, { maxLine: 50, unterminated: true, pieceBytes: 9 }));
  assert.deepEqual(counted.result, { entries: [{ n: 1 }], end: 8 });
  assert.match(counted.told[0], /1 line\(s\) over 50 bytes left out of a transcript/);
  const waiting = await warned(t, () => parse(t, text, { maxLine: 50, pieceBytes: 9 }));
  assert.deepEqual(waiting.result, { entries: [{ n: 1 }], end: 8 });
  assert.deepEqual(waiting.told, []);
});

test('a range that began inside a line over the limit leaves that line out without telling', async (t) => {
  const text = `${'z'.repeat(100)}\n{"n":2}\n`;
  const { result, told } = await warned(t, () => parse(t, text, { maxLine: 50, skipFirst: true, pieceBytes: 8 }, { from: 5 }));
  assert.deepEqual(result.entries, [{ n: 2 }]);
  assert.deepEqual(told, []);
});

test('the limit is large: a line of several megabytes is read, and a file that is shorter than it was ends the read', async (t) => {
  assert.ok(MAX_LINE_BYTES >= 32 * 1024 * 1024);
  const big = `{"s":"${'a'.repeat(3 * 1024 * 1024)}"}\n{"n":2}\n`;
  const read = await parse(t, big);
  assert.deepEqual([read.entries.length, read.entries[0].s.length, read.entries[1]], [2, 3 * 1024 * 1024, { n: 2 }]);
  let asked = 0;
  // It fills the buffer it is given, as a file does: what is in it before is anything at all.
  const shrunk = {
    read: async (buffer, offset) => {
      asked += 1;
      return { bytesRead: asked === 1 ? buffer.write('{"n": 1}', offset) : 0 };
    },
  };
  assert.deepEqual(await parseLines(shrunk, 0, 1000), { entries: [], end: 0 }, 'what it had held no newline: nothing, and the cursor stays');
  assert.equal(asked, 2);
});
