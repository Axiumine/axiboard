// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bar's state in an editor: the query and its matches, the marks on the text and on the scrollbar, and what
// the bar can ask an editor (its target).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noRects } from '../../../testing/editor/rects';
import { EditorState, StateEffect, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { BlockInfo } from '@codemirror/view';
import { KEY_SCOPE, MATCH_LIMIT, editorRegExp, editorTarget, findMatches, firstMatchAfter, nextMatchIndex, parseLineTarget, pushHistory, readHistory, searchState, setSearchQuery } from './find';
import { closeEditors, openEditor } from '../../../testing/editor/find-kit';
import { partly } from '../../../testing/stand-in';

const regexOf = (query: string, flags: { matchCase?: boolean } = { matchCase: true }) => editorRegExp({ query, isRegex: false, matchCase: !!flags.matchCase, wholeWord: false });

beforeEach(() => {
  Range.prototype.getClientRects = () => noRects();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {
  closeEditors();
  vi.restoreAllMocks();
});

describe('what find exports from the shared search', () => {
  test('the limit, the scope of the keys, the regular expression of a document and its matches', () => {
    expect(MATCH_LIMIT).toBe(20000);
    expect(KEY_SCOPE).toBe('ax-editor-keys');
    expect(editorRegExp({ query: 'a.c', isRegex: false, matchCase: false, wholeWord: false }).flags).toContain('m');
    expect(findMatches('abab', regexOf('ab'), null)).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 },
    ]);
    expect(
      firstMatchAfter(
        [
          { from: 0, to: 1 },
          { from: 5, to: 6 },
        ],
        3,
      ),
    ).toBe(1);
    expect(
      nextMatchIndex(
        [
          { from: 0, to: 1 },
          { from: 5, to: 6 },
        ],
        0,
        1,
        1,
      ),
    ).toBe(1);
  });

  test("the history of what was searched is the page's shared one", () => {
    pushHistory('find', 'needle');
    expect(readHistory('find')).toContain('needle');
  });
});

describe('parseLineTarget', () => {
  test.each([
    ['12', { line: 12, column: 1 }],
    ['12:5', { line: 12, column: 5 }],
    ['12,5', { line: 12, column: 5 }],
    ['  :7 ', { line: 7, column: 1 }],
    [' 3 : 4 ', { line: 3, column: 4 }],
    [42, { line: 42, column: 1 }],
  ])('%j is %j', (text, target) => {
    expect(parseLineTarget(text)).toEqual(target);
  });

  test.each(['', 'abc', '1:', '1:x', '-3', '1.5', null, undefined])('%j is nothing', (text) => {
    expect(parseLineTarget(text)).toBeNull();
  });
});

describe("the query in an editor's state", () => {
  test('none until set; set, it finds the matches of the document; cleared, none again', () => {
    const view = openEditor('foo bar foo');
    expect(view.state.field(searchState)).toBeNull();
    view.dispatch({ effects: setSearchQuery.of({ regex: regexOf('foo'), scope: null }) });
    expect(view.state.field(searchState)?.matches).toEqual([
      { from: 0, to: 3 },
      { from: 8, to: 11 },
    ]);
    view.dispatch({ effects: setSearchQuery.of(null) });
    expect(view.state.field(searchState)).toBeNull();
  });

  test('follows the edits: the matches are found again, and the scope moves with the text', () => {
    const view = openEditor('foo\nfoo\nfoo');
    view.dispatch({ effects: setSearchQuery.of({ regex: regexOf('foo'), scope: [{ from: 4, to: 7 }] }) });
    expect(view.state.field(searchState)?.matches).toEqual([{ from: 4, to: 7 }]);
    view.dispatch({ changes: { from: 0, insert: 'xx' } });
    expect(view.state.field(searchState)?.scope).toEqual([{ from: 6, to: 9 }]);
    expect(view.state.field(searchState)?.matches).toEqual([{ from: 6, to: 9 }]);
    view.dispatch({ changes: { from: 6, to: 9 } });
    expect(view.state.field(searchState)?.scope).toEqual([]);
  });

  test('a transaction that changes nothing keeps the state as it is', () => {
    const view = openEditor('foo');
    view.dispatch({ effects: setSearchQuery.of({ regex: regexOf('foo'), scope: null }) });
    const before = view.state.field(searchState);
    view.dispatch({ selection: { anchor: 1 } });
    expect(view.state.field(searchState)).toBe(before);
  });
});

describe('the marks on the text', () => {
  const marks = (view: EditorView) => [...view.dom.querySelectorAll('.cm-find-match')].map((el) => [el.textContent, el.classList.contains('cm-find-match-active')]);

  test('every match is marked, the one selected as the active one', () => {
    const view = openEditor('foo bar foo');
    view.dispatch({ effects: setSearchQuery.of({ regex: regexOf('foo'), scope: null }) });
    expect(marks(view)).toEqual([
      ['foo', false],
      ['foo', false],
    ]);
    view.dispatch({ selection: { anchor: 8, head: 11 } });
    expect(marks(view)).toEqual([
      ['foo', false],
      ['foo', true],
    ]);
  });

  test('the ranges of Find in Selection are marked, and the marks follow the text', () => {
    const view = openEditor('foo foo foo');
    view.dispatch({ effects: setSearchQuery.of({ regex: regexOf('foo'), scope: [{ from: 4, to: 7 }] }) });
    expect(view.dom.querySelectorAll('.cm-find-scope')).toHaveLength(1);
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    expect(marks(view)).toEqual([['foo', false]]);
  });

  test('with no query there are no marks', () => {
    const view = openEditor('foo');
    expect(view.dom.querySelector('.cm-find-match')).toBeNull();
  });
});

/** A block of the layout at `top` px, as far as the ruler reads it. */
const blockAt = (top: number) => partly<BlockInfo>({ top });

describe('the marks on the scrollbar', () => {
  const ruler = (view: EditorView) => view.dom.querySelector<HTMLElement>('.cm-find-ruler');

  function measured(view: EditorView, { height = 100, total = 1000, top = 3, offsetLeft = 0, offsetWidth = 580, width = 600 } = {}) {
    const scroller = view.scrollDOM;
    Object.defineProperty(scroller, 'clientHeight', { value: height, configurable: true });
    Object.defineProperty(scroller, 'scrollHeight', { value: total, configurable: true });
    Object.defineProperty(scroller, 'offsetTop', { value: top, configurable: true });
    Object.defineProperty(scroller, 'offsetLeft', { value: offsetLeft, configurable: true });
    Object.defineProperty(scroller, 'offsetWidth', { value: offsetWidth, configurable: true });
    Object.defineProperty(view.dom, 'clientWidth', { value: width, configurable: true });
    view.lineBlockAt = (pos: number) => blockAt((view.state.doc.lineAt(pos).number - 1) * 10);
  }

  test('hidden while there is nothing to mark, and not read by a screen reader', () => {
    const view = openEditor('foo');
    expect(ruler(view)?.style.display).toBe('none');
    expect(ruler(view)?.getAttribute('aria-hidden')).toBe('true');
  });

  test('a mark for each row of pixels with a match, the current one apart; the bar sits on the scrollbar', async () => {
    const view = openEditor(Array.from({ length: 100 }, (_, i) => (i % 25 === 0 ? 'foo' : 'x')).join('\n'));
    measured(view);
    view.dispatch({ effects: setSearchQuery.of({ regex: regexOf('foo'), scope: null }), selection: { anchor: 0, head: 3 } });
    await vi.waitFor(() => expect(ruler(view)?.style.display).toBe(''));
    const dom = ruler(view);
    expect([dom?.style.top, dom?.style.right, dom?.style.height]).toEqual(['3px', '20px', '100px']);
    const rows = [...(dom?.querySelectorAll<HTMLElement>('.cm-find-ruler-mark') ?? [])];
    expect(rows.map((row) => row.style.top)).toEqual(['0px', '25px', '50px', '75px']);
    expect(rows.map((row) => row.classList.contains('active'))).toEqual([true, false, false, false]);
  });

  test("a match below the bottom is kept two pixels inside it, and the document's padding is counted", async () => {
    const view = openEditor('foo');
    measured(view, { height: 10, total: 10 });
    Object.defineProperty(view, 'documentPadding', { value: { top: 5, bottom: 0 }, configurable: true });
    view.lineBlockAt = () => blockAt(500);
    view.dispatch({ effects: setSearchQuery.of({ regex: regexOf('foo'), scope: null }) });
    await vi.waitFor(() => expect(ruler(view)?.style.display).toBe(''));
    expect([...(ruler(view)?.querySelectorAll<HTMLElement>('.cm-find-ruler-mark') ?? [])].map((row) => row.style.top)).toEqual(['8px']);
  });

  test('an editor without a document padding is measured from the top', async () => {
    const view = openEditor('foo');
    measured(view, { height: 100, total: 1000 });
    Object.defineProperty(view, 'documentPadding', { value: undefined, configurable: true });
    view.lineBlockAt = () => blockAt(500);
    view.dispatch({ effects: setSearchQuery.of({ regex: regexOf('foo'), scope: null }) });
    await vi.waitFor(() => expect(ruler(view)?.style.display).toBe(''));
    expect([...(ruler(view)?.querySelectorAll<HTMLElement>('.cm-find-ruler-mark') ?? [])].map((row) => row.style.top)).toEqual(['50px']);
  });

  test('is hidden again when the query goes away, and goes with the editor', async () => {
    const view = openEditor('foo');
    measured(view);
    view.dispatch({ effects: setSearchQuery.of({ regex: regexOf('foo'), scope: null }) });
    await vi.waitFor(() => expect(ruler(view)?.style.display).toBe(''));
    view.dispatch({ effects: setSearchQuery.of(null) });
    await vi.waitFor(() => expect(ruler(view)?.style.display).toBe('none'));
    expect(ruler(view)?.children).toHaveLength(0);
    const dom = ruler(view);
    view.destroy();
    expect(dom?.isConnected).toBe(false);
  });
});

describe('the target of an editor', () => {
  test('replaces only in an editor that can be edited', () => {
    expect(editorTarget(openEditor('x')).canReplace()).toBe(true);
    expect(editorTarget(openEditor('x', { readOnly: true })).canReplace()).toBe(false);
  });

  test('seeds the bar with the selection, the word at the cursor, or nothing', () => {
    expect(editorTarget(openEditor('hello world', { selection: { anchor: 0, head: 5 } })).seed()).toBe('hello');
    expect(editorTarget(openEditor('hello\nworld', { selection: { anchor: 0, head: 8 } })).seed()).toBe('');
    expect(editorTarget(openEditor('hello world', { selection: { anchor: 8 } })).seed()).toBe('world');
    expect(editorTarget(openEditor('a  b', { selection: { anchor: 2 } })).seed()).toBe('');
  });

  test("Find in Selection: the ranges selected, or the cursor's line", () => {
    const ranged = editorTarget(openEditor('one\ntwo\nthree', { selection: { anchor: 4, head: 7 } }));
    expect(ranged.scopeFromSelection()).toEqual([{ from: 4, to: 7 }]);
    expect(editorTarget(openEditor('one\ntwo\nthree', { selection: { anchor: 5 } })).scopeFromSelection()).toEqual([{ from: 4, to: 7 }]);
  });

  test("sets and gives back the query's matches; its selection and the active one", () => {
    const view = openEditor('foo bar foo', { selection: { anchor: 8, head: 11 } });
    const target = editorTarget(view);
    expect(target.matches()).toEqual([]);
    target.setQuery(regexOf('foo'));
    expect(target.matches()).toEqual([
      { from: 0, to: 3 },
      { from: 8, to: 11 },
    ]);
    expect(target.selection()).toMatchObject({ from: 8, to: 11 });
    expect(target.activeIndex(target.matches())).toBe(1);
    target.setQuery(null);
    expect(target.matches()).toEqual([]);
    target.setQuery(regexOf('foo'), [{ from: 0, to: 4 }]);
    expect(target.matches()).toEqual([{ from: 0, to: 3 }]);
  });

  test('reveals a match by selecting it, and selects them all with the main one where it was', () => {
    const view = openEditor('foo bar foo');
    const target = editorTarget(view);
    target.reveal({ from: 8, to: 11 });
    expect(view.state.selection.main).toMatchObject({ from: 8, to: 11 });
    const focus = vi.spyOn(view, 'focus');
    target.selectAll(
      [
        { from: 0, to: 3 },
        { from: 8, to: 11 },
      ],
      1,
    );
    expect(view.state.selection.ranges.map((r) => [r.from, r.to])).toEqual([
      [0, 3],
      [8, 11],
    ]);
    expect(view.state.selection.mainIndex).toBe(1);
    expect(focus).toHaveBeenCalled();
    target.selectAll([{ from: 0, to: 3 }], -1);
    expect(view.state.selection.mainIndex).toBe(0);
  });

  test('selecting no match changes nothing', () => {
    const view = openEditor('foo', { selection: { anchor: 1 } });
    editorTarget(view).selectAll([], 0);
    expect(view.state.selection.main.head).toBe(1);
  });

  test("gives its text and the text of a match, and replaces as a user's input", () => {
    const view = openEditor('foo bar');
    const target = editorTarget(view);
    expect(target.text()).toBe('foo bar');
    expect(target.textOf({ from: 4, to: 7 })).toBe('bar');
    const transactions: string[] = [];
    const listener = EditorView.updateListener.of((update) => {
      for (const tr of update.transactions) transactions.push(String(tr.annotation(Transaction.userEvent)));
    });
    view.dispatch({ effects: StateEffect.appendConfig.of(listener) });
    transactions.length = 0;
    target.replace({ from: 0, to: 3, insert: 'baz' }, 'input.replace');
    expect(view.state.doc.toString()).toBe('baz bar');
    expect(transactions).toEqual(['input.replace']);
  });

  test('is large above a mebibyte', () => {
    expect(editorTarget(openEditor('x')).large()).toBe(false);
    expect(editorTarget(openEditor('x'.repeat(1024 * 1024 + 1))).large()).toBe(true);
  });

  test('gives the focus back to the editor, and asks for a save as an event of the editor', () => {
    const view = openEditor('x');
    const target = editorTarget(view);
    const focus = vi.spyOn(view, 'focus');
    target.focus();
    expect(focus).toHaveBeenCalledTimes(1);
    const saved = vi.fn();
    view.dom.parentElement?.addEventListener('cm-save', saved);
    target.save();
    expect(saved).toHaveBeenCalledTimes(1);
  });

  test('opens the go-to-line bar', () => {
    const view = openEditor('one\ntwo');
    editorTarget(view).gotoLine();
    expect(view.dom.parentElement?.querySelector('input[aria-label="Go to line"]')).not.toBeNull();
  });

  test('the state of an editor without the find support has no matches', () => {
    const bare = new EditorView({ state: EditorState.create({ doc: 'x' }), parent: document.body });
    expect(editorTarget(bare).matches()).toEqual([]);
    bare.destroy();
  });
});
