/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is drawn beside the lines of the editor page (scripts/editor-page/marks.ts).
const { Chunk } = require('@codemirror/merge');
const { EditorState } = require('@codemirror/state');
const { lineMarks } = require('@axiboard/shared/change-marks');

const { changeMarks, partsOf } = require('../editor-page/marks');
const { held } = require('../editor-page/held');

/** The marks of each line of `doc` against `base`, '' for none. */
function drawn(base, doc) {
  const [before, after] = [held(base), held(doc)];
  const marks = lineMarks(before, after, Chunk.build(before, after));
  return Array.from({ length: after.lines }, (_, i) => partsOf(marks, i + 1, i + 1).replaceAll('cm-change-', ''));
}

test('a new line, an edited one and the place of a removed one', () => {
  expect(drawn('one\ntwo\nthree', 'one\nTWO\nthree\nnew')).toEqual(['', 'bar changed start end', '', 'bar added start end']);
  expect(drawn('one\ntwo\nthree', 'one\nthree')).toEqual(['', 'deleted deleted-above']);
  expect(drawn('one\ntwo', 'one')).toEqual(['deleted deleted-below']);
  expect(drawn('', 'a\nb\nc')).toEqual(['bar added start', 'bar added', 'bar added end']);
  expect(drawn('one\r\ntwo', 'one\ntwo')).toEqual(['', '']);
});

test('the editor starts with them, and without a text to measure from', () => {
  for (const base of ['one', null]) expect(EditorState.create({ doc: 'two', extensions: [changeMarks(base)] }).doc.toString()).toBe('two');
});
