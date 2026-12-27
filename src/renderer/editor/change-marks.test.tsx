// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The change marks beside the line numbers, on real editor states and views: which line is new, edited or followed by
// removed lines, how the old lines are paired with the new ones, and the bars the gutter draws.
import { afterEach, describe, expect, test } from 'vitest';
import { EditorState, StateEffect, Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { must } from '../../../testing/must';
import { alignLines, changeField, changeMarks, chunkLines, markerFor, setChangeBase, setEditorChangeBase } from './change-marks';

type Marks = Record<number, string>;

/** An editor state comparing `text` with `base`. */
function comparing(base: string, text = base): EditorState {
  return EditorState.create({ doc: text, extensions: changeMarks() }).update({ effects: setChangeBase.of(base) }).state;
}

/** The marks as { line: 'added' | 'changed' | '^' (removed above) | '_' (below) } words, joined. */
function shown(state: EditorState): Marks {
  const out: Marks = {};
  for (const [line, mark] of [...state.field(changeField).marks].sort((a, b) => a[0] - b[0])) {
    out[line] = [mark.kind, mark.deletedAbove && '^', mark.deletedBelow && '_'].filter(Boolean).join(' ');
  }
  return out;
}

const marksOf = (base: string, text: string): Marks => shown(comparing(base, text));

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function editorOn(doc: string, extensions = changeMarks()): EditorView {
  const host = document.createElement('div');
  document.body.append(host);
  const view = new EditorView({ doc, extensions, parent: host });
  views.push(view);
  return view;
}

describe('which line is what', () => {
  test('the same text has no marks, whatever its line breaks', () => {
    expect(marksOf('a\nb\nc', 'a\nb\nc')).toEqual({});
    expect(marksOf('a\r\nb\r\n', 'a\nb\n')).toEqual({});
    expect(marksOf('a\rb', 'a\nb')).toEqual({});
  });

  test('a new line is added, wherever it goes', () => {
    expect(marksOf('a\nb\nc', 'a\nb\nnew\nc')).toEqual({ 3: 'added' });
    expect(marksOf('a\nb\nc', 'new\na\nb\nc')).toEqual({ 1: 'added' });
    expect(marksOf('a\nb', 'a\nb\nc')).toEqual({ 3: 'added' });
  });

  test('an edited line is changed, and a new one next to it stays new', () => {
    expect(marksOf('a\nb\nc', 'a\nbX\nc')).toEqual({ 2: 'changed' });
    expect(marksOf('a\nfoo bar\nc', 'a\nsomething\nfoo baz\nc')).toEqual({ 2: 'added', 3: 'changed' });
    expect(marksOf('a\nfoo bar\nc', 'a\nfoo baz\nsomething\nc')).toEqual({ 2: 'changed', 3: 'added' });
  });

  test('removed lines are a mark on the boundary where they were', () => {
    expect(marksOf('a\nb\nc', 'a\nc')).toEqual({ 2: '^' });
    expect(marksOf('a\nb\nc', 'b\nc')).toEqual({ 1: '^' });
    expect(marksOf('a\nb\nc', 'a\nb')).toEqual({ 2: '_' });
    expect(marksOf('a\nfoo one\nfoo two\nz', 'a\nfoo two!\nz')).toEqual({ 2: 'changed ^' });
  });

  test('an empty base makes every line new, and an empty text has none', () => {
    expect(marksOf('', 'a\nb')).toEqual({ 1: 'added', 2: 'added' });
    expect(marksOf('', '')).toEqual({});
    expect(marksOf('a\nb', '')).toEqual({ 1: 'changed _' });
  });

  test('stays right while typing, with the chunks updated and not measured again', () => {
    let state = comparing('a\nb\nc');
    state = state.update({ changes: { from: 1, insert: 'X' } }).state;
    expect(shown(state)).toEqual({ 1: 'changed' });
    state = state.update({ changes: { from: 1, to: 2 } }).state;
    expect(shown(state)).toEqual({});
    state = state.update({ selection: { anchor: 1 } }).state;
    expect(shown(state)).toEqual({});
    state = state.update({ effects: StateEffect.define<number>().of(1) }).state;
    expect(shown(state)).toEqual({});
  });

  test('has no marks until it has a base, and again none when the base is taken away', () => {
    const bare = EditorState.create({ doc: 'a\nb', extensions: changeMarks() });
    expect(shown(bare)).toEqual({});
    expect(shown(bare.update({ changes: { from: 0, insert: 'x' } }).state)).toEqual({});
    const marked = comparing('a', 'a\nb');
    expect(shown(marked)).toEqual({ 2: 'added' });
    expect(shown(marked.update({ effects: setChangeBase.of(null) }).state)).toEqual({});
  });
});

describe('the lines of a chunk', () => {
  test('are the lines it covers, or where it would start when it covers none', () => {
    const doc = Text.of(['one', 'two', 'three']);
    expect(chunkLines(doc, 0, 7)).toEqual({ first: 1, lines: ['one', 'two'] });
    expect(chunkLines(doc, 4, 13)).toEqual({ first: 2, lines: ['two', 'three'] });
    expect(chunkLines(doc, 4, 4)).toEqual({ first: 2, lines: [] });
    expect(chunkLines(doc, 99, 99)).toEqual({ first: 4, lines: [] });
  });
});

describe('pairing the old lines with the new ones', () => {
  test('keeps equal lines together first, then the most alike', () => {
    expect(alignLines(['a', 'b', 'c'], ['a', 'b', 'c'])).toEqual([0, 1, 2]);
    expect(alignLines(['a', 'b'], ['x', 'a', 'b'])).toEqual([-1, 0, 1]);
    expect(alignLines(['foo bar'], ['something', 'foo baz'])).toEqual([-1, 0]);
    expect(alignLines(['x'], ['y', 'z'])).toEqual([0, -1]);
    expect(alignLines([], ['a'])).toEqual([-1]);
    expect(alignLines(['a'], [])).toEqual([]);
  });

  test('takes blank lines and lines with only blanks as alike', () => {
    expect(alignLines(['  '], ['\t'])).toEqual([0]);
    expect(alignLines(['abcdef'], ['abcxyz'])).toEqual([0]);
  });

  test('pairs them in order when a change is too big to compare line by line', () => {
    const many = Array.from({ length: 300 }, (_, i) => `old ${i}`);
    const fewer = Array.from({ length: 200 }, (_, i) => `new ${i}`);
    const pairs = alignLines(many, fewer);
    expect(pairs).toHaveLength(300 - 100);
    expect(pairs.slice(0, 3)).toEqual([0, 1, 2]);
    expect(pairs.at(-1)).toBe(199);
    const longer = alignLines(fewer, many);
    expect(longer.slice(195, 205)).toEqual([195, 196, 197, 198, 199, -1, -1, -1, -1, -1]);
  });
});

describe('the marker of a line', () => {
  const marks = (entries: [number, Partial<{ kind: 'added' | 'changed' | null; deletedAbove: boolean; deletedBelow: boolean }>][]) => new Map(entries.map(([line, mark]) => [line, { kind: null, deletedAbove: false, deletedBelow: false, ...mark }]));

  test('is none for a line nothing happened to', () => {
    expect(markerFor(new Map(), 1, 1)).toBeNull();
    expect(markerFor(marks([[2, { kind: 'added' }]]), 1, 1)).toBeNull();
  });

  test('rounds the ends of a run of lines of one kind', () => {
    const run = marks([
      [2, { kind: 'added' }],
      [3, { kind: 'added' }],
      [4, { kind: 'added' }],
    ]);
    expect(markerFor(run, 2, 2)).toMatchObject({ kind: 'added', start: true, end: false });
    expect(markerFor(run, 3, 3)).toMatchObject({ kind: 'added', start: false, end: false });
    expect(markerFor(run, 4, 4)).toMatchObject({ kind: 'added', start: false, end: true });
    expect(
      markerFor(
        marks([
          [1, { kind: 'changed' }],
          [2, { kind: 'added' }],
        ]),
        1,
        1,
      ),
    ).toMatchObject({ start: true, end: true });
  });

  test('takes a folded block as changed when one line of it is, and sees removed lines inside it', () => {
    const block = marks([
      [1, { kind: 'added' }],
      [2, { kind: 'changed' }],
      [3, { kind: 'added' }],
    ]);
    expect(markerFor(block, 1, 3)).toMatchObject({ kind: 'changed' });
    const dash = marks([[3, { deletedAbove: true }]]);
    expect(markerFor(dash, 1, 3)).toMatchObject({ kind: null, deletedAbove: false, deletedBelow: true });
    expect(markerFor(marks([[2, { deletedBelow: true }]]), 1, 2)).toMatchObject({ deletedBelow: true });
  });

  test('ends a bar where removed lines come next', () => {
    const next = marks([
      [1, { kind: 'added' }],
      [2, { deletedAbove: true }],
    ]);
    expect(markerFor(next, 1, 1)).toMatchObject({ kind: 'added', end: true });
    const below = marks([[1, { kind: 'changed', deletedAbove: true, deletedBelow: true }]]);
    expect(markerFor(below, 1, 1)).toMatchObject({ kind: 'changed', start: true, end: true, deletedAbove: true, deletedBelow: true });
  });

  test('is told apart by what it draws, and draws a bar and a dash for each', () => {
    const one = markerFor(marks([[1, { kind: 'added', deletedAbove: true, deletedBelow: true }]]), 1, 1);
    const same = markerFor(marks([[1, { kind: 'added', deletedAbove: true, deletedBelow: true }]]), 1, 1);
    const other = markerFor(marks([[1, { kind: 'changed', deletedAbove: true, deletedBelow: true }]]), 1, 1);
    expect(same).not.toBeNull();
    expect(other).not.toBeNull();
    expect(one?.eq(must(same))).toBe(true);
    expect(one?.eq(must(other))).toBe(false);
    for (const change of [{ start: false }, { end: false }, { deletedAbove: false }, { deletedBelow: false }]) {
      const marker = markerFor(marks([[1, { kind: 'added', deletedAbove: true, deletedBelow: true }]]), 1, 1);
      expect(marker).not.toBeNull();
      Object.assign(must(marker), change);
      expect(marker?.eq(must(one))).toBe(false);
    }
    const dom = one?.toDOM();
    expect([...(dom?.children ?? [])].map((child) => child.className)).toEqual(['cm-change-bar cm-change-added cm-change-start cm-change-end', 'cm-change-deleted cm-change-deleted-above', 'cm-change-deleted cm-change-deleted-below']);
    const dash = markerFor(marks([[1, { deletedAbove: true }]]), 1, 1);
    expect([...(dash?.toDOM().children ?? [])].map((child) => child.className)).toEqual(['cm-change-deleted cm-change-deleted-above']);
    const opening = markerFor(
      marks([
        [1, { kind: 'added' }],
        [2, { kind: 'added' }],
      ]),
      1,
      1,
    );
    expect([...(opening?.toDOM().children ?? [])].map((child) => child.className)).toEqual(['cm-change-bar cm-change-added cm-change-start']);
    const bare = markerFor(
      marks([
        [1, { kind: 'changed' }],
        [2, { kind: 'changed' }],
      ]),
      2,
      2,
    );
    expect([...(bare?.toDOM().children ?? [])].map((child) => child.className)).toEqual(['cm-change-bar cm-change-changed cm-change-end']);
  });
});

describe('the gutter of an editor', () => {
  test('marks nothing until it is given a base, then draws the marks and takes them away', () => {
    const view = editorOn('a\nb\nc');
    expect(view.dom.querySelectorAll('.cm-change-bar')).toHaveLength(0);
    setEditorChangeBase(view, 'a\nc');
    expect(view.dom.querySelectorAll('.cm-change-added')).toHaveLength(1);
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    expect(view.dom.querySelectorAll('.cm-change-bar').length).toBeGreaterThan(0);
    setEditorChangeBase(view, null);
    expect(view.dom.querySelectorAll('.cm-change-bar')).toHaveLength(0);
  });

  test('is left alone by a base that is the one it has, and by an editor without marks', () => {
    const view = editorOn('a');
    setEditorChangeBase(view, 'a');
    const field = view.state.field(changeField);
    setEditorChangeBase(view, 'a');
    expect(view.state.field(changeField)).toBe(field);
    setEditorChangeBase(view, undefined);
    expect(view.state.field(changeField).text).toBeNull();
    const plain = editorOn('a', []);
    expect(() => setEditorChangeBase(plain, 'b')).not.toThrow();
    expect(plain.state.field(changeField, false)).toBeUndefined();
    expect(() => setEditorChangeBase(null, 'b')).not.toThrow();
    expect(() => setEditorChangeBase(undefined, 'b')).not.toThrow();
  });
});
