// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Find in a terminal: the engine over a fake SearchAddon (its options, its incremental search, its count) and the bar
// mounted in a terminal's container.
import { act, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { need } from '../../../testing/need-value';
import { createTerminalFindEngine, mountTerminalFind } from './terminal-find';
import type { SearchDecorations } from './terminal-find';
import type { FindQuery, FindStatus } from '../ui/find/find-engine';

type Results = { resultIndex: number; resultCount: number };

/** A SearchAddon that records its calls and lets a test send results. */
function fakeAddon(withResults = true) {
  const calls: [string, ...unknown[]][] = [];
  let send: ((results: Results) => void) | null = null;
  let disposed = 0;
  const addon = {
    findNext: (...args: unknown[]) => {
      calls.push(['findNext', ...args]);
      return true;
    },
    findPrevious: (...args: unknown[]) => {
      calls.push(['findPrevious', ...args]);
      return true;
    },
    clearDecorations: () => {
      calls.push(['clear']);
    },
    ...(withResults
      ? {
          onDidChangeResults: (listener: (results: Results) => void) => {
            send = listener;
            return {
              dispose: () => {
                disposed++;
              },
            };
          },
        }
      : {}),
  };
  return { addon, calls, send: (results: Results) => send?.(results), disposed: () => disposed };
}

const DECORATIONS: SearchDecorations = { matchBackground: '#111', matchOverviewRuler: '#111', activeMatchColorOverviewRuler: '#111' };
const query = (patch: Partial<FindQuery> = {}): FindQuery => ({ query: 'abc', isRegex: false, matchCase: false, wholeWord: false, ...patch });

function fakeTerminal(selection = '') {
  const focused: number[] = [];
  return {
    terminal: {
      getSelection: () => selection,
      focus: () => {
        focused.push(1);
      },
    },
    focused,
  };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('createTerminalFindEngine', () => {
  test("a search is incremental, with the bar's options and the decorations", () => {
    const { addon, calls } = fakeAddon();
    const engine = createTerminalFindEngine(fakeTerminal().terminal, addon, () => DECORATIONS);
    expect(engine.search(query({ isRegex: true, matchCase: true, wholeWord: true }))).toEqual({ total: 0, active: -1 });
    expect(calls).toEqual([['findNext', 'abc', { regex: true, caseSensitive: true, wholeWord: true, decorations: DECORATIONS, incremental: true }]]);
  });

  test('a change of option clears the marks first; the same options and the first search do not', () => {
    const { addon, calls } = fakeAddon();
    const engine = createTerminalFindEngine(fakeTerminal().terminal, addon, () => DECORATIONS);
    engine.search(query());
    engine.search(query({ query: 'abcd' }));
    expect(calls.map((call) => call[0])).toEqual(['findNext', 'findNext']);
    for (const patch of [{ isRegex: true }, { matchCase: true }, { wholeWord: true }]) {
      calls.length = 0;
      engine.search(query());
      calls.length = 0;
      engine.search(query(patch));
      expect(calls.map((call) => call[0])).toEqual(['clear', 'findNext']);
    }
  });

  test('a null query takes the marks away and answers no matches', () => {
    const { addon, calls } = fakeAddon();
    const engine = createTerminalFindEngine(fakeTerminal().terminal, addon, () => DECORATIONS);
    expect(engine.search(null)).toEqual({ total: 0, active: -1 });
    expect(calls).toEqual([['clear']]);
  });

  test("a step goes next or previous with the query's options, and does nothing without a query", () => {
    const { addon, calls } = fakeAddon();
    const engine = createTerminalFindEngine(fakeTerminal().terminal, addon, () => DECORATIONS);
    expect(engine.step(1)).toEqual({ total: 0, active: -1 });
    expect(calls).toEqual([]);
    engine.search(query({ matchCase: true }));
    calls.length = 0;
    engine.step(1);
    engine.step(-1);
    const options = { regex: false, caseSensitive: true, wholeWord: false, decorations: DECORATIONS };
    expect(calls).toEqual([
      ['findNext', 'abc', options],
      ['findPrevious', 'abc', options],
    ]);
    engine.search(null);
    calls.length = 0;
    engine.step(-1);
    expect(calls).toEqual([]);
  });

  test('the seed is the selection on one line, and empty for several lines', () => {
    const { addon } = fakeAddon();
    expect(createTerminalFindEngine(fakeTerminal('one line').terminal, addon, () => DECORATIONS).seed()).toBe('one line');
    expect(createTerminalFindEngine(fakeTerminal('two\nlines').terminal, addon, () => DECORATIONS).seed()).toBe('');
  });

  test('restoreFocus gives the focus back to the terminal', () => {
    const { addon } = fakeAddon();
    const { terminal, focused } = fakeTerminal();
    createTerminalFindEngine(terminal, addon, () => DECORATIONS).restoreFocus();
    expect(focused).toEqual([1]);
  });

  test("the add-on's results reach the listeners once a query is set, with the limit flag", () => {
    const fake = fakeAddon();
    const engine = createTerminalFindEngine(fakeTerminal().terminal, fake.addon, () => DECORATIONS);
    const seen: FindStatus[] = [];
    const stop = engine.onChange?.((status) => seen.push(status));
    fake.send({ resultIndex: 0, resultCount: 3 });
    expect(seen).toEqual([]);
    engine.search(query());
    fake.send({ resultIndex: 1, resultCount: 3 });
    fake.send({ resultIndex: -1, resultCount: 1000 });
    expect(seen).toEqual([
      { total: 3, active: 1, limited: false },
      { total: 1000, active: -1, limited: true },
    ]);
    stop?.();
    fake.send({ resultIndex: 0, resultCount: 1 });
    expect(seen).toHaveLength(2);
  });

  test("dispose stops the add-on's listener and forgets the listeners", () => {
    const fake = fakeAddon();
    const engine = createTerminalFindEngine(fakeTerminal().terminal, fake.addon, () => DECORATIONS);
    const seen: FindStatus[] = [];
    engine.onChange?.((status) => seen.push(status));
    engine.search(query());
    engine.dispose();
    expect(fake.disposed()).toBe(1);
    fake.send({ resultIndex: 0, resultCount: 2 });
    expect(seen).toEqual([]);
  });

  test('an add-on without results events still works, and dispose does not fail', () => {
    const fake = fakeAddon(false);
    const engine = createTerminalFindEngine(fakeTerminal().terminal, fake.addon, () => DECORATIONS);
    engine.search(query());
    expect(() => engine.dispose()).not.toThrow();
  });
});

describe('mountTerminalFind', () => {
  test('puts a find bar in the container, driven through the controller, and removes it on dispose', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const fake = fakeAddon();
    const { terminal, focused } = fakeTerminal('seed');
    const find = mountTerminalFind(container, terminal, fake.addon, () => DECORATIONS);
    const host = need(container.querySelector('.terminal-find-host'), 'find host');
    expect(host.querySelector('.find-widget')).toHaveStyle({ display: 'none' });
    expect(screen.getByRole('textbox', { name: 'Find in terminal', hidden: true })).toBeInTheDocument();

    act(() => find.controller.open());
    expect(host.querySelector('.find-widget')).toHaveStyle({ display: 'flex' });
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Find in terminal' }).value).toBe('seed');
    expect(fake.calls[0]?.[0]).toBe('findNext');

    act(() => find.controller.close());
    expect(focused).toEqual([1]);
    find.dispose();
    expect(fake.disposed()).toBe(1);
    expect(container.querySelector('.terminal-find-host')).toBeNull();
  });
});
