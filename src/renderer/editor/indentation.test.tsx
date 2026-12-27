// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a file is indented and how its lines end: what is read from its text, what an editor holds, converting the
// indentation, and the indentation guides drawn in the editor.
import { afterEach, describe, expect, test } from 'vitest';
import { EditorState, StateEffect } from '@codemirror/state';
import { codeFolding, foldEffect } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { DEFAULT_INDENT, convertIndentationChanges, currentIndentation, detectEol, detectIndentation, eolField, indentCompartment, indentGuides, indentationConfig, leadingColumns, normalizeEol, setEol, textOf } from './indentation';
import { nth } from '../../../testing/nth';

describe('detectIndentation', () => {
  test('text with no indented line gives the default, not detected', () => {
    for (const text of [undefined, null, '', 'a\nb\n\n', '  \n\t\n']) {
      expect(detectIndentation(text)).toEqual({ ...DEFAULT_INDENT, detected: false });
    }
  });

  test('more lines that start with a tab than with spaces: tabs', () => {
    expect(detectIndentation('a\n\tb\n\t\tc\n  d\n')).toEqual({ insertSpaces: false, size: 4, detected: true });
  });

  test('the step between consecutive lines that comes most often', () => {
    expect(detectIndentation('a\n  b\n    c\n      d\n')).toEqual({ insertSpaces: true, size: 2, detected: true });
    expect(detectIndentation('a\n    b\n        c\n    d\ne\n')).toEqual({ insertSpaces: true, size: 4, detected: true });
    expect(detectIndentation('a\n        b\nc\n        d\n')).toEqual({ insertSpaces: true, size: 8, detected: true });
  });

  test('a tie goes to the smaller step', () => {
    expect(detectIndentation('a\n  b\nc\n    d\ne\n')).toEqual({ insertSpaces: true, size: 2, detected: true });
  });

  test('steps of one column or of more than eight are no clue; blank lines and tab-mixed lines are skipped', () => {
    expect(detectIndentation('a\n b\n c\n')).toEqual({ insertSpaces: true, size: 2, detected: true });
    expect(detectIndentation('a\n          b\nc\n')).toEqual({ insertSpaces: true, size: 2, detected: true });
    expect(detectIndentation('a\n\n    b\n  \t c\n    d\n')).toEqual({ insertSpaces: true, size: 4, detected: true });
  });

  test('reads CRLF and CR breaks, and no more than 10000 lines', () => {
    expect(detectIndentation('a\r\n    b\r\n    c\r').size).toBe(4);
    const late = `${'x\n'.repeat(10000)}    y\n`;
    expect(detectIndentation(late).detected).toBe(false);
  });
});

describe('detectEol', () => {
  test.each([
    [undefined, '\n'],
    ['', '\n'],
    ['one line', '\n'],
    ['a\nb\n', '\n'],
    ['a\r\nb\r\n', '\r\n'],
    ['a\r\nb\nc\n', '\n'],
    ['a\r\nb\n', '\r\n'],
  ])('%j ends its lines with %j', (text, eol) => {
    expect(detectEol(text)).toBe(eol);
  });
});

describe('the line break an editor writes with', () => {
  test("textOf gives the file's line breaks back; LF without the field", () => {
    const plain = EditorState.create({ doc: 'a\nb' });
    expect(textOf(plain)).toBe('a\nb');
    const crlf = EditorState.create({ doc: 'a\nb', extensions: [eolField] }).update({ effects: setEol.of('\r\n') }).state;
    expect(textOf(crlf)).toBe('a\r\nb');
    expect(crlf.update({ changes: { from: 0, insert: 'x' } }).state.field(eolField)).toBe('\r\n');
    expect(crlf.update({ effects: StateEffect.define<number>().of(1) }).state.field(eolField)).toBe('\r\n');
    expect(EditorState.create({ extensions: [eolField] }).field(eolField)).toBe('\n');
  });

  test('normalizeEol writes every kind of break as the one asked', () => {
    expect(normalizeEol('a\r\nb\rc\nd', '\n')).toBe('a\nb\nc\nd');
    expect(normalizeEol('a\nb', '\r\n')).toBe('a\r\nb');
    expect(normalizeEol(null, '\n')).toBe('');
    expect(normalizeEol(undefined, '\r\n')).toBe('');
  });
});

describe('the indentation in use', () => {
  test('spaces or a tab, and the tab size, as the editor holds them', () => {
    const spaces = EditorState.create({ extensions: [indentationConfig({ insertSpaces: true, size: 4 })] });
    expect(currentIndentation(spaces)).toEqual({ insertSpaces: true, size: 4 });
    expect(spaces.tabSize).toBe(4);
    const tabs = EditorState.create({ extensions: [indentationConfig({ insertSpaces: false, size: 8 })] });
    expect(currentIndentation(tabs)).toEqual({ insertSpaces: false, size: 8 });
  });

  test('leadingColumns counts spaces, and a tab up to the next tab stop, until the text starts', () => {
    expect(leadingColumns('   x', 4)).toBe(3);
    expect(leadingColumns('\tx', 4)).toBe(4);
    expect(leadingColumns('  \tx', 4)).toBe(4);
    expect(leadingColumns(' \t \tx', 4)).toBe(8);
    expect(leadingColumns('x  ', 4)).toBe(0);
    expect(leadingColumns('', 4)).toBe(0);
  });

  test('convertIndentationChanges writes the indentation with tabs, leaving the others as they are', () => {
    const state = EditorState.create({ doc: 'a\n    b\n      c\n\td\n\nx', extensions: [indentationConfig({ insertSpaces: true, size: 4 })] });
    const changes = convertIndentationChanges(state, { insertSpaces: false, size: 4 });
    expect(state.update({ changes }).state.doc.toString()).toBe('a\n\tb\n\t  c\n\td\n\nx');
  });

  test('convertIndentationChanges writes the indentation with spaces', () => {
    const state = EditorState.create({ doc: 'a\n\tb\n\t\tc\n  d', extensions: [indentationConfig({ insertSpaces: false, size: 4 })] });
    const changes = convertIndentationChanges(state, { insertSpaces: true, size: 4 });
    expect(state.update({ changes }).state.doc.toString()).toBe('a\n    b\n        c\n  d');
  });
});

describe('the indentation guides', () => {
  let views: EditorView[] = [];
  afterEach(() => {
    for (const view of views) view.destroy();
    views = [];
    document.body.innerHTML = '';
  });

  function open(doc: string, extensions = [indentCompartment.of(indentationConfig({ insertSpaces: true, size: 2 }))]): EditorView {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({ state: EditorState.create({ doc, extensions: [extensions, indentGuides] }), parent: host });
    views.push(view);
    return view;
  }

  /** What each line of the editor says of its guides: its text and its levels (null: no guides). */
  function guides(view: EditorView): [string, number | null][] {
    return [...view.dom.querySelectorAll<HTMLElement>('.cm-line')].map((line) => {
      const levels = /--cm-indent-levels: (\d+)/.exec(line.getAttribute('style') ?? '');
      return [line.textContent, line.classList.contains('cm-indent-guides') && levels ? Number(levels[1]) : null];
    });
  }

  test('a line has a guide for each step of its indentation; one without indentation has none', () => {
    const view = open('top\n  one\n    two\n      three\nback');
    expect(guides(view)).toEqual([
      ['top', null],
      ['  one', 1],
      ['    two', 2],
      ['      three', 3],
      ['back', null],
    ]);
    expect(view.dom.querySelector('.cm-indent-guides')?.getAttribute('style')).toContain('--cm-indent-levels: 1; --cm-indent-unit: 2');
  });

  test('a blank line takes the smaller indentation around it, so a guide runs through a block', () => {
    const view = open('a\n    b\n\n    c\n\nd\n\n  e');
    expect(guides(view).map(([, levels]) => levels)).toEqual([null, 2, 2, 2, null, null, null, 1]);
  });

  test('a blank line before any text, or after the last, has no guide', () => {
    const view = open('\n  a\n');
    expect(guides(view).map(([, levels]) => levels)).toEqual([null, 1, null]);
  });

  test('a blank run is read for a hundred lines around, and no further', () => {
    // Only the lines near the top are drawn (there is no layout here): the blank ones are those after "a".
    const near = guides(open(`  a${'\n'.repeat(50)}  b`));
    expect(near.length).toBeGreaterThan(10);
    expect(near.every(([, levels]) => levels === 1)).toBe(true);
    const far = guides(open(`  a${'\n'.repeat(120)}  b`));
    expect(far[0]).toEqual(['  a', 1]);
    // "b" is on line 121: a blank line sees it, a hundred lines down, from line 21 on.
    expect(far.slice(1, 20).every(([, levels]) => levels === null)).toBe(true);
    expect(far.slice(20).every(([, levels]) => levels === 1)).toBe(true);
  });

  test('the guides follow the text, and the indentation unit', () => {
    const view = open('a\n  b');
    expect(guides(view).map(([, levels]) => levels)).toEqual([null, 1]);
    view.dispatch({ changes: { from: 0, insert: '    ' } });
    expect(guides(view).map(([, levels]) => levels)).toEqual([2, 1]);
    view.dispatch({ effects: indentCompartment.reconfigure(indentationConfig({ insertSpaces: true, size: 4 })) });
    expect(guides(view).map(([, levels]) => levels)).toEqual([1, null]);
    view.dispatch({ effects: indentCompartment.reconfigure(indentationConfig({ insertSpaces: false, size: 2 })) });
    expect(view.dom.querySelector('.cm-indent-guides')?.getAttribute('style')).toContain('--cm-indent-unit: 2');
    view.dispatch({ effects: indentCompartment.reconfigure(indentationConfig({ insertSpaces: false, size: 8 })) });
    expect(guides(view).map(([, levels]) => levels)).toEqual([null, null]);
  });

  test('a move of the cursor leaves the guides as they are', () => {
    const view = open('a\n  b');
    const before = view.dom.querySelector('.cm-indent-guides');
    view.dispatch({ selection: { anchor: 3 } });
    expect(view.dom.querySelector('.cm-indent-guides')).toBe(before);
  });

  test('a line folded in its middle is drawn once, with its guide', () => {
    const view = open(`a\n    ${'x'.repeat(80)}\nb`, [indentCompartment.of(indentationConfig({ insertSpaces: true, size: 2 })), codeFolding()]);
    // A fold of 20 characters or more cuts the visible text in two pieces that meet on the same line.
    view.dispatch({ effects: foldEffect.of({ from: 12, to: 52 }) });
    expect(view.visibleRanges).toHaveLength(2);
    const marked = guides(view).filter(([, levels]) => levels !== null);
    expect(marked).toHaveLength(1);
    expect(nth(marked, 0)[1]).toBe(2);
  });

  test('the same guide is made once for the same levels and unit', () => {
    const first = open('x\n  y\n  z');
    const second = open('p\n  q');
    expect(first.dom.querySelectorAll('.cm-indent-guides')).toHaveLength(2);
    expect(second.dom.querySelectorAll('.cm-indent-guides')).toHaveLength(1);
  });
});
