// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's screen, drawn from what its terminal was written, with the marks the reader of a CLI's prompt goes by.
import { readTuiPrompt, rowText } from '@axiboard/shared/tui-prompt-reader';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { screenRows } from '../../src/engine/screen-rows';

const RULE = '─'.repeat(40);
/** Claude's box, with `text` after its mark. */
const box = (text: string): string => [RULE, `❯ ${text}`, RULE].join('\r\n');

test('the screen keeps the marks of each character, and no space at the end of a row', async () => {
  const [row] = await screenRows('\u001b[1mb\u001b[22m\u001b[7mi\u001b[27m\u001b[38;5;3mc\u001b[39m\u001b[2md\u001b[22m   ', 20, 4);
  assert.deepEqual(row, {
    chars: ['b', 'i', 'c', 'd'],
    dim: [false, false, false, true],
    bold: [true, false, false, false],
    inverse: [false, true, false, false],
    fg: [null, null, 3, null],
  });
});

test('a placeholder in grey reads as an empty prompt, and what the user wrote as a draft', async () => {
  const empty = await screenRows(box('\u001b[2mTry "fix the tests"\u001b[22m'), 60, 8);
  assert.deepEqual(readTuiPrompt(empty, 'claude'), { text: '', confident: true, reason: null });
  const draft = await screenRows(box('fix the tests'), 60, 8);
  assert.equal(readTuiPrompt(draft, 'claude').text, 'fix the tests');
});

test('what moved the cursor is drawn where it moved it, and the last rows are the ones read', async () => {
  const drawn = await screenRows('old\r\n\u001b[2J\u001b[Hnew', 20, 4);
  assert.deepEqual(drawn.map(rowText), ['new', '', '', '']);
  const long = await screenRows(Array.from({ length: 100 }, (_, n) => `line ${n}`).join('\r\n'), 20, 10);
  assert.equal(long.length, 60);
  assert.deepEqual(
    [long[0], long.at(-1)].map((row) => rowText(row)),
    ['line 40', 'line 99'],
  );
});
