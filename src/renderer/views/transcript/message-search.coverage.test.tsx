// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message viewer's find bar (message-search.tsx) driven through its own widget over a real DOM of
// messages: what the search skips, what it counts, where it stops, what it takes from the selection.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// A small limit, so the stop at the limit needs three matches, not twenty thousand. And one query the bar's own check of
// a pattern lets through and the search then cannot build.
vi.mock('../../../../shared/src/text-search', async (importOriginal) => {
  const actual = await importOriginal<typeof TextSearch>();
  return {
    ...actual,
    MATCH_LIMIT: 3,
    documentRegExp: (options: Parameters<typeof actual.documentRegExp>[0]) => {
      if (options.query === 'refused') throw new Error('refused');
      return actual.documentRegExp(options);
    },
  };
});

import type * as TextSearch from '../../../../shared/src/text-search';
import { fillWith, must, nth } from '../../../../testing/test-dom';
import { createMessageSearch } from './message-search';
import type { MessageSearch } from './message-search';

type Registry = Map<string, { ranges: Range[] }>;

let highlights: Registry;
let viewer: HTMLElement;
let body: HTMLElement;
let search: MessageSearch;

/** A page with the Custom Highlight API and the layout calls jsdom does not have. */
function installPage(): void {
  highlights = new Map();
  Object.defineProperty(window, 'CSS', { configurable: true, value: { highlights } });
  Object.defineProperty(window, 'Highlight', {
    configurable: true,
    value: class {
      ranges: Range[];
      constructor(...ranges: Range[]) {
        this.ranges = ranges;
      }
      add(range: Range): void {
        this.ranges.push(range);
      }
    },
  });
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 40, 10, 10);
}

/** The viewer with one message per html string, and the search over it. */
function mount(...entries: string[]): void {
  viewer = document.createElement('div');
  body = document.createElement('div');
  body.scrollBy = vi.fn();
  fillWith(body, entries.map((html) => `<div class="jsonl-entry">${html}</div>`).join(''));
  viewer.append(body);
  document.body.append(viewer);
  search = createMessageSearch(viewer, body);
}

const field = (): HTMLInputElement => must(viewer.querySelector<HTMLInputElement>('.message-search-bar input[type="text"]'));
const count = (): string => viewer.querySelector('.terminal-search-count')?.textContent ?? '';
const type = (text: string): void => {
  fireEvent.change(field(), { target: { value: text } });
  act(() => {
    vi.advanceTimersByTime(100);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  installPage();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.replaceChildren();
  window.getSelection()?.removeAllRanges();
});

describe('the message viewer find bar', () => {
  test('text of buttons, scripts and styles is not searched', () => {
    mount('needle <button>needle</button>', '<script>needle</script><style>/* needle */</style><span>needle</span>');
    act(() => search.open());
    type('needle');
    expect(count()).toBe('1 of 2');
    const matched = highlights.get('message-find')?.ranges.map((range) => range.startContainer.parentElement?.tagName);
    expect(matched).toEqual(['DIV', 'SPAN']);
    expect(highlights.get('message-find-active')?.ranges).toHaveLength(1);
  });

  test('a search without a match leaves Enter with nothing to step to', () => {
    mount('hello');
    act(() => search.open());
    type('zzz');
    expect(count()).toBe('No results');
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(count()).toBe('No results');
    expect(highlights.get('message-find-active')).toBeUndefined();
  });

  test('stops at the limit, across messages, and says so', () => {
    mount('aa aa', 'aa aa');
    act(() => search.open());
    type('aa');
    expect(count()).toBe('1 of 3+');
    expect(highlights.get('message-find')?.ranges).toHaveLength(3);
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(count()).toBe('1 of 3+');
  });

  test('the selection inside the viewer seeds the query, unless it spans lines', () => {
    mount('one needle here', 'two\nlines');
    const select = (node: Node, from: number, to: number): void => {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      const selection = must(window.getSelection());
      selection.removeAllRanges();
      selection.addRange(range);
    };
    select(must(nth(body.children, 0).firstChild), 4, 10);
    act(() => search.open());
    expect(field().value).toBe('needle');
    act(() => search.close(false));
    select(must(nth(body.children, 1).firstChild), 0, 9);
    act(() => search.open());
    expect(field().value).toBe('needle');
    expect(count()).toBe('1 of 1');
  });

  test('a selection outside the viewer is not taken, and closing hands the focus back', () => {
    mount('text');
    const outside = document.createElement('p');
    outside.textContent = 'outside';
    document.body.append(outside);
    const range = document.createRange();
    range.selectNodeContents(outside);
    must(window.getSelection()).addRange(range);
    act(() => search.open());
    expect(field().value).toBe('');
    act(() => search.close());
    expect(body.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(body);
  });

  test('an invalid pattern finds nothing; refresh searches the redrawn messages again', () => {
    mount('abc');
    act(() => search.open());
    fireEvent.click(must(viewer.querySelector<HTMLElement>('[aria-label="Use Regular Expression"]')));
    type('a(');
    expect(count()).toBe('Invalid');
    type('b');
    expect(count()).toBe('1 of 1');
    fillWith(body, '<div class="jsonl-entry">bb</div>');
    act(() => search.refresh());
    expect(count()).toBe('1 of 2');
  });

  test('a pattern the search cannot build finds nothing and takes the old marks away', () => {
    mount('refused needle');
    act(() => search.open());
    type('needle');
    expect(count()).toBe('1 of 1');
    type('refused');
    expect(count()).toBe('No results');
    expect(highlights.get('message-find')).toBeUndefined();
    expect(highlights.get('message-find-active')).toBeUndefined();
  });

  test('a match inside a collapsed tool section opens the section', () => {
    mount('<div class="jsonl-tool-head">Tool</div><div class="jsonl-tool-body" style="display:none"><span>needle</span></div>');
    act(() => search.open());
    type('needle');
    const section = must(body.querySelector<HTMLElement>('.jsonl-tool-body'));
    expect(section.style.display).toBe('');
    expect(body.querySelector('.jsonl-tool-head')).toHaveClass('expanded');
    expect(body.scrollBy).toHaveBeenCalledWith({ top: 40, behavior: 'instant' });
  });
});
