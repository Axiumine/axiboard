// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat's find engine (chat-find.ts) driven on a hand-made column: the text of the folded blocks (foldSegments),
// the matches in the page and in folded blocks, the first match in sight, stepping, and a block opening for a match.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { domNodes, must } from '../../../../testing/page-doubles/cov12-dom';
import type { ChatRow } from '../../../../shared/src/chat/chat-groups';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { createChatFindEngine, foldSegments } from './chat-find';
import type { ChatFindEngine, ChatFindHost, FoldSegment } from './chat-find';
import { fieldsIn } from '../../../common/unknown-values';
import { partly } from '../../../../testing/stand-in';
import { first } from '../../../../testing/must';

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

const query = (text: string, over: Partial<{ isRegex: boolean; matchCase: boolean; wholeWord: boolean }> = {}) => ({ query: text, isRegex: false, matchCase: false, wholeWord: false, ...over });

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
  document.body.replaceChildren();
  delete win.Highlight;
  delete win.CSS;
  open.mockReset();
  focus.mockReset();
});

describe('foldSegments', () => {
  const tool = (id: string, extra: object = {}): ChatItem => ({ kind: 'tool', id, name: 'Bash', summary: 'ls', input: { command: 'ls' }, result: 'out', ...extra });

  test('a group of tool calls: heads and details of its tools and thinking, and each tool apart', () => {
    const items: ChatItem[] = [tool('t1'), { kind: 'thinking', id: 'th', text: 'pondering' }, { kind: 'user', id: 'u', text: 'ignored' }];
    const row = { kind: 'tools', id: 'g', items, tools: [], summary: '', running: false } as ChatRow;
    const map = foldSegments([row]);
    expect(map.get('g')?.map((s) => [s.text, s.open, s.target])).toEqual([
      ['Bashls', ['g'], '[data-find-head="t1"]'],
      ['$ ls\nout', ['g', 't1'], '[data-find-content="t1"]'],
      ['Thinking', ['g'], '[data-find-head="th"]'],
      ['pondering', ['g', 'th'], '[data-find-content="th"]'],
    ]);
    expect(map.get('t1')?.map((s) => s.text)).toEqual(['$ ls\nout']);
    expect(map.get('th')?.map((s) => [s.text, s.open])).toEqual([['pondering', ['th']]]);
    expect(map.has('u')).toBe(false);
  });

  test('single rows: a tool, a plan, a show_ui card, thinking, a notice; nothing for the rest', () => {
    const plan = { kind: 'tool', id: 'p', name: 'ExitPlanMode', summary: 'plan', input: { plan: '# Ship\nstep' } } as ChatItem;
    const ui = { kind: 'tool', id: 'g', name: 'mcp__axiboard__show_ui', summary: 'ui', input: { ui: 'x' }, result: 'axiboard-ui://abc' } as ChatItem;
    const rowsIn: ChatRow[] = [
      { kind: 'item', id: 't', item: tool('t') },
      { kind: 'item', id: 'p', item: plan },
      { kind: 'item', id: 'g', item: ui },
      { kind: 'item', id: 'th', item: { kind: 'thinking', id: 'th', text: 'hmm' } },
      { kind: 'item', id: 'th2', item: { kind: 'thinking', id: 'th2', text: '' } },
      { kind: 'item', id: 'n', item: { kind: 'notice', id: 'n', text: 'done', detail: 'report' } },
      { kind: 'item', id: 'n2', item: { kind: 'notice', id: 'n2', text: 'done' } },
      { kind: 'item', id: 'a', item: { kind: 'assistant', id: 'a', text: 'hello' } },
      { kind: 'time', id: 'time', label: 'Today' },
    ];
    const map = foldSegments(rowsIn);
    expect([...map.keys()]).toEqual(['t', 'p', 'th', 'n']);
    expect(map.get('t')).toEqual([{ text: '$ ls\nout', open: ['t'], target: '[data-find-content="t"]' }]);
    expect(map.get('p')?.[0]?.text).toBe('# Ship\nstep');
    expect(map.get('n')?.[0]?.text).toBe('report');
  });

  test('an id with a quote or a backslash is escaped in the selectors', () => {
    const row = { kind: 'item', id: 'q', item: { kind: 'thinking', id: 'a"b\\c', text: 'x' } } as ChatRow;
    expect(foldSegments([row]).get('a"b\\c')?.[0]?.target).toBe('[data-find-content="a\\"b\\\\c"]');
  });
});

describe('search in the page', () => {
  test('marks every match, the first in sight is current; no query or no column marks nothing', () => {
    column = rows('<p>one bug here</p>', '<p>another BUG</p>');
    const engine = makeEngine();
    expect(engine.search(query('bug'))).toEqual({ total: 2, active: 0, limited: false });
    expect(marked('chat-find')).toEqual(['bug', 'BUG']);
    expect(marked('chat-find-active')).toEqual(['bug']);
    expect(engine.search(query('nothing'))).toEqual({ total: 0, active: -1, limited: false });
    expect(highlights.has('chat-find')).toBe(false);
    expect(engine.search(null)).toEqual({ total: 0, active: -1 });
    expect(highlights.size).toBe(0);
    column = null;
    expect(engine.search(query('bug'))).toEqual({ total: 0, active: -1, limited: false });
  });

  test('an invalid regular expression finds nothing and takes the marks away', () => {
    column = rows('<p>a bug</p>');
    const engine = makeEngine();
    engine.search(query('bug'));
    expect(highlights.has('chat-find')).toBe(true);
    expect(engine.search(query('bu(', { isRegex: true }))).toEqual({ total: 0, active: -1 });
    expect(highlights.size).toBe(0);
    expect(engine.step(1)).toEqual({ total: 0, active: -1, limited: false });
  });

  test('controls, hidden text and comments are not searched, and an empty text node adds nothing', () => {
    column = rows('<p>real bug</p><button class="chat-btn">bug</button><span aria-hidden="true">bug</span><span class="chat-copy">bug</span>');
    const p = first(column, 'p');
    p.append(document.createTextNode(''), document.createComment('bug'));
    expect(makeEngine().search(query('bug')).total).toBe(1);
  });

  test('the whole-word and case options reach the search', () => {
    column = rows('<p>Bugs and a bug</p>');
    const engine = makeEngine();
    expect(engine.search(query('bug', { wholeWord: true })).total).toBe(1);
    expect(engine.search(query('bug')).total).toBe(2);
    expect(engine.search(query('bug', { matchCase: true })).total).toBe(1);
    expect(engine.search(query('B.g', { isRegex: true, matchCase: true })).total).toBe(1);
  });

  test('without the highlight registry the engine still counts', () => {
    delete win.CSS;
    column = rows('<p>bug</p>');
    const engine = makeEngine();
    expect(engine.search(query('bug')).total).toBe(1);
    expect(engine.search(null)).toEqual({ total: 0, active: -1 });
    win.CSS = { highlights };
    delete win.Highlight;
    expect(engine.search(query('bug')).total).toBe(1);
    expect(highlights.size).toBe(0);
  });

  test('a registry without the active match drops that mark when the current match is folded', () => {
    column = rows('<p>bug</p>', '<div data-find-block="b" data-find-open="false">head</div>');
    folds = new Map([['b', [{ text: 'bug', open: ['b'], target: '[data-find-content="b"]' }]]]);
    const engine = makeEngine();
    engine.search(query('bug'));
    expect(marked('chat-find-active')).toEqual(['bug']);
    engine.step(1);
    expect(marked('chat-find-active')).toEqual([]);
    expect(marked('chat-find')).toEqual(['bug']);
  });
});

describe('stepping', () => {
  test('goes round the ends in both directions', () => {
    column = rows('<p>bug</p>', '<p>bug</p>', '<p>bug</p>');
    const engine = makeEngine();
    engine.search(query('bug'));
    expect(engine.step(1).active).toBe(1);
    expect(engine.step(1).active).toBe(2);
    expect(engine.step(1).active).toBe(0);
    expect(engine.step(-1).active).toBe(2);
  });

  test('with no current match it starts from the view: the next below it, the previous above it', () => {
    column = rows('<p>bug</p>', '<p>bug</p>');
    scroller = document.createElement('div');
    const bar = scroller;
    const view = (top: number, bottom: number) => {
      bar.getBoundingClientRect = () => partly<DOMRect>({ top, bottom, height: bottom - top });
    };
    view(100, 200);
    const engine = makeEngine();
    // Nothing is in sight, so typing leaves no current match.
    expect(engine.search(query('bug'))).toEqual({ total: 2, active: -1, limited: false });
    expect(highlights.has('chat-find-active')).toBe(false);
    expect(engine.step(1).active).toBe(0);
    engine.search(query('bug'));
    expect(engine.step(-1).active).toBe(1);
    view(-300, -200);
    engine.search(query('bug'));
    expect(engine.step(-1).active).toBe(1);
    engine.search(query('bug'));
    expect(engine.step(1).active).toBe(0);
  });

  test('stepping before any search or with no matches changes nothing', () => {
    column = rows('<p>bug</p>');
    const engine = makeEngine();
    expect(engine.step(1)).toEqual({ total: 0, active: -1, limited: false });
    engine.search(query('zzz'));
    expect(engine.step(-1)).toEqual({ total: 0, active: -1, limited: false });
  });
});

describe('folded blocks', () => {
  const block = (open: boolean, inner = '') => `<div data-find-block="b" data-find-open="${open}"><button data-find-head="b">head</button>${inner}</div>`;
  const segment: FoldSegment = { text: 'a secret bug and a bug', open: ['b'], target: '[data-find-content="b"]' };
  const setOpen = (inner: string) => {
    const el = must(must(column).querySelector('[data-find-block]'));
    el.setAttribute('data-find-open', 'true');
    el.append(...domNodes(inner));
  };

  test('a match inside a folded block is counted; going to it opens the block and marks it once it shows', async () => {
    column = rows(block(false));
    folds = new Map([['b', [segment]]]);
    const engine = makeEngine();
    const seen: number[] = [];
    engine.onChange?.((status) => seen.push(status.active));
    expect(engine.search(query('bug'))).toEqual({ total: 2, active: -1, limited: false });
    expect(engine.step(1).active).toBe(0);
    expect(open).toHaveBeenCalledWith(['b']);
    setOpen('<div data-find-content="b">a secret bug and a bug</div>');
    await vi.advanceTimersByTimeAsync(100);
    expect(marked('chat-find-active')).toEqual(['bug']);
    expect(marked('chat-find')).toHaveLength(2);
    expect(seen.at(-1)).toBe(0);
    expect(engine.step(1).active).toBe(1);
    expect(marked('chat-find-active')).toEqual(['bug']);
  });

  test('the second match of a folded block opens at its own place inside it', async () => {
    column = rows(block(false));
    folds = new Map([['b', [segment]]]);
    const engine = makeEngine();
    engine.search(query('bug'));
    engine.step(-1);
    expect(open).toHaveBeenCalledWith(['b']);
    setOpen('<div data-find-content="b">a secret bug and a bug</div>');
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.step(-1).active).toBe(0);
    expect(marked('chat-find-active')).toEqual(['bug']);
    // The ordinal is cut to the matches the block shows.
    engine.search(query('bug'));
    engine.step(-1);
    await vi.advanceTimersByTimeAsync(100);
    expect(marked('chat-find-active')).toEqual(['bug']);
  });

  test('another block still folded does not take the place of the match that shows', async () => {
    column = rows(block(false), '<div data-find-block="c" data-find-open="false"><button data-find-head="c">head</button></div>');
    folds = new Map([
      ['b', [segment]],
      ['c', [{ text: 'bug elsewhere', open: ['c'], target: '[data-find-content="c"]' }]],
    ]);
    const engine = makeEngine();
    expect(engine.search(query('bug')).total).toBe(3);
    engine.step(1);
    setOpen('<div data-find-content="b">a secret bug and a bug</div>');
    await vi.advanceTimersByTimeAsync(100);
    expect(marked('chat-find-active')).toEqual(['bug']);
    expect(marked('chat-find')).toHaveLength(2);
    expect(engine.step(1).total).toBe(3);
  });

  test('a block that opened without its text yet keeps waiting; one whose text has no match gives up', async () => {
    column = rows(block(false));
    folds = new Map([['b', [segment]]]);
    const engine = makeEngine();
    engine.search(query('bug'));
    engine.step(1);
    must(column.querySelector('[data-find-block]')).setAttribute('data-find-open', 'true');
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.step(1)).toEqual({ total: 0, active: -1, limited: false });
    must(column.querySelector('[data-find-block]')).append(...domNodes('<div data-find-content="b">nothing here</div>'));
    await vi.advanceTimersByTimeAsync(100);
    expect(marked('chat-find-active')).toEqual([]);
  });

  test('a block the folds know nothing of has no hidden matches', () => {
    column = rows(block(false));
    expect(makeEngine().search(query('bug')).total).toBe(0);
  });
});
