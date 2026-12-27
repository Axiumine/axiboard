// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The minimap beside an editor: when it shows, what it draws on its canvas (a recording stand-in, since jsdom draws
// nothing) from a made-up layout, the slider, the wheel, the clicks and the drag, and the theme.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { classHighlighter } from '@lezer/highlight';
import { syntaxHighlighting } from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { unifiedMergeView } from '@codemirror/merge';
import { setDiagnostics } from '@codemirror/lint';
import { editorRegExp, searchState, setSearchQuery } from './find';
import { MINIMAP_WIDTH } from './minimap';
import { closeEditors, context, draw, fills, findPlugin, installCanvas, open, parsed } from '../../../testing/editor/minimap-kit';
import { THEME_EVENT } from './theme';
import { nth } from '../../../testing/nth';

beforeEach(() => {
  installCanvas();
});
afterEach(() => {
  closeEditors();
  document.body.innerHTML = '';
  document.head.querySelectorAll('style.test-style').forEach((style) => style.remove());
  document.documentElement.removeAttribute('style');
  vi.restoreAllMocks();
});

const DOC = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n');

describe('where it shows', () => {
  test('is beside the scroller, and makes room for itself', () => {
    const { view, scroller } = open(DOC);
    const dom = view.dom.querySelector<HTMLElement>('.cm-minimap');
    expect(dom?.getAttribute('aria-hidden')).toBe('true');
    expect(dom?.querySelector('canvas')).not.toBeNull();
    expect(scroller.style.marginRight).toBe(`${MINIMAP_WIDTH}px`);
    draw(view);
    expect(dom?.style.display).toBe('');
    expect([dom?.style.top, dom?.style.height]).toEqual(['7px', '100px']);
  });

  test('is not drawn in an editor narrower than 420 px, which then has the room back', () => {
    const { view, scroller } = open(DOC, { width: 419 });
    const plugin = draw(view);
    expect(view.dom.querySelector<HTMLElement>('.cm-minimap')?.style.display).toBe('none');
    expect(scroller.style.marginRight).toBe('');
    expect(plugin.layout).toBeNull();
  });

  test('is drawn again, with the room, once the editor is wide enough', () => {
    const { view, scroller, layout } = open(DOC, { width: 300 });
    draw(view);
    layout.width = 420;
    const plugin = draw(view);
    expect(view.dom.querySelector<HTMLElement>('.cm-minimap')?.style.display).toBe('');
    expect(scroller.style.marginRight).toBe(`${MINIMAP_WIDTH}px`);
    expect(plugin.layout).not.toBeNull();
  });

  test('goes with the editor: its room, its element and its listeners', () => {
    const { view, scroller } = open(DOC);
    const plugin = findPlugin(view);
    const schedule = vi.spyOn(plugin, 'schedule');
    view.destroy();
    expect(view.dom.querySelector('.cm-minimap')).toBeNull();
    expect(scroller.style.marginRight).toBe('');
    scroller.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event(THEME_EVENT));
    expect(schedule).not.toHaveBeenCalled();
  });

  test('without a window the plugin neither listens nor lets go of the theme', () => {
    const { view } = open(DOC);
    const plugin = findPlugin(view);
    vi.stubGlobal('window', undefined);
    try {
      expect(() => plugin.destroy()).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the canvas', () => {
  test('is clipped by the minimap, whose left border takes one of its pixels, so it never gives a scrollbar', () => {
    const { view } = open(DOC);
    const plugin = draw(view);
    expect(getComputedStyle(plugin.dom).overflow).toBe('hidden');
  });

  test('has the size of the minimap in device pixels, set once, and cleared and scaled at each draw', () => {
    const { view } = open(DOC);
    const plugin = draw(view);
    expect([plugin.canvas.width, plugin.canvas.height]).toEqual([MINIMAP_WIDTH, 100]);
    expect([plugin.canvas.style.width, plugin.canvas.style.height]).toEqual([`${MINIMAP_WIDTH}px`, '100px']);
    plugin.canvas.style.width = '12px';
    plugin.draw(plugin.measure(view));
    expect(plugin.canvas.style.width).toBe('12px');
    expect(context.setTransform).toHaveBeenLastCalledWith(1, 0, 0, 1, 0, 0);
    expect(context.clearRect).toHaveBeenLastCalledWith(0, 0, MINIMAP_WIDTH, 100);
  });

  test("is drawn at the screen's pixel ratio, and at 1 when the browser does not say", () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const { view } = open(DOC);
    const plugin = draw(view);
    expect([plugin.canvas.width, plugin.canvas.height]).toEqual([MINIMAP_WIDTH * 2, 200]);
    expect(context.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0);
    vi.stubGlobal('devicePixelRatio', 0);
    draw(view);
    expect(plugin.canvas.width).toBe(MINIMAP_WIDTH);
    vi.unstubAllGlobals();
  });

  test("draws each line's letters as blocks, dimmed, in the text's colour", () => {
    const { view } = open('ab  cd\n\tx\n    \nlast');
    draw(view);
    const plain = fills.filter((f) => f.layer === 'plain');
    expect(plain.map((f) => f.rect)).toEqual([
      [4, 0, 2, 1.5],
      [8, 0, 2, 1.5],
      [8, 2, 1, 1.5],
      [4, 6, 4, 1.5],
    ]);
  });

  test('a long line stops at the last column, and a word that starts there is left out', () => {
    const { view } = open(`${'x'.repeat(120)}\n${' '.repeat(74)}zz tail\nab${' '.repeat(100)}end`);
    draw(view);
    const rects = fills.filter((f) => f.layer === 'plain').map((f) => f.rect);
    expect(rects).toContainEqual([4, 0, 74, 1.5]);
    expect(rects.filter((r) => r[1] === 2)).toEqual([]);
    expect(rects.filter((r) => r[1] === 4)).toEqual([[4, 4, 2, 1.5]]);
  });

  test('a line of more than twice the columns is read only as far as that', () => {
    const { view } = open(`${'x'.repeat(100)} ${'y'.repeat(200)}`);
    draw(view);
    expect(fills.filter((f) => f.layer === 'plain').map((f) => f.rect)).toEqual([[4, 0, 74, 1.5]]);
  });

  test('draws nothing of a file that has no line in its window', () => {
    const { view } = open(DOC, { height: 0, scrollHeight: 0 });
    draw(view);
    expect(fills).toEqual([]);
  });
});

describe('the colours of the code', () => {
  const style = (css: string) => {
    const el = document.createElement('style');
    el.className = 'test-style';
    el.textContent = css;
    document.head.appendChild(el);
  };

  test('each token is drawn again over the dimmed text, in the colour its class has on the page', () => {
    style('.tok-keyword { color: rgb(1, 2, 3); }');
    const { view } = open('const a = 1;', { extensions: [javascript(), syntaxHighlighting(classHighlighter)] });
    parsed(view);
    draw(view);
    const tokens = fills.filter((f) => f.layer === 'token');
    expect(tokens.find((f) => f.style === 'rgb(1, 2, 3)')?.rect).toEqual([4, 0, 5, 1.5]);
    expect(fills.at(-1)?.layer).toBe('token');
  });

  test('the colour of a class is read once, and again after a change of theme', () => {
    style('.tok-keyword { color: rgb(1, 2, 3); }');
    const { view } = open('const a = 1;\nconst b = 2;', { extensions: [javascript(), syntaxHighlighting(classHighlighter)] });
    parsed(view);
    const plugin = draw(view);
    const read = vi.spyOn(window, 'getComputedStyle');
    plugin.draw(plugin.measure(view));
    expect(read.mock.calls.filter((call) => call[0].classList.contains('cm-minimap-probe'))).toEqual([]);
    window.dispatchEvent(new Event(THEME_EVENT));
    expect(plugin.colors.size).toBe(0);
    expect(plugin.palette).toBeNull();
  });

  test('a text with no highlighting is only the dimmed pass, and a node that is not a token is skipped', () => {
    const { view } = open('const a = 1;', { extensions: [javascript()] });
    draw(view);
    expect(fills.every((f) => f.layer === 'plain')).toBe(true);
    fills.length = 0;
    const plain = open('x y');
    draw(plain.view);
    expect(fills.every((f) => f.layer === 'plain')).toBe(true);
  });

  test('a token after a tab is drawn where the tab stop puts it', () => {
    style('.tok-keyword { color: rgb(1, 2, 3); }');
    const { view } = open('\tconst a;', { extensions: [javascript(), syntaxHighlighting(classHighlighter)] });
    parsed(view);
    draw(view);
    expect(fills.find((f) => f.style === 'rgb(1, 2, 3)')?.rect).toEqual([8, 0, 5, 1.5]);
  });

  test('an empty line inside a comment draws nothing for it', () => {
    style('.tok-comment { color: rgb(9, 9, 9); }');
    const { view } = open('/* a\n\n b */', { extensions: [javascript(), syntaxHighlighting(classHighlighter)] });
    parsed(view);
    draw(view);
    expect(fills.filter((f) => f.layer === 'token' && f.rect[1] === 2)).toEqual([]);
    expect(fills.filter((f) => f.layer === 'token' && f.rect[1] === 0)).not.toEqual([]);
  });
});

describe('the marks', () => {
  const palette = (name: string, color: string) => document.documentElement.style.setProperty(name, color);

  test('selections sit under the text, one per range that is not empty and is in the window', () => {
    const doc = Array.from({ length: 100 }, (_, i) => `l${i}`).join('\n');
    const ranges = EditorState.create({ doc }).update({}).state;
    const { view } = open(doc, { extensions: [EditorState.allowMultipleSelections.of(true)], scrollHeight: 2000 });
    view.dispatch({ selection: { anchor: 0, head: 6 } });
    const state = view.state;
    expect(state.selection.ranges).toHaveLength(1);
    expect(ranges.doc.lines).toBe(100);
    draw(view);
    const selection = fills.filter((f) => f.style === 'rgba(255, 255, 255, 0.18)');
    expect(selection.map((f) => f.rect)).toEqual([[4, 0, MINIMAP_WIDTH - 4, 6]]);
    expect(fills.indexOf(nth(selection, 0))).toBe(0);
  });

  test('a cursor is no selection, and a selection past the window is not drawn', () => {
    const doc = Array.from({ length: 100 }, (_, i) => `l${i}`).join('\n');
    const { view } = open(doc, { scrollHeight: 2000 });
    view.dispatch({ selection: { anchor: 3 } });
    draw(view);
    expect(fills.filter((f) => f.style === 'rgba(255, 255, 255, 0.18)')).toEqual([]);
    view.dispatch({ selection: { anchor: doc.length - 6, head: doc.length } });
    draw(view);
    expect(fills.filter((f) => f.style === 'rgba(255, 255, 255, 0.18)')).toEqual([]);
  });

  test('find matches are marked at their column, the current one in its own colour', () => {
    const { view } = open('foo bar\nbar foo', { extensions: [searchState] });
    const regex = editorRegExp({ query: 'foo', isRegex: false, matchCase: true, wholeWord: false });
    view.dispatch({ effects: setSearchQuery.of({ regex, scope: null }), selection: { anchor: 12, head: 15 } });
    draw(view);
    const matches = fills.filter((f) => f.layer === 'solid' && f.rect[3] === 2 && f.style !== 'rgba(255, 255, 255, 0.18)');
    expect(matches.map((f) => [f.style, f.rect])).toEqual([
      ['rgba(234, 165, 73, 0.75)', [4, 0, 3, 2]],
      ['#EAA549', [8, 2, 3, 2]],
    ]);
  });

  test('a mark far to the right is kept in the minimap, and is at least two pixels wide', () => {
    const { view } = open(`${' '.repeat(100)}foo`, { extensions: [searchState] });
    const regex = editorRegExp({ query: 'foo', isRegex: false, matchCase: true, wholeWord: false });
    view.dispatch({ effects: setSearchQuery.of({ regex, scope: null }) });
    draw(view);
    expect(fills.filter((f) => f.layer === 'solid' && f.rect[3] === 2 && f.style !== 'rgba(255, 255, 255, 0.18)').map((f) => f.rect)).toEqual([[4 + 72, 0, 3, 2]]);
  });

  test('matches outside the lines drawn are left out', () => {
    const doc = Array.from({ length: 200 }, () => 'foo').join('\n');
    const { view } = open(doc, { extensions: [searchState], scrollHeight: 4000 });
    const regex = editorRegExp({ query: 'foo', isRegex: false, matchCase: true, wholeWord: false });
    view.dispatch({ effects: setSearchQuery.of({ regex, scope: null }) });
    draw(view);
    expect(fills.filter((f) => f.layer === 'solid' && f.rect[3] === 2 && f.style !== 'rgba(255, 255, 255, 0.18)')).toHaveLength(50);
  });

  test("the changes of a diff are strips on the left, in the colours of the theme's variables", () => {
    palette('--cm-minimap-added', '#111111');
    palette('--cm-minimap-changed', '#222222');
    palette('--cm-minimap-deleted', '#333333');
    const original = 'one\ntwo\nthree\nfour\nfive\nsix\n';
    const doc = 'one\nTWO\nthree\nfive\nsix\nseven\neight\n';
    const { view } = open(doc, { extensions: [unifiedMergeView({ original })] });
    draw(view);
    const strips = fills.filter((f) => f.rect[0] === 0 && f.rect[2] === 3);
    expect(strips.map((f) => [f.style, f.rect])).toEqual([
      ['#222222', [0, 2, 3, 2]],
      ['#333333', [0, 6, 3, 2]],
      ['#111111', [0, 10, 3, 4]],
    ]);
  });

  test('a change outside the lines drawn is left out', () => {
    const lines = Array.from({ length: 200 }, (_, i) => `l${i}`);
    const doc = lines.map((l, i) => (i === 150 ? 'changed' : l)).join('\n');
    const { view } = open(doc, { extensions: [unifiedMergeView({ original: lines.join('\n') })], scrollHeight: 4000 });
    draw(view);
    expect(fills.filter((f) => f.rect[0] === 0 && f.rect[2] === 3)).toEqual([]);
  });

  test('errors and warnings are strips on the right, at least a line tall', () => {
    const { view } = open('one\ntwo\nthree\nfour');
    view.dispatch(
      setDiagnostics(view.state, [
        { from: 0, to: 3, severity: 'error', message: 'e' },
        { from: 4, to: 12, severity: 'warning', message: 'w' },
      ]),
    );
    draw(view);
    const strips = fills.filter((f) => f.rect[0] === MINIMAP_WIDTH - 4);
    expect(strips.map((f) => [f.style, f.rect])).toEqual([
      ['#ff5555', [MINIMAP_WIDTH - 4, 0, 3, 2]],
      ['#f1fa8c', [MINIMAP_WIDTH - 4, 2, 3, 4]],
    ]);
  });

  test('a diagnostic outside the lines drawn is left out', () => {
    const doc = Array.from({ length: 200 }, (_, i) => `l${i}`).join('\n');
    const { view } = open(doc, { scrollHeight: 4000 });
    view.dispatch(setDiagnostics(view.state, [{ from: doc.length - 2, to: doc.length, severity: 'error', message: 'e' }]));
    draw(view);
    expect(fills.filter((f) => f.rect[0] === MINIMAP_WIDTH - 4)).toEqual([]);
  });

  test('the slider is where the layout puts it', () => {
    const { view } = open(DOC, { height: 100, scrollHeight: 1000 });
    const plugin = draw(view);
    expect([plugin.slider.style.top, plugin.slider.style.height]).toEqual([`${plugin.layout?.sliderTop}px`, `${plugin.layout?.sliderHeight}px`]);
    expect(plugin.layout?.sliderHeight).toBeGreaterThanOrEqual(4);
  });
});

describe('when it is measured again', () => {
  test('after a change to the text, the selection, the focus, a state effect or the scroll; not after nothing', () => {
    const { view, scroller } = open(DOC);
    const plugin = findPlugin(view);
    const schedule = vi.spyOn(plugin, 'schedule');
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    expect(schedule).toHaveBeenCalledTimes(1);
    view.dispatch({ selection: { anchor: 2 } });
    expect(schedule).toHaveBeenCalledTimes(2);
    view.dispatch({ effects: EditorView.scrollIntoView(0) });
    expect(schedule).toHaveBeenCalledTimes(3);
    schedule.mockClear();
    view.dispatch({});
    expect(schedule).not.toHaveBeenCalled();
    scroller.dispatchEvent(new Event('scroll'));
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  test('the editor measures and draws it by itself', async () => {
    const { view } = open(DOC);
    const dom = view.dom.querySelector<HTMLElement>('.cm-minimap');
    findPlugin(view).schedule();
    await vi.waitFor(() => expect(dom?.style.top).toBe('7px'));
  });
});
