// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Replace in the find bar: the toggle, one match or all, Preserve Case, the replacement's history, and the keys of the
// bar (options, go to line, save, replace, select all matches), on both kinds of keyboard.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noRects } from '../../../testing/editor/rects';
import { must } from '../../../testing/must';
import { editorTarget, createFindBar, readHistory } from './find';
import { areaOf, closeEditors, count, openEditor, part, press, type } from '../../../testing/editor/find-kit';

beforeEach(() => {
  localStorage.clear();
  readHistory('find').length = 0;
  readHistory('replace').length = 0;
  Range.prototype.getClientRects = () => noRects();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {
  closeEditors();
  vi.restoreAllMocks();
});

interface BarOptions {
  readOnly?: boolean;
  replaceInSource?: (() => void) | null;
  selection?: { anchor: number; head?: number };
  mac?: boolean;
}

/** A find bar over a new editor, on a Mac's keyboard or another. */
function barOver(doc: string, { readOnly = false, replaceInSource = null, selection, mac = false }: BarOptions = {}) {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(mac ? 'MacIntel' : 'Linux x86_64');
  const view = openEditor(doc, { readOnly, ...(selection ? { selection } : {}) });
  const bar = createFindBar(must(view.dom.parentElement), editorTarget(view), { onReplaceInSource: replaceInSource });
  const find = areaOf(bar.bar, '.cm-find-input');
  const replace = areaOf(bar.bar, '.cm-replace-input');
  return { view, bar, el: bar.bar, find, replace, toggle: part(bar.bar, '.cm-find-toggle'), row: part(bar.bar, '.cm-replace-row') };
}

describe('the replace row', () => {
  test('is hidden until the toggle or the keys show it, and the toggle says so', () => {
    const { bar, toggle, row } = barOver('foo');
    bar.open();
    expect(row.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    expect(row.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(bar.bar.classList.contains('has-replace')).toBe(true);
    toggle.click();
    expect(row.hidden).toBe(true);
    expect(bar.bar.classList.contains('has-replace')).toBe(false);
  });

  test('opens with it when asked, and focuses the replacement field when there is a query', () => {
    const { bar, row, replace, find } = barOver('foo bar', { selection: { anchor: 0, head: 3 } });
    bar.open({ replace: true });
    expect(row.hidden).toBe(false);
    expect(document.activeElement).toBe(replace);
    bar.close();
    bar.open({ replace: true, seed: false });
    find.value = '';
    bar.close();
    bar.open({ replace: true, seed: false });
    expect(row.hidden).toBe(false);
  });

  test('an editor that cannot be edited has no toggle, and no replace row', () => {
    const { bar, row, toggle } = barOver('foo', { readOnly: true });
    bar.open({ replace: true });
    expect(toggle.style.display).toBe('none');
    expect(row.hidden).toBe(true);
  });

  test('a preview that cannot replace has the toggle ask for the source instead', () => {
    const replaceInSource = vi.fn();
    const { bar, row, toggle } = barOver('foo', { readOnly: true, replaceInSource });
    bar.open();
    expect(toggle.style.display).toBe('');
    toggle.click();
    expect(replaceInSource).toHaveBeenCalledTimes(1);
    expect(row.hidden).toBe(true);
  });

  test('a read-only editor with nowhere to send it does nothing on the toggle', () => {
    const { bar, toggle, row } = barOver('foo', { readOnly: true });
    bar.open();
    toggle.click();
    expect(row.hidden).toBe(true);
  });
});

describe('replacing', () => {
  test('the first press selects the match; the next replaces it and goes to the next', () => {
    const { bar, el, find, replace, view } = barOver('foo foo foo', { selection: { anchor: 11 } });
    bar.open({ replace: true, seed: false, reveal: false });
    type(find, 'foo');
    type(replace, 'bar');
    view.dispatch({ selection: { anchor: 0 } });
    part(el, '.cm-replace-one').click();
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('foo');
    expect(view.state.doc.toString()).toBe('foo foo foo');
    part(el, '.cm-replace-one').click();
    expect(view.state.doc.toString()).toBe('bar foo foo');
    expect(view.state.selection.main.from).toBe(4);
    expect(readHistory('replace')).toContain('bar');
    expect(readHistory('find')).toContain('foo');
    part(el, '.cm-replace-one').click();
    expect(view.state.doc.toString()).toBe('bar bar foo');
  });

  test('Enter in the replacement field replaces one, Replace All replaces every match as one undo step', () => {
    const { bar, el, find, replace, view } = barOver('foo foo foo');
    bar.open({ replace: true, seed: false });
    type(find, 'foo');
    type(replace, 'x');
    press(replace, { key: 'Enter' });
    expect(view.state.doc.toString()).toBe('x foo foo');
    part(el, '.cm-replace-all').click();
    expect(view.state.doc.toString()).toBe('x x x');
    expect(count(el)).toBe('Replaced 2');
  });

  test('Ctrl+Alt+Enter replaces all on a PC, Cmd+Enter on a Mac', () => {
    const pc = barOver('foo foo');
    pc.bar.open({ replace: true, seed: false });
    type(pc.find, 'foo');
    type(pc.replace, 'y');
    press(pc.replace, { key: 'Enter', ctrlKey: true, altKey: true });
    expect(pc.view.state.doc.toString()).toBe('y y');
    closeEditors();
    const mac = barOver('foo foo', { mac: true });
    mac.bar.open({ replace: true, seed: false });
    type(mac.find, 'foo');
    type(mac.replace, 'z');
    press(mac.replace, { key: 'Enter', metaKey: true });
    expect(mac.view.state.doc.toString()).toBe('z z');
  });

  test('nothing to replace without a query, without a match, or in an editor that cannot be edited', () => {
    const { bar, el, find, replace, view } = barOver('foo');
    bar.open({ replace: true, seed: false });
    part(el, '.cm-replace-one').click();
    part(el, '.cm-replace-all').click();
    type(find, 'zzz');
    part(el, '.cm-replace-one').click();
    part(el, '.cm-replace-all').click();
    expect(view.state.doc.toString()).toBe('foo');
    expect(replace.value).toBe('');
    const ro = barOver('foo', { readOnly: true });
    ro.bar.open({ seed: false });
    type(ro.find, 'foo');
    part(ro.el, '.cm-replace-all').click();
    part(ro.el, '.cm-replace-one').click();
    expect(ro.view.state.doc.toString()).toBe('foo');
  });

  test('a regular expression takes the groups and the case commands in the replacement', () => {
    const { bar, el, find, replace, view } = barOver('hello world');
    bar.open({ replace: true, seed: false });
    part(el, '.cm-find-opt[data-opt="isRegex"]').click();
    type(find, '(\\w+) (\\w+)');
    type(replace, '$2 \\u$1');
    part(el, '.cm-replace-all').click();
    expect(view.state.doc.toString()).toBe('world Hello');
  });

  test('Preserve Case keeps the capitals of what it replaces; its button is only in an editor that replaces', () => {
    const { bar, el, find, replace, view } = barOver('Foo FOO foo');
    bar.open({ replace: true, seed: false });
    part(el, '.cm-find-opt[data-opt="preserveCase"]').click();
    expect(part(el, '.cm-find-opt[data-opt="preserveCase"]').getAttribute('aria-pressed')).toBe('true');
    type(find, 'foo');
    type(replace, 'bar');
    part(el, '.cm-replace-all').click();
    expect(view.state.doc.toString()).toBe('Bar BAR bar');
  });

  test('replacing the last match leaves the count at no results', () => {
    const { bar, el, find, replace } = barOver('foo');
    bar.open({ replace: true, seed: false });
    type(find, 'foo');
    type(replace, 'bar');
    part(el, '.cm-replace-one').click();
    expect(count(el)).toBe('No results');
  });
});

describe("the bar's keys on a PC", () => {
  test('Alt+C, Alt+W, Alt+R, Alt+L and Alt+P switch the options', () => {
    const { bar, el, find } = barOver('foo\nfoo', { selection: { anchor: 0, head: 3 } });
    bar.open({ replace: true });
    const pressed = (name: string) => part(el, `.cm-find-opt[data-opt="${name}"]`).getAttribute('aria-pressed');
    for (const [code, name] of [
      ['KeyC', 'matchCase'],
      ['KeyW', 'wholeWord'],
      ['KeyR', 'isRegex'],
      ['KeyL', 'inSelection'],
      ['KeyP', 'preserveCase'],
    ] as const) {
      const event = press(find, { code, altKey: true, key: 'x' });
      expect(event.defaultPrevented, name).toBe(true);
      expect(pressed(name), name).toBe('true');
    }
  });

  test('Alt+L and Alt+P are left alone where they have no meaning', () => {
    const { bar, find } = barOver('foo', { readOnly: true });
    bar.open();
    expect(press(find, { code: 'KeyP', altKey: true, key: 'x' }).defaultPrevented).toBe(false);
  });

  test('Ctrl+G opens go to line, Ctrl+S saves, F3 goes on, Ctrl+F gets back to the find field, Ctrl+H to the replace field', () => {
    const { view, bar, find, replace } = barOver('foo foo');
    const saved = vi.fn();
    view.dom.parentElement?.addEventListener('cm-save', saved);
    bar.open({ seed: false });
    expect(press(find, { key: 'g', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(view.dom.parentElement?.querySelector('input[aria-label="Go to line"]')).not.toBeNull();
    expect(press(find, { key: 's', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(saved).toHaveBeenCalledTimes(1);
    expect(press(find, { key: 's', ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    replace.focus();
    expect(press(find, { key: 'f', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(find);
    expect(press(find, { key: 'h', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(replace);
    expect(part(bar.bar, '.cm-replace-row').hidden).toBe(false);
  });

  test('Ctrl+H in a read-only editor asks for the source, or does nothing', () => {
    const replaceInSource = vi.fn();
    const withSource = barOver('foo', { readOnly: true, replaceInSource });
    withSource.bar.open();
    press(withSource.find, { key: 'h', ctrlKey: true });
    expect(replaceInSource).toHaveBeenCalledTimes(1);
    closeEditors();
    const without = barOver('foo', { readOnly: true });
    without.bar.open();
    expect(press(without.find, { key: 'h', ctrlKey: true }).defaultPrevented).toBe(true);
  });

  test('Alt+Enter in the find field turns the matches into cursors', () => {
    const { bar, find, view } = barOver('foo bar foo');
    bar.open({ seed: false });
    type(find, 'foo');
    press(find, { key: 'Enter', altKey: true });
    expect(view.state.selection.ranges.map((r) => [r.from, r.to])).toEqual([
      [0, 3],
      [8, 11],
    ]);
    expect(readHistory('find')).toContain('foo');
  });

  test('Alt+Enter with no match, or in the replacement field, selects nothing', () => {
    const { bar, find, replace, view } = barOver('foo');
    bar.open({ seed: false });
    type(find, 'zzz');
    press(find, { key: 'Enter', altKey: true });
    press(replace, { key: 'Enter', altKey: true });
    expect(view.state.selection.ranges).toHaveLength(1);
  });

  test("a key outside the fields is the bar's own: Enter is not taken", () => {
    const { bar, el } = barOver('foo');
    bar.open();
    expect(press(part(el, '.terminal-search-next'), { key: 'Enter' }).defaultPrevented).toBe(false);
  });
});

describe("the bar's keys on a Mac", () => {
  test('Cmd+G and Shift+Cmd+G go from match to match, Cmd+S saves, Cmd+F gets back to the field', () => {
    const { bar, el, find, view } = barOver('foo foo', { mac: true, selection: { anchor: 0 } });
    const saved = vi.fn();
    view.dom.parentElement?.addEventListener('cm-save', saved);
    bar.open({ seed: false });
    type(find, 'foo');
    press(find, { key: 'g', code: 'KeyG', metaKey: true });
    expect(count(el)).toBe('2 of 2');
    press(find, { key: 'g', code: 'KeyG', metaKey: true, shiftKey: true });
    expect(count(el)).toBe('1 of 2');
    press(find, { key: 's', metaKey: true });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(press(find, { key: 'f', metaKey: true }).defaultPrevented).toBe(true);
  });

  test('Option+Cmd letters switch the options, and Option+Cmd+F shows the replacement field', () => {
    const { bar, el, find, replace } = barOver('foo', { mac: true });
    bar.open();
    press(find, { code: 'KeyC', altKey: true, metaKey: true, key: 'x' });
    expect(part(el, '.cm-find-opt[data-opt="matchCase"]').getAttribute('aria-pressed')).toBe('true');
    press(find, { key: 'f', code: 'KeyF', metaKey: true, altKey: true });
    expect(part(el, '.cm-replace-row').hidden).toBe(false);
    expect(document.activeElement).toBe(replace);
    expect(press(find, { key: 'c', code: 'KeyC', altKey: true, metaKey: true, ctrlKey: true }).defaultPrevented).toBe(false);
  });

  test("the titles say the Mac's keys", () => {
    const mac = barOver('foo', { mac: true });
    expect(part(mac.el, '.cm-find-opt[data-opt="matchCase"]').title).toContain('⌥⌘C');
    closeEditors();
    const pc = barOver('foo');
    expect(part(pc.el, '.cm-find-opt[data-opt="matchCase"]').title).toContain('Alt+C');
  });
});
