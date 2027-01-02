// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The log read from its end in pieces (src/main/installation/log-piece.ts), and as a paired device asks for it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { readLogPiece } = require(paths.file('src/main/installation/log-piece'));
const { createRemoteApi } = require(paths.file('src/main/remote-api'));
const { offerLog } = require(paths.file('src/main/remote-installation'));

function logOf(t, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'main.log');
  if (text !== undefined) fs.writeFileSync(file, text);
  return file;
}

/** The whole log, as a device that keeps asking for what is before puts it together. */
async function wholeOf(file, most) {
  const pieces = [];
  let piece = await readLogPiece(file, undefined, most);
  pieces.unshift(piece);
  while (piece.from > 0) {
    const next = await readLogPiece(file, piece.from, most);
    assert.ok(next.from < piece.from, 'each piece goes further back');
    piece = next;
    pieces.unshift(piece);
  }
  return pieces.map(({ text }) => text);
}

test('a short log is read whole, and nothing is before it', async (t) => {
  assert.deepEqual(await readLogPiece(logOf(t, 'one\ntwo\n')), { text: 'one\ntwo\n', from: 0 });
});

test('a long one comes in whole lines, from its end back, with nothing lost or said twice', async (t) => {
  const text = Array.from({ length: 40 }, (_, at) => `line ${at} perché no`).join('\n') + '\n';
  const pieces = await wholeOf(logOf(t, text), 100);
  assert.ok(pieces.length > 5);
  assert.equal(pieces.join(''), text);
  for (const piece of pieces) assert.match(piece, /^line \d+ perché no\n/);
});

test('a line longer than a piece does not stop the reading', async (t) => {
  const text = `first\n${'x'.repeat(350)}\nlast\n`;
  assert.equal((await wholeOf(logOf(t, text), 100)).join(''), text);
});

test('what is asked beyond the end, as after a new log began, is the end', async (t) => {
  assert.deepEqual(await readLogPiece(logOf(t, 'new\n'), 5000), { text: 'new\n', from: 0 });
});

test('no log is an empty one', async (t) => {
  assert.deepEqual(await readLogPiece(logOf(t)), { text: '', from: 0 });
  assert.deepEqual(await readLogPiece(logOf(t, '')), { text: '', from: 0 });
});

test('what looks like a secret is masked, and an endless line is cut', async (t) => {
  const { text } = await readLogPiece(logOf(t, `asked with Authorization: Bearer abcdef123456\n${'y'.repeat(3000)}\n`));
  assert.equal(text, `asked with Authorization: Bearer ***\n${'y'.repeat(2000)}…\n`);
});

test('a device reads the end, then what is before the byte it names', async (t) => {
  offerLog(() => logOf(t, 'one\ntwo\n'));
  const api = createRemoteApi({ getHandler: () => null });
  const call = (...params) => api.call('read-computer-log', params, { device: { id: 'phone' } });
  assert.deepEqual((await call()).result, { text: 'one\ntwo\n', from: 0 });
  assert.deepEqual((await call(4)).result, { text: 'one\n', from: 0 });
  assert.deepEqual((await call(null)).result, { text: 'one\ntwo\n', from: 0 });
  assert.match((await call(-1)).error, /Wrong parameter 1/);
  assert.match((await call('/etc/hosts')).error, /Wrong parameter 1/);
});
