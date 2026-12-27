// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bar over rendered text (a Markdown or JSON preview): the text nodes it reads, the marks it puts with the
// CSS Custom Highlight API, the way it scrolls to a match, and what it cannot do (replace, go to line, save).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noRects } from '../../../testing/editor/rects';
import { createPreviewFind, domTarget } from './find';
import { areaOf, count, part, press, type } from '../../../testing/editor/find-kit';
import { instance } from '../../../testing/must';
import { nth } from '../../../testing/nth';
import { partly } from '../../../testing/stand-in';

/** Stand-ins for the page's highlights: what is set under each name, and the ranges of each. */
const highlights = new Map<string, { ranges: Range[] }>();
class FakeHighlight {
  ranges: Range[];
  constructor(...ranges: Range[]) {
    this.ranges = ranges;
  }
}

let host: HTMLElement;
let root: HTMLElement;

beforeEach(() => {
  highlights.clear();
  vi.stubGlobal('CSS', { highlights });
  vi.stubGlobal('Highlight', FakeHighlight);
  host = document.createElement('div');
  root = document.createElement('div');
  root.tabIndex = 0;
  root.innerHTML = '<h1>Title foo</h1><p>One <b>fo</b>o two</p><script>foo()</script><style>.foo {}</style><button>foo button</button><p>last Foo</p>';
  host.appendChild(root);
  document.body.appendChild(host);
  root.scrollBy = vi.fn();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  Range.prototype.getClientRects = () => noRects();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  window.getSelection()?.removeAllRanges();
});

const find = () => areaOf(host, '.cm-find-input');

describe('what it reads and marks', () => {
  test('finds the matches in the text of the page, across its elements, leaving out scripts, styles and buttons (case ignored)', () => {
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo');
    expect(count(host)).toBe('1 of 3');
    const marked = highlights.get('editor-preview-find')?.ranges.map((range) => range.toString());
    expect(marked).toEqual(['foo', 'foo', 'Foo']);
  });

  test('a match that spans two elements is one range', () => {
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo two');
    expect(count(host)).toBe('1 of 1');
    expect(highlights.get('editor-preview-find')?.ranges.map((range) => range.toString())).toEqual(['foo two']);
  });

  test('a JSON reader that draws only a page of its items says so after the count, wherever the count is shown', () => {
    root.insertAdjacentHTML('beforeend', '<div class="json-reader-row json-reader-more"><button type="button">Show 500 more (900 left)</button></div>');
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    expect(count(host)).toBe('');
    type(find(), 'foo');
    expect(count(host)).toBe('1 of 3 in the items shown');
    part(host, '.terminal-search-next').click();
    expect(count(host)).toBe('2 of 3 in the items shown');
    type(find(), 'nothing like it');
    expect(count(host)).toBe('No results in the items shown');
    part(host, '[data-opt="isRegex"]').click();
    type(find(), '(');
    expect(count(host)).toBe('Invalid');
    type(find(), '');
    expect(count(host)).toBe('');
    part(host, '[data-opt="isRegex"]').click();
    root.querySelector('.json-reader-more')?.remove();
    preview.refresh();
    type(find(), 'foo');
    expect(count(host)).toBe('1 of 3');
  });

  test('goes to a match: marks it as the active one and scrolls it to the middle of the page', () => {
    const preview = createPreviewFind(host, root);
    root.getBoundingClientRect = () => new DOMRect(0, 100, 400, 200);
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 300, 10, 10);
    preview.open({ seed: false, reveal: false });
    type(find(), 'foo');
    expect(highlights.has('editor-preview-find-active')).toBe(true);
    expect(root.scrollBy).toHaveBeenCalledWith({ top: 300 - 100 - 100, behavior: 'instant' });
    part(host, '.terminal-search-next').click();
    expect(count(host)).toBe('2 of 3');
    expect(highlights.get('editor-preview-find-active')?.ranges).toHaveLength(1);
    expect(highlights.get('editor-preview-find-active')?.ranges[0]).toBe(highlights.get('editor-preview-find')?.ranges[1]);
  });

  test('closing takes the marks away, and an empty query leaves none', () => {
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo');
    type(find(), '');
    expect(highlights.has('editor-preview-find')).toBe(false);
    type(find(), 'foo');
    expect(highlights.has('editor-preview-find')).toBe(true);
    preview.close();
    expect(highlights.has('editor-preview-find')).toBe(false);
    expect(highlights.has('editor-preview-find-active')).toBe(false);
  });

  test('clear takes the marks away without closing the bar', () => {
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo');
    preview.clear();
    expect(highlights.size).toBe(0);
    expect(preview.isOpen()).toBe(true);
  });

  test('searches again when the page was drawn again', () => {
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo');
    root.innerHTML = '<p>foo foo foo foo foo</p>';
    preview.refresh();
    expect(count(host)).toContain('5');
  });

  test('the matches are counted without marks where the page has no custom highlights', () => {
    vi.stubGlobal('Highlight', undefined);
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo');
    expect(count(host)).toBe('1 of 3');
    expect(highlights.size).toBe(0);
  });

  test('a page without the highlights API at all still searches, and clears nothing', () => {
    vi.stubGlobal('CSS', {});
    vi.stubGlobal('Highlight', undefined);
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo');
    expect(() => preview.close()).not.toThrow();
  });

  test('a page with no CSS object at all still searches', () => {
    vi.stubGlobal('CSS', undefined);
    vi.stubGlobal('Highlight', undefined);
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo');
    expect(count(host)).toBe('1 of 3');
    expect(() => preview.close()).not.toThrow();
  });

  test('the matches of a query that is not valid are none', () => {
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    part(host, '.cm-find-opt[data-opt="isRegex"]').click();
    type(find(), '(');
    expect(count(host)).toBe('Invalid');
    expect(highlights.has('editor-preview-find')).toBe(false);
  });
});

describe('seeding from the page', () => {
  const select = (node: Node, from: number, to: number) => {
    const range = document.createRange();
    range.setStart(node, from);
    range.setEnd(node, to);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  test('a selection in the page is what the bar searches for', () => {
    const preview = createPreviewFind(host, root);
    const text = instance(root.querySelector('h1')?.firstChild, Text);
    select(text, 0, 5);
    preview.open();
    expect(find().value).toBe('Title');
  });

  test('a selection that has a line break, one outside the page, or none, seeds nothing', () => {
    const preview = createPreviewFind(host, root);
    const outside = document.createElement('p');
    outside.textContent = 'elsewhere';
    document.body.appendChild(outside);
    select(instance(outside.firstChild, Text), 0, 4);
    preview.open();
    expect(find().value).toBe('');
    window.getSelection()?.removeAllRanges();
    preview.open();
    expect(find().value).toBe('');
    vi.spyOn(window, 'getSelection').mockReturnValue(partly<Selection>({ rangeCount: 1, anchorNode: root.firstChild, toString: () => 'two\nlines' }));
    preview.open();
    expect(find().value).toBe('');
  });
});

describe('the target of a page', () => {
  test('has no text of its own to replace in: no text, nothing to replace, nothing to select, no line to go to', () => {
    const target = domTarget(root);
    expect(target.canReplace()).toBe(false);
    expect(target.text()).toBe('');
    expect(target.textOf({ from: 0, to: 3 })).toBe('');
    // These do nothing, and say nothing: the page is left as it was.
    const before = root.innerHTML;
    target.replace({ from: 0, to: 1, insert: 'x' }, 'input.replace');
    target.selectAll([{ from: 0, to: 1 }], 0);
    target.gotoLine();
    target.save();
    expect(root.innerHTML).toBe(before);
    expect(target.large()).toBe(false);
    expect(target.scopeFromSelection()).toBeNull();
    expect(target.selection()).toEqual({ from: 0, to: 0 });
    expect(target.activeIndex([])).toBe(-1);
    expect(root.textContent).toContain('Title foo');
  });

  test('the selection is the active match, or nothing before one is', () => {
    const target = domTarget(root);
    target.setQuery(/foo/gim);
    expect(target.matches()).toHaveLength(3);
    expect(target.selection()).toEqual({ from: 0, to: 0 });
    const second = nth(target.matches(), 1);
    target.reveal(second);
    expect(target.selection()).toBe(second);
    expect(target.activeIndex(target.matches())).toBe(1);
  });
});

describe('what a preview cannot do', () => {
  test('replace asks for the source; the options that need an editor are not there', () => {
    const asked = vi.fn();
    const preview = createPreviewFind(host, root, { onReplaceInSource: asked });
    preview.open();
    part(host, '.cm-find-toggle').click();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(part(host, '.cm-find-in-selection').style.display).toBe('none');
    expect(press(find(), { code: 'KeyL', altKey: true, key: 'x' }).defaultPrevented).toBe(false);
    expect(press(find(), { code: 'KeyP', altKey: true, key: 'x' }).defaultPrevented).toBe(false);
  });

  test('without a place to send it, the toggle is hidden', () => {
    const preview = createPreviewFind(host, root);
    preview.open();
    expect(part(host, '.cm-find-toggle').style.display).toBe('none');
  });

  test('go to line, save, replace and select all matches do nothing, and their keys are still taken', () => {
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo');
    expect(press(find(), { key: 'g', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(press(find(), { key: 's', ctrlKey: true }).defaultPrevented).toBe(true);
    press(find(), { key: 'Enter', altKey: true });
    expect(count(host)).toBe('1 of 3');
    expect(host.querySelector('input[aria-label="Go to line"]')).toBeNull();
  });

  test('closing gives the page the focus without scrolling it', () => {
    const preview = createPreviewFind(host, root);
    const focus = vi.spyOn(root, 'focus');
    preview.open({ seed: false });
    preview.close();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  test("the editor's large-document delay does not apply: every query is searched at once", () => {
    vi.useFakeTimers();
    const preview = createPreviewFind(host, root);
    preview.open({ seed: false });
    type(find(), 'foo');
    expect(count(host)).toBe('1 of 3');
    vi.useRealTimers();
  });
});
