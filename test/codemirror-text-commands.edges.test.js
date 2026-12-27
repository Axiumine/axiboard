// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The commands on lines and case (src/renderer/editor/text-commands.ts) where the selections touch, where the text does not
// change and where a cursor has no word, on real editor states.
// The module is loaded as codemirror-text-commands.test.js loads it (an ES module): the coverage of the run keeps one form of a file.
const commands = () => import('../src/renderer/editor/text-commands.ts');

async function run(name, doc, ranges) {
  const cmd = (await commands())[name];
  const { EditorState, EditorSelection } = await import('@codemirror/state');
  let state = EditorState.create({
    doc,
    selection: EditorSelection.create(ranges.map(([from, to = from]) => EditorSelection.range(from, to))),
    extensions: [EditorState.allowMultipleSelections.of(true)],
  });
  const done = cmd({
    state,
    dispatch: (tr) => {
      state = tr.state;
    },
  });
  return { done, doc: state.doc.toString(), sel: state.selection.ranges.map((r) => [r.from, r.to]) };
}

test('a selection that ends where a line starts leaves that line out', async () => {
  // From "b" to the start of "c": only the first two lines are sorted.
  assert.deepEqual(await run('sortLinesAscending', 'b\na\nc', [[0, 4]]), { done: true, doc: 'a\nb\nc', sel: [[0, 3]] });
  assert.equal((await run('sortLinesDescending', 'a\nb\nc', [[0, 4]])).doc, 'b\na\nc');
});

test('selections on neighbouring or the same lines are one span of lines', async () => {
  // Each alone is one line, and nothing is sorted; together they are lines 1 and 2.
  assert.equal(
    (
      await run('sortLinesAscending', 'b\na\nz', [
        [0, 1],
        [2, 3],
      ])
    ).doc,
    'a\nb\nz',
  );
  // The second one is inside the first.
  assert.equal(
    (
      await run('sortLinesAscending', 'c\nb\na\nz', [
        [0, 5],
        [2, 3],
      ])
    ).doc,
    'a\nb\nc\nz',
  );
  assert.equal(
    (
      await run('sortLinesAscending', 'b\na\nz', [
        [0, 1],
        [4, 5],
      ])
    ).done,
    false,
    'two lines apart: one line each',
  );
});

test('joining the last line, or text that does not change, is nothing', async () => {
  assert.equal((await run('joinLines', 'a\nb', [[3]])).done, false);
  assert.equal((await run('deleteDuplicateLines', 'a\nb', [[0]])).done, false);
  assert.equal((await run('trimTrailingWhitespace', 'a\nb', [[0]])).done, false);
  assert.equal((await run('upperCase', 'ABC', [[1]])).done, false);
  assert.equal((await run('lowerCase', 'abc', [[0, 3]])).done, false);
});

test('a cursor that is not on a word keeps its place while another one changes its word', async () => {
  assert.deepEqual(await run('upperCase', 'ab  cd', [[0], [3]]), {
    done: true,
    doc: 'AB  cd',
    sel: [
      [0, 0],
      [3, 3],
    ],
  });
  assert.equal((await run('upperCase', 'ab  cd', [[3]])).done, false);
  assert.deepEqual(await run('upperCase', 'ß  ab', [[0], [4]]), {
    done: true,
    doc: 'SS  AB',
    sel: [
      [0, 0],
      [5, 5],
    ],
  });
});
