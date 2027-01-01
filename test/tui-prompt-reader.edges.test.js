// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt reader's (tui-prompt-reader.ts) edges that the screens of tui-prompt-reader.test.js do not draw: a screen with
// no box, a box too far from the end, no width given, a terminal that is not there, and the helpers it exports.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../src/renderer/views/prompt-improver/tui-prompt-reader.ts');

const R = T.rowFromText;
const plain = (t) => R(t);
const rule = () => plain('─'.repeat(100));
const bold = (t) => R(t, (i) => ({ bold: i === 0 }));
const NOT_FOUND = { text: '', confident: false, reason: 'The input box was not found.' };
const GREY = 0x808080;

test('the text of a row, and of a row that is not there', () => {
  assert.equal(T.rowText(plain('a b')), 'a b');
  assert.equal(T.rowText(undefined), '');
});

test('lines joined back: wrapped ones become one, a short line before another stays', () => {
  const long = 'word '.repeat(19).trim();
  assert.equal(T.joinLines([long, 'continues here'], 100), `${long} continues here`);
  assert.equal(T.joinLines(['short', 'next'], 100), 'short\nnext');
  assert.equal(T.joinLines(['a', 'b'], 0), 'a\nb');
});

test('Claude: a box whose first row has no prompt mark, and no scrolling, is not the prompt box', () => {
  assert.deepEqual(T.readTuiPrompt([rule(), plain('  just a line'), rule()], 'claude', { cols: 100 }), NOT_FOUND);
});

test("Claude: a box with a lot written under it is an old one, and no width given is the first row's", () => {
  const below = Array.from({ length: 13 }, (_, i) => plain(`  later output ${i}`));
  assert.deepEqual(T.readTuiPrompt([rule(), plain('❯ old'), rule(), ...below], 'claude', { cols: 100 }), NOT_FOUND);
  assert.deepEqual(T.readTuiPrompt([rule(), plain('❯ new prompt'), rule()], 'claude'), { text: 'new prompt', confident: true, reason: null });
});

test("Codex: a composer far above the end is an old one, and no width given is the row's", () => {
  const below = Array.from({ length: 31 }, (_, i) => plain(`  later output ${i}`));
  assert.deepEqual(T.readTuiPrompt([bold('› old'), ...below], 'codex', { cols: 100 }), NOT_FOUND);
  assert.deepEqual(T.readTuiPrompt([bold('› fix it'), plain(''), plain('  gpt-5')], 'codex'), { text: 'fix it', confident: true, reason: null });
});

test('Codex: with no empty row before the footer, the composer goes down to the last row', () => {
  assert.equal(T.readTuiPrompt([bold('› fix it'), plain('  and that')], 'codex', { cols: 100 }).text, 'fix it\nand that');
});

test("OpenCode: no closing row, or no box above it, is no prompt; no width given is the status row's", () => {
  assert.deepEqual(T.readTuiPrompt([plain('nothing here')], 'opencode', { cols: 100 }), NOT_FOUND);
  assert.deepEqual(T.readTuiPrompt([plain('  no bar'), plain(`  ╹${'▀'.repeat(20)}`)], 'opencode', { cols: 100 }), NOT_FOUND);
  const bar = (t, style) => R(`  ┃${t}`, style);
  const screen = [bar(''), bar('  typed words'), bar(''), bar('  Build · Opus'), plain(`  ╹${'▀'.repeat(20)}`)];
  assert.deepEqual(T.readTuiPrompt(screen, 'opencode'), { text: 'typed words', confident: true, reason: null });
});

test('OpenCode: the placeholder text in the text colour, with no grey row to tell it by, is an empty box', () => {
  const bar = (t) => R(`  ┃${t}`);
  const screen = [bar(''), bar('  Ask anything… "What is the tech stack?"'), bar(''), bar('  Build'), plain(`  ╹${'▀'.repeat(20)}`)];
  assert.deepEqual(T.readTuiPrompt(screen, 'opencode', { cols: 100 }), { text: '', confident: true, reason: null });
  const grey = (t) => R(`  ┃${t}`, (i, ch) => ({ fg: ch === '·' ? GREY : null }));
  const typed = [bar(''), bar('  Ask anything else'), bar(''), grey('  Build · Opus'), plain(`  ╹${'▀'.repeat(20)}`)];
  assert.equal(T.readTuiPrompt(typed, 'opencode', { cols: 100 }).text, 'Ask anything else');
});

test('a reader that fails on a row it cannot read finds no box', () => {
  assert.deepEqual(T.readTuiPrompt([{}], 'claude', { cols: 100 }), NOT_FOUND);
  // A row the screen has none of, over the row that closes OpenCode's box.
  assert.deepEqual(T.readTuiPrompt([undefined, plain(`  ╹${'▀'.repeat(20)}`)], 'opencode', { cols: 100 }), NOT_FOUND);
});

test('keys for no text', () => {
  assert.equal(T.clearKeys(undefined), `\x05${'\x7f'.repeat(4)}`);
  assert.equal(T.typeKeys(undefined), '');
});

test('rows from a terminal: none without a buffer, a blank cell for an empty one, and the null cell handed to the reader', () => {
  assert.deepEqual(T.rowsFromXterm(null), []);
  assert.deepEqual(T.rowsFromXterm({ rows: 1 }), []);
  assert.deepEqual(T.rowsFromXterm({ rows: 1, buffer: {} }), []);
  const handed = [];
  const cell = { getChars: () => '', getWidth: () => 1, isDim: () => 0, isBold: () => 0, isInverse: () => 0, isFgDefault: () => true, getFgColor: () => 0 };
  const line = {
    length: 2,
    getCell: (x, given) => {
      handed.push(given);
      return x === 0 ? cell : { ...cell, getChars: () => 'a' };
    },
  };
  const terminal = { rows: 2, buffer: { active: { baseY: 0, getNullCell: () => 'null cell', getLine: (y) => (y === 0 ? line : undefined) } } };
  const rows = T.rowsFromXterm(terminal);
  assert.deepEqual(
    rows.map((row) => row.chars),
    [[' ', 'a'], []],
  );
  assert.deepEqual(handed, ['null cell', 'null cell']);
});
