// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat's find engine (chat-find.ts), second part: the view scrolling to the current match, the search coming back
// after new messages, the limit of matches, the selection that seeds the bar, the listeners and the clean-up.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { domNodes, must } from '../../../../testing/page-doubles/cov12-dom';
import { createChatFindEngine } from './chat-find';
import type { ChatFindEngine, ChatFindHost, FoldSegment } from './chat-find';
import { instance } from '../../../../testing/must';
import { fieldsIn } from '../../../common/unknown-values';
import { partly, unchecked } from '../../../../testing/stand-in';

class FakeHighlight {
  ranges: Range[];
  constructor(...ranges: Range[]) {
    this.ranges = ranges;
  }
  add(range: Range) {
    this.ranges.push(range);
  }
}
const highlights = new Map<string, FakeHighlight>();
const marked = (name: string) => (highlights.get(name)?.ranges ?? []).map((r) => r.toString());
const win = fieldsIn(window);
const query = (text: string) => ({ query: text, isRegex: false, matchCase: false, wholeWord: false });

let column: HTMLElement | null;
let scroller: HTMLElement | null;
let folds: Map<string, FoldSegment[]>;
let engines: ChatFindEngine[];
const open = vi.fn<(ids: string[]) => void>();
const focus = vi.fn<() => void>();
const host: ChatFindHost = { column: () => column, scroller: () => scroller, folds: () => folds, open: (ids) => open(ids), focus: () => focus() };
const makeEngine = () => {
  const engine = createChatFindEngine(host);
  engines.push(engine);
  return engine;
};
const rows = (...html: string[]) => {
  const el = document.createElement('div');
  for (const markup of html) {
    const row = document.createElement('div');
    row.className = 'row';
    row.append(...domNodes(markup));
    el.append(row);
  }
  document.body.append(el);
  return el;
};
const view = (el: HTMLElement, top: number, bottom: number) => {
  el.getBoundingClientRect = () => partly<DOMRect>({ top, bottom, height: bottom - top });
};

beforeEach(() => {
  vi.useFakeTimers();
  highlights.clear();
  Object.defineProperty(window, 'CSS', { value: { highlights }, configurable: true, writable: true });
  win.Highlight = FakeHighlight;
  engines = [];
  folds = new Map();
  scroller = null;
  column = null;
});
afterEach(() => {
  for (const engine of engines) engine.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
  document.body.replaceChildren();
  delete win.Highlight;
  delete win.CSS;
  open.mockReset();
  focus.mockReset();
});

/** Ranges that know where they are drawn: the `data-top` of their row. */
function layOutRanges() {
  Range.prototype.getBoundingClientRect = function (this: Range) {
    const node = this.startContainer;
    const row = (node instanceof Element ? node : node.parentElement)?.closest('[data-top]');
    const top = Number(row?.getAttribute('data-top') ?? 0);
    return partly<DOMRect>({ top, bottom: top + 20, height: 20 });
  };
}

describe('scrolling to the current match', () => {
  test('a match out of the view is brought to the middle of it; one in the view does not move it', () => {
    layOutRanges();
    column = rows('<p data-top="500">bug far</p>', '<p data-top="50">bug near</p>');
    scroller = document.createElement('div');
    view(scroller, 0, 300);
    const scrollBy = vi.fn();
    scroller.scrollBy = scrollBy;
    const engine = makeEngine();
    // The first match in sight is the one at 50.
    expect(engine.search(query('bug')).active).toBe(1);
    expect(scrollBy).not.toHaveBeenCalled();
    engine.step(-1);
    engine.step(1);
    expect(scrollBy).toHaveBeenCalledWith({ top: 500 - 150, behavior: 'instant' });
  });

  test('a scroller that cannot scroll, or none at all, is left alone', () => {
    layOutRanges();
    column = rows('<p data-top="900">bug</p>');
    scroller = document.createElement('div');
    view(scroller, 0, 100);
    const engine = makeEngine();
    engine.search(query('bug'));
    expect(engine.step(1).active).toBe(0);
    scroller = null;
    expect(engine.step(1).active).toBe(0);
  });

  test('a view or a range that gives no rectangle counts as laid out at 0', () => {
    column = rows('<p>bug</p>');
    scroller = document.createElement('div');
    scroller.getBoundingClientRect = () => unchecked<DOMRect>(null);
    expect(makeEngine().search(query('bug')).active).toBe(0);
  });
});

describe('new messages while the search is open', () => {
  test('the search runs again after a pause and keeps the current match in its row', async () => {
    column = rows('<p>bug one</p>', '<p>bug two</p>');
    const engine = makeEngine();
    const seen: number[] = [];
    engine.onChange?.((status) => seen.push(status.total));
    engine.search(query('bug'));
    engine.step(1);
    column.append(...domNodes('<div class="row"><p>bug three</p></div>'));
    expect(seen).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    expect(seen).toEqual([3]);
    expect(marked('chat-find-active')).toEqual(['bug']);
    expect(engine.step(1).active).toBe(2);
  });

  test('contentChanged asks for the same, once for several calls; with no search it does nothing', async () => {
    column = rows('<p>bug</p>');
    const engine = makeEngine();
    const listener = vi.fn();
    engine.onChange?.(listener);
    engine.contentChanged();
    await vi.advanceTimersByTimeAsync(200);
    expect(listener).not.toHaveBeenCalled();
    engine.search(query('bug'));
    engine.contentChanged();
    engine.contentChanged();
    await vi.advanceTimersByTimeAsync(200);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test('a row that left the page or lost its match no longer holds the current match', async () => {
    column = rows('<p>bug one</p>', '<p>bug two</p>');
    const engine = makeEngine();
    engine.search(query('bug'));
    engine.step(1);
    const second = instance(column.children[1], HTMLElement);
    must(second.querySelector('p')).textContent = 'changed';
    engine.contentChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.step(1).total).toBe(1);
    engine.search(query('bug'));
    engine.step(1);
    must(column.children[0]).remove();
    engine.contentChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(marked('chat-find')).toEqual([]);
  });

  test('a new search cancels the one waiting; the column replaced by another is watched instead', async () => {
    column = rows('<p>bug</p>');
    const first = column;
    const engine = makeEngine();
    engine.search(query('bug'));
    engine.contentChanged();
    engine.search(query('bug'));
    const listener = vi.fn();
    engine.onChange?.(listener);
    await vi.advanceTimersByTimeAsync(200);
    expect(listener).not.toHaveBeenCalled();
    column = rows('<p>bug and bug</p>');
    engine.contentChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ total: 2 }));
    first.append(document.createElement('i'));
    await vi.advanceTimersByTimeAsync(200);
    expect(listener).toHaveBeenCalledTimes(1);
    column = null;
    engine.contentChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ total: 0 }));
  });

  test('without MutationObserver the engine searches on request only', async () => {
    vi.stubGlobal('MutationObserver', undefined);
    column = rows('<p>bug</p>');
    const engine = makeEngine();
    expect(engine.search(query('bug')).total).toBe(1);
    column.append(...domNodes('<div class="row"><p>bug</p></div>'));
    await vi.advanceTimersByTimeAsync(200);
    expect(engine.step(1).total).toBe(1);
    engine.contentChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.step(1).total).toBe(2);
    expect(engine.search(null)).toEqual({ total: 0, active: -1 });
  });
});

describe('the limit of matches', () => {
  test('counting stops at the limit and says the total is a lower bound', () => {
    column = rows(`<p>${'a'.repeat(20_050)}</p>`, '<p>a</p>');
    const status = makeEngine().search(query('a'));
    expect(status).toEqual({ total: 20_000, active: 0, limited: true });
  });

  test('folded matches count within the limit too', () => {
    column = rows('<p>a</p><div data-find-block="b" data-find-open="false">h</div>');
    folds = new Map([['b', [{ text: 'a'.repeat(30_000), open: ['b'], target: '#x' }]]]);
    expect(makeEngine().search(query('a')).total).toBe(20_000);
  });
});

describe('seed', () => {
  const select = (el: Element) => {
    const selection = must(window.getSelection());
    selection.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.addRange(range);
  };

  test('the selected line of the conversation starts the bar', () => {
    column = rows('<p>one line</p>', '<p>two\nlines</p>');
    const engine = makeEngine();
    select(must(column.querySelector('p')));
    expect(engine.seed()).toBe('one line');
  });

  test('nothing for a selection of several lines, outside the column, none, or no column', () => {
    column = rows('<p>one line</p>', '<p>two\nlines</p>');
    const outside = document.createElement('p');
    outside.textContent = 'elsewhere';
    document.body.append(outside);
    const engine = makeEngine();
    select(must(column.querySelectorAll('p')[1]));
    expect(engine.seed()).toBe('');
    select(outside);
    expect(engine.seed()).toBe('');
    must(window.getSelection()).removeAllRanges();
    expect(engine.seed()).toBe('');
    select(must(column.querySelector('p')));
    column = null;
    expect(engine.seed()).toBe('');
  });
});

describe('listeners and clean-up', () => {
  test('onChange gives an unsubscribe; restoreFocus goes to the host; dispose silences and unmarks', async () => {
    column = rows('<p>bug</p>');
    const engine = makeEngine();
    const kept = vi.fn();
    const dropped = vi.fn();
    engine.onChange?.(kept);
    const unsubscribe = engine.onChange?.(dropped);
    unsubscribe?.();
    engine.search(query('bug'));
    engine.contentChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(kept).toHaveBeenCalled();
    expect(dropped).not.toHaveBeenCalled();
    engine.restoreFocus();
    expect(focus).toHaveBeenCalledOnce();
    engine.contentChanged();
    engine.dispose();
    expect(highlights.size).toBe(0);
    kept.mockClear();
    await vi.advanceTimersByTimeAsync(200);
    expect(kept).not.toHaveBeenCalled();
    engine.dispose();
  });
});
