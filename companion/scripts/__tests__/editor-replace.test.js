// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { EditorState, Text } = require('@codemirror/state');

const { changeTo } = require('../editor-page/replace');

const text = (value) => Text.of(value.split('\n'));
const made = (before, after) => {
  const state = EditorState.create({ doc: text(before) });
  const change = changeTo(state.doc, text(after));
  return { change, result: change ? state.update({ changes: change }).state.doc.toString() : before };
};

describe('one text in place of another', () => {
  it('changes only what differs', () => {
    expect(made('one\ntwo\nthree', 'one\n2\nthree')).toEqual({ change: { from: 4, to: 7, insert: '2' }, result: 'one\n2\nthree' });
    expect(made('aa', 'aaa')).toEqual({ change: { from: 2, to: 2, insert: 'a' }, result: 'aaa' });
    expect(made('aaa', 'a')).toEqual({ change: { from: 1, to: 3, insert: '' }, result: 'a' });
    expect(made('', 'new').result).toBe('new');
    expect(made('same', 'same').change).toBeNull();
  });

  it('never cuts a character of two units', () => {
    // The two faces have the same first unit; the flag and the letter after it the same last one.
    for (const [before, after] of [
      ['a😀b', 'a😁b'],
      ['x\u{1F600}', 'x\u{1FA00}'],
      ['\u{10000}', '\u{10400}'],
      ['\u{10400}z', '\u{10000}z'],
      ['\u{1F600}', '\u{1FE00}'],
    ]) {
      const { change, result } = made(before, after);
      expect(result).toBe(after);
      expect(change.insert.isWellFormed()).toBe(true);
    }
  });
});
