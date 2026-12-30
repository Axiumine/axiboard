// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/terminal-links.test.js leaves out of shared/src/terminal-links.ts: the logical line read straight off the buffer.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Terminal } = require('@xterm/xterm');
const { logicalLine, findFileReferences } = require(srcPaths.file('shared/src/terminal-links.ts'));

const write = (terminal, text) => new Promise((resolve) => terminal.write(text, resolve));

test('logicalLine joins the wrapped rows of a line and maps each character to its cells', async (t) => {
  const terminal = new Terminal({ cols: 10, rows: 5, allowProposedApi: true });
  t.after(() => terminal.dispose());
  await write(terminal, 'abcdefghijklm\r\nnext');
  const line = logicalLine(terminal, 2);
  assert.equal(line.text.slice(0, 13), 'abcdefghijklm');
  assert.equal(line.first, 0, 'the first row of the wrapped line');
  assert.equal(line.cols, 10);
  assert.deepEqual(line.positions[0], { start: { x: 1, y: 1 }, end: { x: 1, y: 1 } });
  assert.deepEqual(line.positions[10], { start: { x: 1, y: 2 }, end: { x: 1, y: 2 } });
  assert.equal(logicalLine(terminal, 3).text.startsWith('next'), true, 'the next line starts its own');
  assert.equal(logicalLine(terminal, 99), null, 'a row the buffer lacks');
});

test('a Markdown link is read with the brackets its target holds, and a "[" with no link after it is none', () => {
  const found = (text) => findFileReferences(text).map((m) => m.reference);
  assert.deepEqual(found('[page](/work/app/[id]/page.tsx) and more'), ['/work/app/[id]/page.tsx']);
  assert.deepEqual(found('[x] y [z](/work/open.md) w'), ['/work/open.md']);
  assert.deepEqual(found('see] [b](/work/b.md)'), ['/work/b.md'], 'a "]" that nothing opened');
  assert.deepEqual(found('[page](/work/open.md'), ['page](/work/open.md'], 'a target that nothing closes is words as any other');
});
