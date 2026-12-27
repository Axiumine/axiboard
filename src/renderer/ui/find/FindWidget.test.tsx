// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bar of the terminal, the chat and the message viewer (FindWidget and
// its FindController) against a fake engine: the options' buttons and keys,
// the count, the steps, an invalid regular expression, the history, closing.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createFindController, findCountText } from './find-controller';
import type { FindController } from './find-controller';
import type { FindEngine, FindQuery, FindStatus } from './find-engine';
import { FindWidget } from './FindWidget';
import { first } from '../../../../testing/must';

type Call = ['search', FindQuery | null] | ['step', number] | ['focus'];

function fakeEngine(seed = '') {
  const calls: Call[] = [];
  let status: FindStatus = { total: 0, active: -1 };
  let changed: ((s: FindStatus) => void) | null = null;
  const engine: FindEngine = {
    search(query) {
      calls.push(['search', query]);
      status = query ? { total: 4, active: 0 } : { total: 0, active: -1 };
      return status;
    },
    step(direction) {
      calls.push(['step', direction]);
      status = { ...status, active: (status.active + direction + status.total) % status.total };
      return status;
    },
    seed: () => seed,
    onChange(listener) {
      changed = listener;
      return () => {
        changed = null;
      };
    },
    restoreFocus() {
      calls.push(['focus']);
    },
  };
  return { engine, calls, emit: (s: FindStatus) => act(() => changed?.(s)) };
}

let controller: FindController;
let fake: ReturnType<typeof fakeEngine>;

const setup = (seed = '') => {
  fake = fakeEngine(seed);
  controller = createFindController(fake.engine);
  render(<FindWidget controller={controller} label="Find here" />);
  act(() => controller.open());
};
const field = () => screen.getByRole('textbox', { name: 'Find here' }) as HTMLInputElement;
const count = () => first(document, '.terminal-search-count').textContent;
const option = (name: string) => screen.getByRole('button', { name });
const lastSearch = () => fake.calls.filter((c) => c[0] === 'search').at(-1)?.[1];

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('FindWidget', () => {
  test('opens with the selection, counts, steps with Enter, Shift+Enter, F3 and the arrows', () => {
    setup('needle');
    expect(document.querySelector('.find-widget')).toHaveStyle({ display: 'flex' });
    expect(field().value).toBe('needle');
    expect(document.activeElement).toBe(field());
    expect(lastSearch()).toEqual({ query: 'needle', isRegex: false, matchCase: false, wholeWord: false });
    expect(count()).toBe('1 of 4');
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(count()).toBe('2 of 4');
    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(field(), { key: 'F3', shiftKey: true });
    expect(count()).toBe('4 of 4');
    fireEvent.click(option('Next Match'));
    expect(count()).toBe('1 of 4');
    fireEvent.click(option('Previous Match'));
    expect(fake.calls.filter((c) => c[0] === 'step').map((c) => c[1])).toEqual([1, -1, -1, 1, -1]);
  });

  test('Match Case, Match Whole Word and Use Regular Expression: a button and a key each', () => {
    setup();
    fireEvent.change(field(), { target: { value: 'abc' } });
    fireEvent.click(option('Match Case'));
    expect(option('Match Case')).toHaveAttribute('aria-pressed', 'true');
    expect(option('Match Case')).toHaveClass('on');
    expect(lastSearch()).toMatchObject({ matchCase: true, wholeWord: false, isRegex: false });
    fireEvent.click(option('Match Whole Word'));
    fireEvent.click(option('Use Regular Expression'));
    expect(lastSearch()).toEqual({ query: 'abc', matchCase: true, wholeWord: true, isRegex: true });
    // Alt+C / Alt+W / Alt+R off the Mac
    fireEvent.keyDown(field(), { key: 'c', code: 'KeyC', altKey: true });
    fireEvent.keyDown(field(), { key: 'w', code: 'KeyW', altKey: true });
    fireEvent.keyDown(field(), { key: 'r', code: 'KeyR', altKey: true });
    expect(lastSearch()).toEqual({ query: 'abc', matchCase: false, wholeWord: false, isRegex: false });
    expect(document.querySelectorAll('.cm-find-opt.on')).toHaveLength(0);
  });

  test('an invalid regular expression says so and does not reach the engine', () => {
    setup();
    fireEvent.click(option('Use Regular Expression'));
    fireEvent.change(field(), { target: { value: 'a[' } });
    expect(count()).toBe('Invalid');
    expect(document.querySelector('.find-widget')).toHaveClass('is-invalid');
    expect(first(document, '.terminal-search-count').getAttribute('title')).toMatch(/Invalid regular expression: \/a\[\//);
    expect(fake.calls.filter((c) => c[0] === 'search' && c[1]?.query === 'a[')).toEqual([]);
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(fake.calls.some((c) => c[0] === 'step')).toBe(false);
  });

  test('matches that change on their own update the count', () => {
    setup('x');
    fake.emit({ total: 9, active: 3 });
    expect(count()).toBe('4 of 9');
    fake.emit({ total: 1000, active: -1, limited: true });
    expect(count()).toBe('1000+ found');
  });

  test('Escape closes, takes the marks away and gives the focus back; the history keeps the query', () => {
    setup('first');
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(document.querySelector('.find-widget')).toHaveStyle({ display: 'none' });
    expect(fake.calls.slice(-2)).toEqual([['search', null], ['focus']]);
    act(() => controller.open({ seed: false }));
    fireEvent.change(field(), { target: { value: 'second' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.change(field(), { target: { value: '' } });
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(field().value).toBe('second');
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(field().value).toBe('first');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(field().value).toBe('');
  });

  test('a delay waits for the typing to pause', () => {
    vi.useFakeTimers();
    try {
      fake = fakeEngine();
      controller = createFindController(fake.engine, { delay: 100 });
      render(<FindWidget controller={controller} />);
      act(() => controller.open());
      fireEvent.change(screen.getByRole('textbox', { name: 'Find' }), { target: { value: 'ab' } });
      expect(lastSearch()).toBeUndefined();
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(lastSearch()).toMatchObject({ query: 'ab' });
    } finally {
      vi.useRealTimers();
    }
  });

  test('the count text', () => {
    const base = { shown: true, error: '', status: { total: 0, active: -1 } };
    expect(findCountText({ ...base, query: '' })).toBe('');
    expect(findCountText({ ...base, query: 'a' })).toBe('No results');
    expect(findCountText({ ...base, query: 'a', error: 'bad' })).toBe('Invalid');
    expect(findCountText({ ...base, query: 'a', status: { total: 3, active: 1 } })).toBe('2 of 3');
    expect(findCountText({ ...base, query: 'a', status: { total: 3, active: -1 } })).toBe('3 found');
    expect(findCountText({ ...base, shown: false, query: 'a', status: { total: 3, active: 1 } })).toBe('');
  });
});
