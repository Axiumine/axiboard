// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bar over an editor: opening and closing, the query and its options, going from match to match, the count,
// and the history of what was searched.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noRects } from '../../../testing/editor/rects';
import { must } from '../../../testing/must';
import { editorTarget, createFindBar, readHistory } from './find';
import type { EditorView } from '@codemirror/view';
import { areaOf, closeEditors, count, openEditor, part, press, type } from '../../../testing/editor/find-kit';

const DOC = 'foo Bar foo\nbar FOO\nFoo bar';

/** The history is kept by the module, whatever localStorage says: empty it. */
function clearHistory() {
  localStorage.clear();
  readHistory('find').length = 0;
  readHistory('replace').length = 0;
}

beforeEach(() => {
  clearHistory();
  Range.prototype.getClientRects = () => noRects();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {
  closeEditors();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A find bar over a new editor with `doc`. */
function barOver(doc = DOC, options: Parameters<typeof openEditor>[1] = {}) {
  const view = openEditor(doc, options);
  const parent = must(view.dom.parentElement);
  const bar = createFindBar(parent, editorTarget(view));
  const input = areaOf(bar.bar, '.cm-find-input');
  const replaceField = () => areaOf(bar.bar, '.cm-replace-input');
  const option = (name: string) => part(bar.bar, `.cm-find-opt[data-opt="${name}"]`);
  return { view, bar, input, option, el: bar.bar, find: input, replace: replaceField() };
}

const selected = (view: EditorView) => view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);

describe('opening and closing', () => {
  test("the bar is in the editor's element, hidden until opened, as a flex row with its fields", () => {
    const { el, view } = barOver();
    expect(el.parentElement).toBe(view.dom.parentElement);
    expect(el.style.display).toBe('none');
    expect(el.parentElement?.style.position).toBe('relative');
  });

  test('an element that is placed already is left as it is', () => {
    const view = openEditor('x');
    const parent = must(view.dom.parentElement);
    parent.style.position = 'absolute';
    createFindBar(parent, editorTarget(view));
    expect(parent.style.position).toBe('absolute');
  });

  test('opening shows it with what is selected, finds the matches and goes to the first from the cursor', () => {
    const { bar, el, input, view } = barOver('one foo two foo', { selection: { anchor: 4, head: 7 } });
    bar.open();
    expect(el.style.display).toBe('flex');
    expect(bar.isOpen()).toBe(true);
    expect(input.value).toBe('foo');
    expect(count(el)).toBe('1 of 2');
    expect(selected(view)).toBe('foo');
    expect(document.activeElement).toBe(input);
  });

  test('opening with nothing to seed keeps what was typed, and options can leave the focus and the first match alone', () => {
    const { bar, input, view } = barOver('a foo b', { selection: { anchor: 0 } });
    type(input, 'foo');
    bar.close();
    view.dispatch({ selection: { anchor: 0 } });
    bar.open({ seed: false, reveal: false, focus: false });
    expect(input.value).toBe('foo');
    expect(view.state.selection.main.head).toBe(0);
    expect(document.activeElement).not.toBe(input);
  });

  test('closing hides it, clears the marks and the count, keeps the query in the history and gives the editor the focus', () => {
    const { bar, el, input, view } = barOver();
    bar.open();
    type(input, 'foo');
    const focus = vi.spyOn(view, 'focus');
    bar.close();
    expect(el.style.display).toBe('none');
    expect(bar.isOpen()).toBe(false);
    expect(count(el)).toBe('');
    expect(view.dom.querySelector('.cm-find-match')).toBeNull();
    expect(readHistory('find')).toContain('foo');
    expect(focus).toHaveBeenCalledTimes(1);
  });

  test('closing a bar that is closed does nothing; closing can leave the focus alone', () => {
    const { bar, view, input } = barOver();
    const focus = vi.spyOn(view, 'focus');
    bar.close();
    expect(focus).not.toHaveBeenCalled();
    bar.open();
    type(input, 'x');
    bar.close({ focus: false });
    expect(focus).not.toHaveBeenCalled();
  });

  test('the Close button and Escape close it, and Escape is not passed on', () => {
    const { bar, el, input } = barOver();
    bar.open();
    part(el, '.terminal-search-close').click();
    expect(bar.isOpen()).toBe(false);
    bar.open();
    const escape = press(input, { key: 'Escape' });
    expect(bar.isOpen()).toBe(false);
    expect(escape.defaultPrevented).toBe(true);
  });
});

describe('the query', () => {
  test('typing searches again at once, marks the matches and says how many', () => {
    const { bar, el, input, view } = barOver();
    bar.open({ seed: false });
    type(input, 'foo');
    expect(count(el)).toBe('1 of 4');
    expect(view.dom.querySelectorAll('.cm-find-match')).toHaveLength(4);
    type(input, 'zzz');
    expect(count(el)).toBe('No results');
    type(input, '');
    expect(count(el)).toBe('');
  });

  test('the first match from the cursor is selected as you type', () => {
    const { bar, input, view } = barOver(DOC, { selection: { anchor: 5 } });
    bar.open({ seed: false });
    type(input, 'foo');
    expect(view.state.selection.main.from).toBe(8);
  });

  test('a match is counted "found" while none is selected', () => {
    const { bar, el, input, view } = barOver(DOC);
    bar.open({ seed: false, reveal: false });
    type(input, 'foo');
    view.dispatch({ selection: { anchor: 0 } });
    bar.refreshCount();
    expect(count(el)).toBe('4 found');
  });

  test('a long text of matches is counted with a plus', () => {
    const { bar, el, input } = barOver('a'.repeat(30000));
    bar.open({ seed: false });
    type(input, 'a');
    expect(count(el)).toBe('1 of 20000+');
  });

  test('the options: match case, whole word, regular expression', () => {
    const { bar, el, input, option } = barOver('foo foobar Foo');
    bar.open({ seed: false });
    type(input, 'foo');
    expect(count(el)).toBe('1 of 3');
    option('matchCase').click();
    expect(count(el)).toBe('1 of 2');
    expect(option('matchCase').getAttribute('aria-pressed')).toBe('true');
    expect(option('matchCase').classList.contains('on')).toBe(true);
    option('wholeWord').click();
    expect(count(el)).toBe('1 of 1');
    option('wholeWord').click();
    option('matchCase').click();
    option('isRegex').click();
    type(input, 'fo+\\w*');
    expect(count(el)).toBe('1 of 3');
    option('isRegex').click();
    expect(count(el)).toBe('No results');
  });

  test('a regular expression that is wrong is "Invalid", with the reason on hover, and the bar is marked', () => {
    const { bar, el, input, option } = barOver();
    bar.open({ seed: false });
    option('isRegex').click();
    type(input, '(');
    expect(count(el)).toBe('Invalid');
    expect(el.classList.contains('is-invalid')).toBe(true);
    expect(part(el, '.terminal-search-count').title).not.toBe('');
    type(input, 'foo');
    expect(el.classList.contains('is-invalid')).toBe(false);
    expect(part(el, '.terminal-search-count').title).toBe('');
  });

  test('Find in Selection limits the matches to the ranges selected when it was switched on, and off lifts it', () => {
    const { bar, el, input, option, view } = barOver('foo\nfoo\nfoo', { selection: { anchor: 4, head: 7 } });
    bar.open({ seed: false });
    type(input, 'foo');
    expect(count(el)).toContain('of 3');
    option('inSelection').click();
    expect(view.dom.querySelectorAll('.cm-find-scope')).toHaveLength(1);
    expect(count(el)).toBe('1 of 1');
    option('inSelection').click();
    expect(count(el)).toContain('of 3');
  });

  test('Find in Selection is off again when the bar is opened after being closed', () => {
    const { bar, option } = barOver('foo\nfoo', { selection: { anchor: 0, head: 3 } });
    bar.open();
    option('inSelection').click();
    bar.close();
    bar.open();
    expect(option('inSelection').getAttribute('aria-pressed')).toBe('false');
  });

  test('a large document is searched when the typing pauses', () => {
    vi.useFakeTimers();
    const { bar, el, input } = barOver(`${'x'.repeat(1024 * 1024)} foo`);
    bar.open({ seed: false });
    type(input, 'foo');
    expect(count(el)).toBe('');
    vi.advanceTimersByTime(199);
    expect(count(el)).toBe('');
    vi.advanceTimersByTime(1);
    expect(count(el)).toBe('1 of 1');
  });

  test('a large document is searched at once when the bar must answer (next match, closing)', () => {
    vi.useFakeTimers();
    const { bar, el, input, view } = barOver(`${'x'.repeat(1024 * 1024)} foo foo`);
    bar.open({ seed: false });
    type(input, 'foo');
    part(el, '.terminal-search-next').click();
    expect(selected(view)).toBe('foo');
    type(input, 'fo');
    bar.close();
    vi.advanceTimersByTime(500);
    expect(count(el)).toBe('');
  });
});

describe('a bar that is asked for something while it waits', () => {
  test('Alt+Enter on a large document searches first, then selects every match', () => {
    vi.useFakeTimers();
    const { bar, input, view } = barOver(`${'x'.repeat(1024 * 1024)} foo foo`);
    bar.open({ seed: false });
    type(input, 'foo');
    press(input, { key: 'Enter', altKey: true });
    expect(view.state.selection.ranges).toHaveLength(2);
  });

  test('a missing button does not break an option: it is switched all the same', () => {
    const { bar, el, input, option } = barOver('foo Foo');
    bar.open({ seed: false });
    type(input, 'foo');
    option('matchCase').remove();
    press(input, { key: 'KeyC', code: 'KeyC', altKey: true });
    expect(count(el)).toBe('1 of 1');
  });

  test('useSelection with no selection and no word at the cursor changes nothing', () => {
    const { bar, input } = barOver('a  b', { selection: { anchor: 2 } });
    bar.open({ seed: false });
    type(input, 'kept');
    bar.useSelection();
    expect(input.value).toBe('kept');
  });

  test('refreshCount does nothing while the bar is closed', () => {
    const { bar, el } = barOver('foo');
    bar.refreshCount();
    expect(count(el)).toBe('');
  });
});

describe('going from match to match', () => {
  test('Next and Enter go forward, Previous and Shift+Enter go back, round the ends', () => {
    const { bar, el, input, view } = barOver('foo foo foo', { selection: { anchor: 0 } });
    bar.open({ seed: false });
    type(input, 'foo');
    expect(count(el)).toBe('1 of 3');
    part(el, '.terminal-search-next').click();
    expect(count(el)).toBe('2 of 3');
    press(input, { key: 'Enter' });
    expect(count(el)).toBe('3 of 3');
    press(input, { key: 'Enter' });
    expect(count(el)).toBe('1 of 3');
    part(el, '.terminal-search-prev').click();
    expect(count(el)).toBe('3 of 3');
    press(input, { key: 'Enter', shiftKey: true });
    expect(count(el)).toBe('2 of 3');
    expect(view.state.selection.main.from).toBe(4);
  });

  test('F3 and Shift+F3 do the same, from anywhere in the bar', () => {
    const { bar, el, input } = barOver('foo foo', { selection: { anchor: 0 } });
    bar.open({ seed: false });
    type(input, 'foo');
    press(input, { key: 'F3' });
    expect(count(el)).toBe('2 of 2');
    press(input, { key: 'F3', shiftKey: true });
    expect(count(el)).toBe('1 of 2');
  });

  test('with no match there is nowhere to go', () => {
    const { bar, el, input } = barOver();
    bar.open({ seed: false });
    type(input, 'zzz');
    part(el, '.terminal-search-next').click();
    expect(count(el)).toBe('No results');
  });

  test('findNext opens the bar when it was never used, goes on from the last query when it is closed', () => {
    const { bar, el, input, view } = barOver('foo foo foo', { selection: { anchor: 0, head: 3 } });
    bar.findNext(1);
    expect(bar.isOpen()).toBe(true);
    expect(input.value).toBe('foo');
    bar.close();
    bar.findNext(1);
    expect(bar.isOpen()).toBe(true);
    expect(count(el)).toBe('2 of 3');
    expect(view.state.selection.main.from).toBe(4);
    bar.findNext(-1);
    expect(count(el)).toBe('1 of 3');
  });

  test('useSelection takes the selection as the query without opening the bar, and searches when it is open', () => {
    const { bar, el, input, view } = barOver('alpha beta alpha', { selection: { anchor: 0, head: 5 } });
    bar.useSelection();
    expect(input.value).toBe('alpha');
    expect(bar.isOpen()).toBe(false);
    bar.open({ seed: false });
    view.dispatch({ selection: { anchor: 6, head: 10 } });
    bar.useSelection();
    expect(input.value).toBe('beta');
    expect(count(el)).toBe('1 of 1');
    view.dispatch({ selection: { anchor: 5 } });
    bar.useSelection();
    expect(input.value).toBe('alpha');
  });

  test('refresh searches again while open, and does nothing closed', () => {
    const { bar, el, input, view } = barOver('foo');
    bar.refresh();
    expect(count(el)).toBe('');
    bar.open({ seed: false });
    type(input, 'foo');
    view.dispatch({ changes: { from: 0, insert: 'foo ' } });
    bar.refresh();
    expect(count(el)).toContain('of 2');
  });
});

describe('the history of what was searched', () => {
  test('Enter keeps it; Up and Down browse it, and the field follows', () => {
    const { bar, el, input } = barOver('one two three');
    bar.open({ seed: false });
    for (const word of ['one', 'two', 'three']) {
      type(input, word);
      press(input, { key: 'Enter' });
    }
    expect(readHistory('find')).toEqual(['one', 'two', 'three']);
    const up = press(input, { key: 'ArrowUp' });
    expect(up.defaultPrevented).toBe(true);
    expect(input.value).toBe('three');
    press(input, { key: 'ArrowUp' });
    expect(input.value).toBe('two');
    press(input, { key: 'ArrowUp' });
    press(input, { key: 'ArrowUp' });
    expect(input.value).toBe('one');
    expect(count(el)).toBe('1 found');
    press(input, { key: 'ArrowDown' });
    expect(input.value).toBe('two');
    press(input, { key: 'ArrowDown' });
    press(input, { key: 'ArrowDown' });
    expect(input.value).toBe('');
  });

  test("with no history the arrows are the field's own; in a field of several lines only at its first or last line", () => {
    const { bar, input } = barOver('x');
    bar.open({ seed: false });
    expect(press(input, { key: 'ArrowUp' }).defaultPrevented).toBe(false);
    expect(press(input, { key: 'ArrowDown' }).defaultPrevented).toBe(false);
    type(input, 'a\nb');
    input.selectionStart = input.selectionEnd = 0;
    press(input, { key: 'ArrowDown' });
    expect(input.value).toBe('a\nb');
    input.selectionStart = input.selectionEnd = 3;
    press(input, { key: 'ArrowUp' });
    expect(input.value).toBe('a\nb');
  });

  test('the replacement field has its own history', () => {
    const { bar, el, find, replace } = barOver('a b');
    bar.open({ replace: true, seed: false });
    type(find, 'a');
    type(replace, 'first');
    part(el, '.cm-replace-one').click();
    part(el, '.cm-replace-one').click();
    type(replace, '');
    expect(readHistory('replace')).toContain('first');
    expect(press(replace, { key: 'ArrowUp' }).defaultPrevented).toBe(true);
    expect(replace.value).toBe('first');
    expect(press(replace, { key: 'ArrowDown' }).defaultPrevented).toBe(true);
    expect(replace.value).toBe('');
  });

  test('Shift with an arrow selects, and is not history', () => {
    const { bar, input } = barOver('x');
    bar.open({ seed: false });
    type(input, 'x');
    press(input, { key: 'Enter' });
    expect(press(input, { key: 'ArrowUp', shiftKey: true }).defaultPrevented).toBe(false);
    expect(press(input, { key: 'ArrowDown', shiftKey: true }).defaultPrevented).toBe(false);
  });

  test('a new typed query puts the browsing back at the end', () => {
    const { bar, input } = barOver('one two');
    bar.open({ seed: false });
    type(input, 'one');
    press(input, { key: 'Enter' });
    type(input, 'two');
    press(input, { key: 'Enter' });
    press(input, { key: 'ArrowUp' });
    expect(input.value).toBe('two');
    type(input, 'zz');
    press(input, { key: 'ArrowUp' });
    expect(input.value).toBe('two');
  });
});

describe('a field of several lines', () => {
  test('Ctrl+Enter puts a new line in it and searches the text of several lines; it grows up to five rows', () => {
    const { bar, el, input } = barOver('foo\nbar\nfoo\nbaz');
    bar.open({ seed: false });
    type(input, 'foo');
    input.selectionStart = input.selectionEnd = 3;
    const event = press(input, { key: 'Enter', ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(input.value).toBe('foo\n');
    expect(input.rows).toBe(2);
    type(input, 'foo\nbar');
    expect(count(el)).toBe('1 of 1');
    type(input, '1\n2\n3\n4\n5\n6\n7');
    expect(input.rows).toBe(5);
    type(input, '');
    expect(input.rows).toBe(1);
  });

  test('a plain Enter in the replace field does not put a line in it', () => {
    const { bar, el } = barOver('x');
    bar.open({ replace: true });
    const replace = areaOf(el, '.cm-replace-input');
    expect(press(replace, { key: 'Enter', shiftKey: true }).defaultPrevented).toBe(true);
    expect(replace.value).toBe('');
  });
});
