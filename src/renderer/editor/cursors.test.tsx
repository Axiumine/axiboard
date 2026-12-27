// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Several cursors, as VS Code has them: cursors at the ends of the selected lines, every occurrence, back to one cursor,
// the column box grown from the keyboard, the Shift+Alt+I key and the mouse gestures. Real editor states and views.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { addCursorsAtLineEnds, backToOneCursor, columnSelectDown, columnSelectLeft, columnSelectPageDown, columnSelectPageUp, columnSelectRight, columnSelectUp, multiCursorKeymap, multipleCursors, selectAllOccurrences } from './cursors';

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

/** A real editor on the page with several cursors allowed and these ranges selected ([anchor, head] pairs). */
function editorOn(doc: string, ranges: [number, number][] = [[0, 0]], tabSize = 4): EditorView {
  const host = document.createElement('div');
  document.body.append(host);
  const view = new EditorView({
    doc,
    selection: EditorSelection.create(ranges.map(([anchor, head]) => EditorSelection.range(anchor, head))),
    extensions: [multipleCursors(), EditorState.tabSize.of(tabSize)],
    parent: host,
  });
  views.push(view);
  return view;
}

const selected = (view: EditorView) => view.state.selection.ranges.map((range) => [range.anchor, range.head]);

describe('addCursorsAtLineEnds', () => {
  test('does nothing while every selection is empty', () => {
    const view = editorOn('one\ntwo', [[2, 2]]);
    expect(addCursorsAtLineEnds(view)).toBe(false);
    expect(selected(view)).toEqual([[2, 2]]);
  });

  test('puts a cursor at the end of every selected line, keeping the empty ranges', () => {
    const view = editorOn('one\ntwo\nsix\nend', [
      [1, 9],
      [13, 13],
    ]);
    expect(addCursorsAtLineEnds(view)).toBe(true);
    expect(selected(view)).toEqual([
      [3, 3],
      [7, 7],
      [11, 11],
      [13, 13],
    ]);
  });

  test('leaves out the line a selection ends at the start of, unless it is the first one', () => {
    const view = editorOn('one\ntwo\nsix', [[0, 8]]);
    addCursorsAtLineEnds(view);
    expect(selected(view)).toEqual([
      [3, 3],
      [7, 7],
    ]);
    const same = editorOn('one\ntwo', [
      [4, 4],
      [0, 0],
    ]);
    expect(addCursorsAtLineEnds(same)).toBe(false);
  });
});

describe('selectAllOccurrences', () => {
  test('takes every occurrence of the word at a cursor', () => {
    const view = editorOn('foo = 1; bar = foo; foo()', [[1, 1]]);
    expect(selectAllOccurrences(view)).toBe(true);
    expect(selected(view)).toEqual([
      [0, 3],
      [15, 18],
      [20, 23],
    ]);
  });

  test('takes every occurrence of what is selected', () => {
    const view = editorOn('ab ab ab', [[0, 2]]);
    expect(selectAllOccurrences(view)).toBe(true);
    expect(view.state.selection.ranges).toHaveLength(3);
  });

  test('does nothing where the cursor is not in a word', () => {
    const view = editorOn('   ', [[1, 1]]);
    expect(selectAllOccurrences(view)).toBe(false);
  });
});

describe('backToOneCursor', () => {
  test('leaves one cursor alone, so Esc still closes what is around', () => {
    expect(backToOneCursor(editorOn('abc', [[1, 1]]))).toBe(false);
  });

  test('drops the other cursors and keeps the main one', () => {
    const view = editorOn('abc', [
      [0, 0],
      [2, 2],
    ]);
    expect(backToOneCursor(view)).toBe(true);
    expect(selected(view)).toEqual([[0, 0]]);
  });
});

describe('the column box from the keyboard', () => {
  test('grows down and up from a cursor, a cursor on each line, a shorter line at its end', () => {
    const view = editorOn('abcdef\nab\nabcdef', [[3, 3]]);
    columnSelectDown(view);
    expect(selected(view)).toEqual([
      [3, 3],
      [9, 9],
    ]);
    columnSelectDown(view);
    expect(selected(view)).toEqual([
      [3, 3],
      [9, 9],
      [13, 13],
    ]);
    columnSelectDown(view);
    expect(selected(view)).toEqual([
      [3, 3],
      [9, 9],
      [13, 13],
    ]);
    columnSelectUp(view);
    columnSelectUp(view);
    expect(selected(view)).toEqual([[3, 3]]);
    columnSelectUp(view);
    expect(selected(view)).toEqual([[3, 3]]);
  });

  test('grows up past the anchor, line by line', () => {
    const view = editorOn('a\nb\nc', [[4, 4]]);
    columnSelectUp(view);
    expect(selected(view)).toEqual([
      [2, 2],
      [4, 4],
    ]);
    expect(view.state.selection.main.head).toBe(2);
  });

  test('grows to the right and to the left, never past the widest line or before the first column', () => {
    const view = editorOn('abcd\nab', [[1, 1]]);
    columnSelectDown(view);
    columnSelectRight(view);
    expect(selected(view)).toEqual([
      [1, 2],
      [6, 7],
    ]);
    columnSelectRight(view);
    columnSelectRight(view);
    columnSelectRight(view);
    expect(selected(view)).toEqual([
      [1, 4],
      [6, 7],
    ]);
    for (let i = 0; i < 5; i++) columnSelectLeft(view);
    expect(selected(view)).toEqual([
      [1, 0],
      [6, 5],
    ]);
  });

  test('counts visual columns, so a tab lines up with spaces', () => {
    const view = editorOn('\tx\nabcdefgh', [[1, 1]]);
    columnSelectDown(view);
    expect(selected(view)).toEqual([
      [1, 1],
      [7, 7],
    ]);
  });

  test('keeps its box over a change that touches neither the text nor the selection, and ends it with any other', () => {
    const view = editorOn('a\nb\nc\nd', [[0, 0]]);
    columnSelectDown(view);
    view.dispatch({});
    columnSelectDown(view);
    expect(view.state.selection.ranges).toHaveLength(3);

    view.dispatch({ selection: { anchor: 0 } });
    columnSelectDown(view);
    expect(view.state.selection.ranges).toHaveLength(2);

    view.dispatch({ changes: { from: 0, insert: 'x' } });
    columnSelectDown(view);
    expect(view.state.selection.ranges).toHaveLength(2);
  });

  test('moves a page at a time: 20 lines for an editor without a size, a page less one for one on screen', () => {
    const doc = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n');
    const view = editorOn(doc, [[0, 0]]);
    columnSelectPageDown(view);
    expect(view.state.selection.ranges).toHaveLength(21);
    columnSelectPageUp(view);
    expect(view.state.selection.ranges).toHaveLength(1);

    const sized = new Proxy(view, {
      get(target, property) {
        if (property === 'scrollDOM') return { clientHeight: 200 };
        if (property === 'defaultLineHeight') return 20;
        const value: unknown = Reflect.get(target, property);
        return typeof value === 'function' ? (...args: unknown[]): unknown => Reflect.apply(value, target, args) : value;
      },
    });
    columnSelectPageDown(sized);
    expect(view.state.selection.ranges).toHaveLength(10);
  });
});

describe('the keys', () => {
  const press = (view: EditorView, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    view.contentDOM.dispatchEvent(event);
    return event;
  };

  test('Shift+Alt+I puts a cursor at the end of every selected line, by the key and not its character', () => {
    const view = editorOn('one\ntwo\nsix', [[1, 9]]);
    const event = press(view, { code: 'KeyI', key: 'ˆ', altKey: true, shiftKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(selected(view)).toEqual([
      [3, 3],
      [7, 7],
      [11, 11],
    ]);
  });

  test('Shift+Alt+I with nothing selected, or with other keys held, is left alone', () => {
    const view = editorOn('one\ntwo', [[1, 1]]);
    for (const init of [
      { code: 'KeyI', altKey: true, shiftKey: true },
      { code: 'KeyJ', altKey: true, shiftKey: true },
      { code: 'KeyI', shiftKey: true },
      { code: 'KeyI', altKey: true },
      { code: 'KeyI', altKey: true, shiftKey: true, metaKey: true },
      { code: 'KeyI', altKey: true, shiftKey: true, ctrlKey: true },
    ]) {
      expect(press(view, init).defaultPrevented).toBe(false);
    }
    expect(selected(view)).toEqual([[1, 1]]);
  });

  test('Ctrl+D adds the next occurrence, Esc goes back to one cursor, Ctrl+L selects the line', () => {
    const view = editorOn('ab ab\nxyz', [[0, 2]]);
    press(view, { key: 'd', code: 'KeyD', ctrlKey: true });
    expect(selected(view)).toEqual([
      [0, 2],
      [3, 5],
    ]);
    press(view, { key: 'Escape', code: 'Escape' });
    expect(view.state.selection.ranges).toHaveLength(1);
    press(view, { key: 'l', code: 'KeyL', ctrlKey: true });
    expect(selected(view)).toEqual([[0, 6]]);
  });

  test('lists the keys of the VS Code gestures', () => {
    expect(multiCursorKeymap.map((binding) => binding.key)).toContain('Mod-Shift-Alt-PageDown');
  });
});

describe('the mouse gestures', () => {
  test('Alt+click adds a cursor, Shift+Alt+drag selects a column', () => {
    const view = editorOn('abc', [[0, 0]]);
    const adds = view.state.facet(EditorView.clickAddsSelectionRange);
    const click = (init: MouseEventInit) => adds.some((fn) => fn(new MouseEvent('mousedown', init)));
    expect(click({ altKey: true })).toBe(true);
    expect(click({ altKey: true, shiftKey: true })).toBe(false);
    expect(click({})).toBe(false);

    const styles = view.state.facet(EditorView.mouseSelectionStyle);
    expect(styles.length).toBeGreaterThan(0);
    const plain = new MouseEvent('mousedown', { button: 0, clientX: 1, clientY: 1 });
    expect(styles.map((style) => style(view, plain)).filter(Boolean)).toHaveLength(0);
    vi.spyOn(view, 'posAtCoords').mockReturnValue(0);
    const column = new MouseEvent('mousedown', { button: 0, clientX: 1, clientY: 1, altKey: true, shiftKey: true });
    expect(styles.map((style) => style(view, column)).filter(Boolean)).toHaveLength(1);
  });
});
