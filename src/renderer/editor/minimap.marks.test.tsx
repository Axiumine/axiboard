// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The minimap's places and marks: where its slider and its lines are for an editor's scroll, which line a click
// lands on, and the find matches, diff changes and diagnostics it draws.
import { describe, expect, test } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { MergeView, unifiedMergeView } from '@codemirror/merge';
import { setDiagnostics } from '@codemirror/lint';
import { editorRegExp, searchState, setSearchQuery } from './find';
import { diagnosticMarks, diffMarks, lineAtY, minimapLayout, searchMarks } from './minimap';

const input = { lines: 100, height: 100, scrollTop: 0, scrollHeight: 1000, clientHeight: 200, firstVisible: 1, lastVisible: 20 };

describe('minimapLayout', () => {
  test('a file that fits has no scroll of its own, and draws all of its lines', () => {
    expect(minimapLayout({ ...input, lines: 30 })).toEqual({ offset: 0, sliderTop: 0, sliderHeight: 40, firstDrawn: 1, lastDrawn: 30, total: 60 });
  });

  test('a file taller than the minimap scrolls with the editor, in proportion', () => {
    const top = minimapLayout(input);
    expect(top).toMatchObject({ offset: 0, firstDrawn: 1, lastDrawn: 50, total: 200 });
    const middle = minimapLayout({ ...input, scrollTop: 400, firstVisible: 40, lastVisible: 60 });
    expect(middle.offset).toBe(50);
    expect(middle.sliderTop).toBe(78 - 50);
    expect(middle).toMatchObject({ firstDrawn: 26, lastDrawn: 75 });
    const bottom = minimapLayout({ ...input, scrollTop: 800, firstVisible: 80, lastVisible: 100 });
    expect(bottom).toMatchObject({ offset: 100, firstDrawn: 51, lastDrawn: 100 });
  });

  test('a scroll beyond its range, or an editor that does not scroll, stays inside', () => {
    expect(minimapLayout({ ...input, scrollTop: 5000 }).offset).toBe(100);
    expect(minimapLayout({ ...input, scrollTop: -50 }).offset).toBe(0);
    expect(minimapLayout({ ...input, scrollHeight: 200, scrollTop: 40 }).offset).toBe(0);
    expect(minimapLayout({ ...input, scrollHeight: 100 }).offset).toBe(0);
  });

  test('the slider is at least two lines tall, and the line height can be changed', () => {
    expect(minimapLayout({ ...input, firstVisible: 5, lastVisible: 5 }).sliderHeight).toBe(4);
    expect(minimapLayout({ ...input, lineHeight: 4, lines: 10 })).toMatchObject({ total: 40, sliderHeight: 80, lastDrawn: 10 });
  });
});

describe('lineAtY', () => {
  const layout = { offset: 10, sliderTop: 0, sliderHeight: 4, firstDrawn: 6, lastDrawn: 55, total: 200 };

  test("is the line under a point, counting the minimap's own scroll", () => {
    expect(lineAtY(layout, 0, 100)).toBe(6);
    expect(lineAtY(layout, 20, 100)).toBe(16);
    expect(lineAtY(layout, 21, 100)).toBe(16);
    expect(lineAtY(layout, 4, 100, 4)).toBe(4);
  });

  test('stays between the first line and the last', () => {
    expect(lineAtY({ ...layout, offset: 0 }, -30, 100)).toBe(1);
    expect(lineAtY(layout, 9999, 100)).toBe(100);
  });
});

describe('searchMarks', () => {
  /** A state whose find bar searches `query`, with `anchor` and `head` selected. */
  function searched(doc: string, query: string, selection?: { anchor: number; head: number }): EditorState {
    const state = EditorState.create({ doc, ...(selection ? { selection } : {}), extensions: [searchState] });
    const regex = editorRegExp({ query, isRegex: false, matchCase: true, wholeWord: false });
    return state.update({ effects: setSearchQuery.of({ regex, scope: null }) }).state;
  }

  test('is nothing without a find bar, without a query or without a match', () => {
    expect(searchMarks(EditorState.create({ doc: 'abc' }))).toEqual([]);
    expect(searchMarks(EditorState.create({ doc: 'abc', extensions: [searchState] }))).toEqual([]);
    expect(searchMarks(searched('abc', 'zzz'))).toEqual([]);
  });

  test('each match is a line and its columns; the one selected is active', () => {
    const state = searched('foo bar\nbar foo\nfoofoo', 'foo', { anchor: 12, head: 15 });
    expect(searchMarks(state)).toEqual([
      { line: 1, fromCol: 0, toCol: 3, active: false },
      { line: 2, fromCol: 4, toCol: 7, active: true },
      { line: 3, fromCol: 0, toCol: 3, active: false },
      { line: 3, fromCol: 3, toCol: 6, active: false },
    ]);
  });

  test('a match that ends past its line is cut at the line, and is at least one column wide', () => {
    const state = searched('ab\ncd', 'b\nc');
    expect(searchMarks(state)).toEqual([{ line: 1, fromCol: 1, toCol: 2, active: false }]);
  });
});

describe('diffMarks', () => {
  const unified = (original: string, doc: string) => EditorState.create({ doc, extensions: [unifiedMergeView({ original })] });

  test('is nothing without a diff, and nothing where the text is the same', () => {
    expect(diffMarks(EditorState.create({ doc: 'a' }))).toEqual([]);
    expect(diffMarks(unified('a\nb\n', 'a\nb\n'))).toEqual([]);
  });

  test('added lines, changed lines and the place where lines were deleted', () => {
    const original = 'one\ntwo\nthree\nfour\nfive\nsix\n';
    const doc = 'one\nTWO\nthree\nfive\nsix\nseven\neight\n';
    expect(diffMarks(unified(original, doc))).toEqual([
      { fromLine: 2, toLine: 2, kind: 'changed' },
      { fromLine: 4, toLine: 4, kind: 'deleted' },
      { fromLine: 6, toLine: 7, kind: 'added' },
    ]);
  });

  test('a deletion at the very end is on the last line', () => {
    expect(diffMarks(unified('a\nb\nc\n', 'a\nb\n'))).toEqual([{ fromLine: 3, toLine: 3, kind: 'deleted' }]);
  });

  test('the original side of a two-column diff has none; the modified side has', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const merge = new MergeView({ a: { doc: 'a\nb\n' }, b: { doc: 'a\nc\n' }, parent: host });
    expect(diffMarks(merge.a.state)).toEqual([]);
    expect(diffMarks(merge.b.state)).toEqual([{ fromLine: 2, toLine: 2, kind: 'changed' }]);
    merge.destroy();
    host.remove();
  });
});

describe('diagnosticMarks', () => {
  function diagnosed(doc: string, ...diagnostics: { from: number; to: number; severity: 'error' | 'warning' | 'info' | 'hint' }[]): EditorState {
    const base = EditorState.create({ doc });
    return base.update(
      setDiagnostics(
        base,
        diagnostics.map((d) => ({ ...d, message: 'm' })),
      ),
    ).state;
  }

  test('is nothing without diagnostics', () => {
    expect(diagnosticMarks(EditorState.create({ doc: 'abc' }))).toEqual([]);
  });

  test('an error and a warning, over the lines they cover; the other severities read as warnings', () => {
    const doc = 'one\ntwo\nthree\nfour';
    const state = diagnosed(doc, { from: 0, to: 3, severity: 'error' }, { from: 4, to: 12, severity: 'warning' }, { from: 14, to: 18, severity: 'info' }, { from: 5, to: 5, severity: 'hint' });
    const marks = diagnosticMarks(state);
    expect(marks).toContainEqual({ fromLine: 1, toLine: 1, severity: 'error' });
    expect(marks).toContainEqual({ fromLine: 2, toLine: 3, severity: 'warning' });
    expect(marks).toContainEqual({ fromLine: 4, toLine: 4, severity: 'warning' });
    expect(marks).toContainEqual({ fromLine: 2, toLine: 2, severity: 'warning' });
    expect(marks).toHaveLength(4);
  });

  test("works on an editor's state too", () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({ state: EditorState.create({ doc: 'a\nb' }), parent: host });
    view.dispatch(setDiagnostics(view.state, [{ from: 2, to: 3, severity: 'error', message: 'x' }]));
    expect(diagnosticMarks(view.state)).toEqual([{ fromLine: 2, toLine: 2, severity: 'error' }]);
    view.destroy();
    host.remove();
  });
});
