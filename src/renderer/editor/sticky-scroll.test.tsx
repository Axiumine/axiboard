// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sticky scroll: which lines stay at the top for code, Markdown and indented text, and the header drawn over the
// editor (measured from a made-up layout, since jsdom has none), its click, and its follow of the editor.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noRects } from '../../../testing/editor/rects';
import { EditorState, StateEffect } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { BlockInfo } from '@codemirror/view';
import { classHighlighter } from '@lezer/highlight';
import { ensureSyntaxTree, syntaxHighlighting } from '@codemirror/language';
import { getLanguageExt, languageName, languageNameField, setLanguageName } from './languages';
import { STICKY_MAX_LINES, stickyScopeLines, stickyScroll } from './sticky-scroll';
import { first, instance } from '../../../testing/must';
import { nth } from '../../../testing/nth';
import { partly } from '../../../testing/stand-in';

/** A state for a file `name`; its language known to the state, and its text parsed. */
function fileState(name: string, doc: string, extensions: Extension[] = []): EditorState {
  const base = EditorState.create({ doc, extensions: [languageNameField, getLanguageExt(name), ...extensions] });
  const state = base.update({ effects: setLanguageName.of(languageName(name)) }).state;
  // The whole tree, whatever the time a cold parser takes; a new state to have the language's state take it.
  if (!ensureSyntaxTree(state, state.doc.length, 5000)) throw new Error('the tree is not complete');
  return state.update({}).state;
}

const JS = [
  'class Shape {',        // 1
  '  area() {',           // 2
  '    const a = 1;',     // 3
  '    return a;',        // 4
  '  }',                  // 5
  '  perimeter() {',      // 6
  '    return 2;',        // 7
  '  }',                  // 8
  '}',                    // 9
  'function after() {',   // 10
  '  return 3;',          // 11
  '}',                    // 12
].join('\n');

describe('stickyScopeLines', () => {
  test('code: the foldable blocks around a line, outermost first', () => {
    const state = fileState('a.js', JS);
    expect(stickyScopeLines(state, 3)).toEqual([1, 2]);
    expect(stickyScopeLines(state, 7)).toEqual([1, 6]);
    expect(stickyScopeLines(state, 11)).toEqual([10]);
    expect(stickyScopeLines(state, 5)).toEqual([1, 2]);
  });

  test('a line with no block around it, the first line, and a line past the end have none', () => {
    const state = fileState('a.js', JS);
    expect(stickyScopeLines(state, 9)).toEqual([1]);
    expect(stickyScopeLines(state, 1)).toEqual([]);
    expect(stickyScopeLines(state, 0)).toEqual([]);
    expect(stickyScopeLines(state, 13)).toEqual([]);
    expect(stickyScopeLines(fileState('a.js', 'const a = 1;\nconst b = 2;\nconst c = 3;'), 2)).toEqual([]);
  });

  test('at most max lines, the outermost ones; five by default', () => {
    const nested = 'a(() => {\n b(() => {\n  c(() => {\n   d(() => {\n    e(() => {\n     f(() => {\n      g(() => {\n       x;\n      });\n     });\n    });\n   });\n  });\n });\n});';
    const state = fileState('a.js', nested);
    expect(stickyScopeLines(state, 8)).toEqual([1, 2, 3, 4, 5]);
    expect(stickyScopeLines(state, 8, 2)).toEqual([1, 2]);
    expect(STICKY_MAX_LINES).toBe(5);
  });

  test('a node that folds to nothing is no block', () => {
    const state = fileState('a.json', '[\n  {},\n  [\n    1\n  ]\n]');
    expect(stickyScopeLines(state, 2)).toEqual([1]);
    expect(stickyScopeLines(state, 4)).toEqual([1, 3]);
  });

  test('a block that opens on the line itself is not around it, whatever the style of the braces', () => {
    const state = fileState('a.js', 'function f()\n{\n  return 1;\n}\n');
    expect(stickyScopeLines(state, 2)).toEqual([]);
    expect(stickyScopeLines(state, 3)).toEqual([2]);
  });

  test('Markdown: the headings above, one per level, a higher level replacing a lower one', () => {
    const doc = ['# One', 'text', '## Two', 'text', '### Three', 'text', '## Other', 'text', '### Deep', 'text', 'last'].join('\n');
    const state = fileState('a.md', doc);
    expect(stickyScopeLines(state, 6)).toEqual([1, 3, 5]);
    expect(stickyScopeLines(state, 8)).toEqual([1, 7]);
    expect(stickyScopeLines(state, 11)).toEqual([1, 7, 9]);
  });

  test('Markdown: a # in a code block is no heading, and the walk stops at a top-level heading', () => {
    const doc = ['# Title', '```sh', '# comment', '```', 'after', 'more'].join('\n');
    const state = fileState('a.md', doc);
    expect(stickyScopeLines(state, 5)).toEqual([1]);
    expect(stickyScopeLines(state, 6)).toEqual([1]);
    expect(stickyScopeLines(fileState('a.md', 'plain\ntext\nhere'), 3)).toEqual([]);
  });

  test('indented text of a language without a tree: the lines above with less indentation', () => {
    const doc = ['build() {', '  if true; then', '    echo one', '    echo two', '  fi', '}', 'next() {', '  echo'].join('\n');
    const state = fileState('run.sh', doc);
    expect(stickyScopeLines(state, 4)).toEqual([1, 2]);
    expect(stickyScopeLines(state, 8)).toEqual([7]);
    expect(stickyScopeLines(state, 6)).toEqual([]);
  });

  test('indented text skips blank lines, on both sides', () => {
    const doc = ['top:', '', '  child:', '', '', '    leaf'].join('\n');
    const state = fileState('a.sh', doc);
    expect(stickyScopeLines(state, 4)).toEqual([1, 3]);
    expect(stickyScopeLines(state, 6)).toEqual([1, 3]);
    expect(stickyScopeLines(state, 2)).toEqual([1]);
  });

  test('an editor with no language uses the indentation; one that only knows the default name looks for headings', () => {
    expect(stickyScopeLines(EditorState.create({ doc: 'a\n  b\n  c' }), 3)).toEqual([1]);
    expect(stickyScopeLines(EditorState.create({ doc: 'a\n  b\n  c', extensions: [languageNameField] }), 3)).toEqual([]);
  });

  test('nothing indented from the line on, or only blank lines, is no block', () => {
    expect(stickyScopeLines(fileState('a.sh', 'a\nb\nc'), 3)).toEqual([]);
    expect(stickyScopeLines(fileState('a.sh', 'a\n  b\n\n\n'), 4)).toEqual([]);
  });
});

describe('the header', () => {
  const LINE = 20;
  let views: EditorView[] = [];

  beforeEach(() => {
    Range.prototype.getClientRects = () => noRects();
    Range.prototype.getBoundingClientRect = () => new DOMRect();
  });
  afterEach(() => {
    for (const view of views) view.destroy();
    views = [];
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  interface Header { view: EditorView; plugin: Plugin; dom: HTMLElement }
  interface Plugin {
    shown: string;
    dom: HTMLDivElement;
    measure(view: EditorView): Measured | null;
    draw(measured: Measured | null): void;
    schedule(): void;
  }
  /** Sticky scroll's own plugin (it is not exported), as the test reads it. */
  const isPlugin = (extension: Extension | undefined): extension is ViewPlugin<Plugin> => extension instanceof ViewPlugin;
  interface Measured { lines: number[]; slide: number; lineHeight: number; top: number; width: number; gutterWidth: number; textLeft: number; scrollLeft: number; font: string }

  /** An editor in sticky scroll's plugin, scrolled `scrollTop` px with `LINE`-px lines (a made-up layout). */
  function header(name: string, doc: string, { scrollTop = 100, extensions = [] as Extension[] } = {}): Header {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const sticky = stickyScroll();
    const view = new EditorView({ state: fileState(name, doc, [...sticky, ...extensions]), parent: host });
    views.push(view);
    view.scrollDOM.scrollTop = scrollTop;
    Object.defineProperty(view, 'defaultLineHeight', { value: LINE, configurable: true });
    Object.defineProperty(view, 'documentTop', { value: -scrollTop, configurable: true });
    const lineAt = (pos: number) => view.state.doc.lineAt(pos);
    /** The block of line `number`, as a layout of `LINE`-px lines would give it. */
    const blockOf = (number: number) => {
      const line = view.state.doc.line(number);
      return partly<BlockInfo>({ from: line.from, to: line.to, top: (number - 1) * LINE, bottom: number * LINE, height: LINE });
    };
    view.lineBlockAtHeight = (height: number) => blockOf(Math.min(view.state.doc.lines, Math.floor(height / LINE) + 1));
    view.lineBlockAt = (pos: number) => blockOf(lineAt(pos).number);
    const candidate = sticky[0];
    if (!isPlugin(candidate)) throw new Error('sticky scroll starts with its plugin');
    const plugin = view.plugin(candidate);
    if (!plugin) throw new Error('the editor has the sticky scroll plugin');
    return { view, plugin, dom: plugin.dom };
  }

  const rowsOf = (dom: HTMLElement) => [...dom.querySelectorAll<HTMLElement>('.cm-sticky-line')];

  test('is added to the editor, hidden until there is something to show', () => {
    const { view, dom } = header('a.js', JS, { scrollTop: 0 });
    expect(view.dom.contains(dom)).toBe(true);
    expect(dom.style.display).toBe('none');
  });

  test('measures nothing while the editor is at its top', () => {
    const { view, plugin } = header('a.js', JS, { scrollTop: 0 });
    expect(plugin.measure(view)).toBeNull();
  });

  test('measures the blocks around the first line under the header, and their height', () => {
    // 100 px down is line 6 ("perimeter"): the header holds its two blocks, as tall as they are.
    const { view, plugin } = header('a.js', JS);
    const measured = plugin.measure(view);
    expect(measured?.lines).toEqual([1, 6]);
    expect(measured).toMatchObject({ lineHeight: LINE, slide: 0, scrollLeft: 0, gutterWidth: 0 });
  });

  test('measures again with the header as tall as what it found, until it is the same: line 6 first, then 7 and 8', () => {
    const { view, plugin } = header('a.js', JS, { scrollTop: 100 });
    const around = vi.spyOn(view, 'lineBlockAtHeight');
    expect(plugin.measure(view)?.lines).toEqual([1, 6]);
    expect(around).toHaveBeenCalledTimes(3);
  });

  test('gives up after four rounds when the header and the blocks never agree', () => {
    // At 60 px the lines under the header are 4, 6, 5, 6: one block, two blocks, one, ...
    const { view, plugin } = header('a.js', JS, { scrollTop: 60 });
    const around = vi.spyOn(view, 'lineBlockAtHeight');
    expect(plugin.measure(view)?.lines).toEqual([1]);
    expect(around).toHaveBeenCalledTimes(4);
  });

  test('the measure and the draw run when the editor asks for them', async () => {
    const { plugin, dom } = header('a.js', JS);
    plugin.schedule();
    await vi.waitFor(() => expect(dom.style.display).toBe(''));
    expect(rowsOf(dom).map(row => row.dataset.line)).toEqual(['1', '6']);
  });

  test('has nothing to show where no block is around', () => {
    const { view, plugin } = header('a.js', 'const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;\nconst e = 5;\nconst f = 6;', { scrollTop: 60 });
    expect(plugin.measure(view)).toBeNull();
  });

  test('the innermost line slides up as the end of its block reaches the header, by no more than a line', () => {
    // "after" ends on line 12, which is 240 px down: 8 px of it left above the header's bottom at 232.
    const slid = (scrollTop: number) => header('a.js', JS, { scrollTop }).plugin.measure(nth(views, -1));
    expect(slid(224)).toMatchObject({ lines: [10], slide: -4 });
    expect(slid(232)).toMatchObject({ lines: [10], slide: -12 });
    expect(slid(240)).toMatchObject({ lines: [10], slide: -20 });
    expect(slid(260)).toMatchObject({ lines: [10], slide: -20 });
    expect(slid(200)).toMatchObject({ lines: [10], slide: 0 });
  });

  test('text without folds (indentation) slides no line', () => {
    const doc = ['top() {', '  one', '  two', '  three', '  four', '  five', '  six', '  seven'].join('\n');
    const { view, plugin } = header('a.sh', doc, { scrollTop: 60 });
    const measured = plugin.measure(view);
    expect(measured?.lines).toEqual([1]);
    expect(measured?.slide).toBe(0);
  });

  test('measures the gutters\' width, the text\'s left edge and the scroll to the right', () => {
    const { view, plugin } = header('a.js', JS);
    const gutters = document.createElement('div');
    gutters.className = 'cm-gutters';
    Object.defineProperty(gutters, 'offsetWidth', { value: 36 });
    view.scrollDOM.appendChild(gutters);
    view.scrollDOM.scrollLeft = 7;
    const measured = plugin.measure(view);
    expect(measured?.gutterWidth).toBe(36);
    expect(measured?.scrollLeft).toBe(7);
    expect(measured?.textLeft).toBe(-36 + 7);
    view.contentDOM.style.paddingLeft = '6px';
    expect(plugin.measure(view)?.textLeft).toBe(-36 + 7 + 6);
  });

  test('a style that says nothing of the padding or the font is no padding and no font', () => {
    const { view, plugin } = header('a.js', JS);
    vi.spyOn(window, 'getComputedStyle').mockReturnValue(partly<CSSStyleDeclaration>({ paddingLeft: '', font: '', position: 'relative' }));
    const measured = plugin.measure(view);
    expect(measured?.textLeft).toBe(0);
    expect(measured?.font).toBe('');
  });

  test('draws the blocks as rows, each with its number and its highlighted text', () => {
    const { view, plugin, dom } = header('a.js', JS, { extensions: [syntaxHighlighting(classHighlighter)] });
    const measured = plugin.measure(view);
    if (!measured) throw new Error('something to draw');
    plugin.draw({ ...measured, gutterWidth: 30, textLeft: 12, top: 5, width: 300 });
    expect(dom.style.display).toBe('');
    expect([dom.style.top, dom.style.width, dom.style.height]).toEqual(['5px', '300px', `${2 * LINE}px`]);
    const rows = rowsOf(dom);
    expect(rows.map(row => row.dataset.line)).toEqual(['1', '6']);
    expect(nth(rows, 1).querySelector('.cm-sticky-number')?.textContent).toBe('6');
    expect(first(nth(rows, 1), '.cm-sticky-number').style.width).toBe('30px');
    expect(nth(rows, 1).querySelector('.cm-sticky-text')?.textContent).toBe('  perimeter() {');
    expect(first(nth(rows, 1), '.cm-sticky-text').style.paddingLeft).toBe('12px');
    expect(nth(rows, 0).style.height).toBe(`${LINE}px`);
    // The code is coloured with the editor's classes: "class" is a keyword.
    expect(nth(rows, 0).querySelector('.tok-keyword')?.textContent).toBe('class');
  });

  test('draws nothing for the blocks it drew already, the text following a sideways scroll', () => {
    const { view, plugin, dom } = header('a.js', JS);
    const measured = plugin.measure(view);
    if (!measured) throw new Error('something to draw');
    plugin.draw(measured);
    const before = rowsOf(dom);
    plugin.draw({ ...measured, scrollLeft: 25 });
    expect(rowsOf(dom)).toEqual(before);
    expect(first(nth(rowsOf(dom), 0), '.cm-sticky-text').style.transform).toBe('translateX(-25px)');
    plugin.draw({ ...measured, gutterWidth: 40 });
    expect(rowsOf(dom)[0]).not.toBe(before[0]);
  });

  test('a sliding block gives its last row a negative margin, and takes it back', () => {
    const { view, plugin, dom } = header('a.js', JS);
    const measured = plugin.measure(view);
    if (!measured) throw new Error('something to draw');
    plugin.draw({ ...measured, slide: -8 });
    expect(dom.style.height).toBe(`${2 * LINE - 8}px`);
    expect(instance(dom.lastElementChild, HTMLElement).style.marginTop).toBe('-8px');
    plugin.draw({ ...measured, slide: 0 });
    expect(instance(dom.lastElementChild, HTMLElement).style.marginTop).toBe('');
  });

  test('a header with no row to draw is empty', () => {
    const { view, plugin, dom } = header('a.js', JS);
    const measured = plugin.measure(view);
    if (!measured) throw new Error('something to draw');
    plugin.draw({ ...measured, lines: [] });
    expect(rowsOf(dom)).toEqual([]);
    expect(dom.style.height).toBe('0px');
  });

  test('is hidden again when there is nothing to show', () => {
    const { view, plugin, dom } = header('a.js', JS);
    const measured = plugin.measure(view);
    if (!measured) throw new Error('something to draw');
    plugin.draw(measured);
    plugin.draw(null);
    expect(dom.style.display).toBe('none');
    expect(plugin.shown).toBe('');
  });

  test('a long line is cut, and a line without colours is one piece', () => {
    const long = `function f() {${'x'.repeat(600)}\n  return 1;\n  return 2;\n  return 3;\n  return 4;\n  return 5;\n}`;
    const { view, plugin, dom } = header('a.js', long, { scrollTop: 60 });
    const measured = plugin.measure(view);
    if (!measured) throw new Error('something to draw');
    plugin.draw(measured);
    expect(dom.querySelector('.cm-sticky-text')?.textContent).toHaveLength(400);
  });

  test('a click on a row puts the cursor on its first character and gives the editor the focus', () => {
    const { view, plugin, dom } = header('a.js', JS);
    const measured = plugin.measure(view);
    if (!measured) throw new Error('something to draw');
    plugin.draw(measured);
    const focus = vi.spyOn(view, 'focus');
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    nth(rowsOf(dom), 1).querySelector('.cm-sticky-text')?.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    expect(view.state.selection.main.head).toBe(JS.indexOf('perimeter'));
    expect(focus).toHaveBeenCalled();
  });

  test('another button, or a click beside the rows, does nothing', () => {
    const { view, plugin, dom } = header('a.js', JS);
    const measured = plugin.measure(view);
    if (!measured) throw new Error('something to draw');
    plugin.draw(measured);
    const other = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 });
    nth(rowsOf(dom), 0).dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    const beside = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    dom.dispatchEvent(beside);
    expect(beside.defaultPrevented).toBe(false);
    expect(view.state.selection.main.head).toBe(0);
  });

  test('is measured again when the text, the language or the tree changes, and when the editor scrolls', () => {
    const { view, plugin } = header('a.js', JS);
    const schedule = vi.spyOn(plugin, 'schedule');
    plugin.shown = 'drawn';
    view.dispatch({ changes: { from: 0, insert: '// c\n' } });
    expect(plugin.shown).toBe('');
    expect(schedule).toHaveBeenCalled();
    schedule.mockClear();
    plugin.shown = 'drawn';
    view.dispatch({ effects: setLanguageName.of('JavaScript') });
    expect(plugin.shown).toBe('drawn');
    expect(schedule).not.toHaveBeenCalled();
    view.dispatch({ effects: [] });
    expect(schedule).not.toHaveBeenCalled();
    view.scrollDOM.dispatchEvent(new Event('scroll'));
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  test('is measured again when the editor is configured again', () => {
    const { view, plugin } = header('a.js', JS);
    const schedule = vi.spyOn(plugin, 'schedule');
    plugin.shown = 'drawn';
    view.dispatch({ effects: StateEffect.appendConfig.of([]) });
    expect(plugin.shown).toBe('');
    expect(schedule).toHaveBeenCalled();
  });

  test('goes with the editor: its element is taken away, and it no longer hears the scroll', () => {
    const { view, plugin, dom } = header('a.js', JS);
    const schedule = vi.spyOn(plugin, 'schedule');
    view.destroy();
    expect(dom.isConnected).toBe(false);
    view.scrollDOM.dispatchEvent(new Event('scroll'));
    expect(schedule).not.toHaveBeenCalled();
  });
});
