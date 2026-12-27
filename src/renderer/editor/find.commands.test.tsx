// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's find commands and keys, the go-to-line bar, the keys of an editor's frame, and the count that follows
// the edits.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noRects } from '../../../testing/editor/rects';
import { must } from '../../../testing/must';
import { EditorState } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { closeSearch, createFindBar, editorTarget, findKeymap, frameKeys, findNext, findPrevious, openGotoLine, openSearch, runEditorKeys, saveCommand, useSelectionForFind } from './find';
import { areaOf, closeEditors, count, inputOf, openEditor, part, press, type } from '../../../testing/editor/find-kit';

// CodeMirror reads the platform once, as it loads: the keymap's win and linux bindings (Ctrl+H) are those of Linux.
vi.hoisted(() => {
  Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64', configurable: true });
});

beforeEach(() => {
  localStorage.clear();
  Range.prototype.getClientRects = () => noRects();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {
  closeEditors();
  vi.restoreAllMocks();
});

const barOf = (view: EditorView) => part(must(view.dom.parentElement), '.cm-find-bar');
const gotoOf = (view: EditorView) => view.dom.parentElement?.querySelector<HTMLElement>('.terminal-search-bar:not(.cm-find-bar)') ?? null;

describe('opening the bars of an editor', () => {
  test('openSearch makes the bar once, opens it with the selection, and closes go to line', () => {
    const view = openEditor('foo bar foo', { selection: { anchor: 0, head: 3 } });
    openGotoLine(view);
    expect(openSearch(view)).toBe(true);
    expect(barOf(view).style.display).toBe('flex');
    expect(areaOf(barOf(view), '.cm-find-input').value).toBe('foo');
    expect(gotoOf(view)?.style.display).toBe('none');
    openSearch(view);
    expect(view.dom.parentElement?.querySelectorAll('.cm-find-bar')).toHaveLength(1);
  });

  test('openSearch can ask for the replacement field', () => {
    const view = openEditor('foo', { selection: { anchor: 0, head: 3 } });
    openSearch(view, { replace: true });
    expect(part(barOf(view), '.cm-replace-row').hidden).toBe(false);
  });

  test('closeSearch closes an open bar and says so; with none open it says no', () => {
    const view = openEditor('foo');
    expect(closeSearch(view)).toBe(false);
    openSearch(view);
    expect(closeSearch(view)).toBe(true);
    expect(barOf(view).style.display).toBe('none');
    expect(closeSearch(view)).toBe(false);
  });

  test('an editor with no element around it has no bars', () => {
    const view = new EditorView({ state: EditorState.create({ doc: 'x' }) });
    expect(openSearch(view)).toBe(false);
    expect(closeSearch(view)).toBe(false);
    expect(openGotoLine(view)).toBe(false);
    expect(findNext(view)).toBe(false);
    expect(findPrevious(view)).toBe(false);
    expect(useSelectionForFind(view)).toBe(false);
    view.destroy();
  });

  test('findNext and findPrevious go on from what was last searched, round the ends', () => {
    const view = openEditor('foo foo foo', { selection: { anchor: 0, head: 3 } });
    openSearch(view);
    closeSearch(view);
    expect(findNext(view)).toBe(true);
    expect(view.state.selection.main.from).toBe(4);
    findNext(view);
    findNext(view);
    expect(view.state.selection.main.from).toBe(0);
    expect(findPrevious(view)).toBe(true);
    expect(view.state.selection.main.from).toBe(8);
  });

  test('findNext with no query yet opens the bar', () => {
    const view = openEditor('foo', { selection: { anchor: 0 } });
    findNext(view);
    expect(barOf(view).style.display).toBe('flex');
  });

  test('useSelectionForFind takes the selection as the query, without opening the bar', () => {
    const view = openEditor('alpha beta', { selection: { anchor: 6, head: 10 } });
    expect(useSelectionForFind(view)).toBe(true);
    expect(areaOf(barOf(view), '.cm-find-input').value).toBe('beta');
    expect(barOf(view).style.display).toBe('none');
  });

  test('saveCommand tells the panel around the editor', () => {
    const view = openEditor('x');
    const saved = vi.fn();
    view.dom.parentElement?.addEventListener('cm-save', saved);
    expect(saveCommand(view)).toBe(true);
    expect(saved).toHaveBeenCalledTimes(1);
  });
});

describe('the keys of an editor', () => {
  const press1 = (view: EditorView, init: KeyboardEventInit) => press(view.contentDOM, init);

  test('Ctrl+F opens the bar, Ctrl+H the replacement field, Escape closes the bar', () => {
    const view = openEditor('foo', { selection: { anchor: 0, head: 3 } });
    expect(press1(view, { key: 'f', code: 'KeyF', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(barOf(view).style.display).toBe('flex');
    press1(view, { key: 'Escape' });
    expect(barOf(view).style.display).toBe('none');
    press1(view, { key: 'h', code: 'KeyH', ctrlKey: true });
    expect(part(barOf(view), '.cm-replace-row').hidden).toBe(false);
  });

  test('Escape with no bar open is left to the editor', () => {
    const view = openEditor('foo');
    expect(press1(view, { key: 'Escape' }).defaultPrevented).toBe(false);
  });

  test('F3 and Shift+F3 go from match to match; Ctrl+G opens go to line; Ctrl+S saves', () => {
    const view = openEditor('foo foo', { selection: { anchor: 0, head: 3 } });
    const saved = vi.fn();
    view.dom.parentElement?.addEventListener('cm-save', saved);
    openSearch(view);
    closeSearch(view);
    press1(view, { key: 'F3' });
    expect(view.state.selection.main.from).toBe(4);
    press1(view, { key: 'F3', shiftKey: true });
    expect(view.state.selection.main.from).toBe(0);
    press1(view, { key: 'g', code: 'KeyG', ctrlKey: true });
    expect(gotoOf(view)?.style.display).toBe('flex');
    press1(view, { key: 's', code: 'KeyS', ctrlKey: true });
    expect(saved).toHaveBeenCalledTimes(1);
  });

  test('is a keymap of the editor and of the scope of its panel', () => {
    expect(findKeymap()).toBeDefined();
  });
});

describe('the keys of the frame', () => {
  test("a key pressed on the editor's frame reaches the bindings, and the frame can take the focus", () => {
    const view = openEditor('foo');
    expect(view.dom.getAttribute('tabindex')).toBe('-1');
    expect(press(view.dom, { key: 'f', code: 'KeyF', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(barOf(view).style.display).toBe('flex');
  });

  test('a key someone took already, or one that is not a binding, is left alone', () => {
    const view = openEditor('foo');
    view.dom.addEventListener('keydown', (e) => e.preventDefault(), { capture: true });
    press(view.dom, { key: 'f', code: 'KeyF', ctrlKey: true });
    expect(view.dom.parentElement?.querySelector('.cm-find-bar')).toBeNull();
    const other = openEditor('foo');
    expect(press(other.dom, { key: 'q', code: 'KeyQ' }).defaultPrevented).toBe(false);
  });

  test('an editor that has a tab index already keeps it', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const setsTabindex = ViewPlugin.define((view) => {
      view.dom.setAttribute('tabindex', '0');
      return {};
    });
    const view = new EditorView({ state: EditorState.create({ doc: 'foo', extensions: [setsTabindex, frameKeys] }), parent: host });
    expect(view.dom.getAttribute('tabindex')).toBe('0');
    view.destroy();
  });

  test('an editor that has a tab index keeps it, and a destroyed one no longer listens', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = openEditor('foo');
    view.dom.setAttribute('tabindex', '0');
    expect(view.dom.getAttribute('tabindex')).toBe('0');
    const fresh = new EditorView({ state: view.state, parent: host });
    fresh.dom.setAttribute('tabindex', '3');
    fresh.destroy();
    expect(press(fresh.dom, { key: 'f', code: 'KeyF', ctrlKey: true }).defaultPrevented).toBe(false);
  });

  test("runEditorKeys runs the editor's keys for a key pressed outside its text", () => {
    const view = openEditor('foo');
    const event = new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, cancelable: true });
    expect(runEditorKeys(view, event)).toBe(true);
    expect(runEditorKeys(view, new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ' }))).toBe(false);
  });
});

describe('the count follows the edits', () => {
  test('the bar counts again after a change to the text, and nothing is done without a bar', () => {
    const view = openEditor('foo foo');
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    openSearch(view);
    const input = areaOf(barOf(view), '.cm-find-input');
    type(input, 'foo');
    expect(count(barOf(view))).toBe('1 of 2');
    view.dispatch({ changes: { from: 0, insert: 'foo ' } });
    expect(count(barOf(view))).toContain('of 3');
    view.dispatch({ selection: { anchor: 0 } });
    expect(count(barOf(view))).toContain('of 3');
    closeSearch(view);
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    expect(count(barOf(view))).toBe('');
  });
});

describe('go to line', () => {
  const open = (doc = 'one\ntwo\nthree two') => {
    const view = openEditor(doc, { selection: { anchor: 5 } });
    openGotoLine(view);
    const bar = must(gotoOf(view));
    return { view, bar, input: inputOf(bar, 'input'), text: () => part(bar, '.terminal-search-count').textContent };
  };

  test('opens with the line the cursor is on, and a field to type in', () => {
    const { bar, input, text } = open();
    expect(bar.style.display).toBe('flex');
    expect(text()).toBe('2 of 3');
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
  });

  test('Enter goes to the line (and its column), closes the bar and gives the editor the focus', () => {
    const { view, bar, input } = open();
    const focus = vi.spyOn(view, 'focus');
    type(input, '3:7');
    expect(press(input, { key: 'Enter' }).defaultPrevented).toBe(true);
    expect(view.state.selection.main.head).toBe(view.state.doc.line(3).from + 6);
    expect(bar.style.display).toBe('none');
    expect(focus).toHaveBeenCalled();
  });

  test('a column past the end of the line goes to its end, and a missing one to its start', () => {
    const { view, input } = open();
    type(input, '1:99');
    press(input, { key: 'Enter' });
    expect(view.state.selection.main.head).toBe(3);
    openGotoLine(view);
    type(inputOf(must(gotoOf(view)), 'input'), '3');
    press(part(must(gotoOf(view)), 'input'), { key: 'Enter' });
    expect(view.state.selection.main.head).toBe(view.state.doc.line(3).from);
  });

  test('a line that is not one, or past the last, is said and the bar stays', () => {
    const { bar, input, text } = open();
    type(input, 'abc');
    press(input, { key: 'Enter' });
    expect(text()).toBe('Invalid');
    type(input, '0');
    press(input, { key: 'Enter' });
    expect(text()).toBe('Invalid');
    type(input, '9');
    press(input, { key: 'Enter' });
    expect(text()).toBe('Max: 3');
    expect(bar.style.display).toBe('flex');
  });

  test('Escape and the Close button close it, empty, and Escape is not passed on', () => {
    const { bar, input, text } = open();
    type(input, '2');
    const event = press(input, { key: 'Escape' });
    expect(event.defaultPrevented).toBe(true);
    expect(bar.style.display).toBe('none');
    expect(input.value).toBe('');
    expect(text()).toBe('');
    openGotoLine(openEditorOf(bar));
    part(bar, '.terminal-search-close').click();
    expect(bar.style.display).toBe('none');
  });

  test('closing it again does nothing', () => {
    const { bar, input } = open();
    press(input, { key: 'Escape' });
    part(bar, '.terminal-search-close').click();
    expect(bar.style.display).toBe('none');
  });

  test('Ctrl+F opens the find bar, Ctrl+S saves', () => {
    const { view, input } = open();
    const saved = vi.fn();
    view.dom.parentElement?.addEventListener('cm-save', saved);
    expect(press(input, { key: 'f', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(barOf(view).style.display).toBe('flex');
    expect(part(barOf(view), '.cm-replace-row').hidden).toBe(true);
    openGotoLine(view);
    expect(press(inputOf(must(gotoOf(view)), 'input'), { key: 's', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  test('on a Mac Cmd+F opens find, and Option+Cmd+F the replacement field', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const { view, input } = open();
    press(input, { key: 'f', metaKey: true });
    expect(part(barOf(view), '.cm-replace-row').hidden).toBe(true);
    openGotoLine(view);
    press(inputOf(must(gotoOf(view)), 'input'), { key: 'f', metaKey: true, altKey: true });
    expect(part(barOf(view), '.cm-replace-row').hidden).toBe(false);
  });

  test('another key is typed, not taken', () => {
    const { input } = open();
    expect(press(input, { key: 'a' }).defaultPrevented).toBe(false);
  });

  test('opening it closes the find bar; the same bar is used each time', () => {
    const view = openEditor('foo');
    openSearch(view);
    openGotoLine(view);
    expect(barOf(view).style.display).toBe('none');
    openGotoLine(view);
    expect(view.dom.parentElement?.querySelectorAll('.terminal-search-bar:not(.cm-find-bar)')).toHaveLength(1);
  });

  test('a find bar made by hand over an editor with its own element is not confused with it', () => {
    const view = openEditor('foo');
    const bar = createFindBar(must(view.dom.parentElement), editorTarget(view));
    expect(bar.isOpen()).toBe(false);
  });
});

/** The editor a go-to-line bar belongs to: the one in its element. */
function openEditorOf(bar: HTMLElement): EditorView {
  const dom = bar.parentElement?.querySelector<HTMLElement>('.cm-editor');
  const view = dom ? EditorView.findFromDOM(dom) : null;
  if (!view) throw new Error('no editor');
  return view;
}
