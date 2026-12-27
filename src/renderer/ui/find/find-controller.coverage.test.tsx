// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bar's controller against a fake engine: what it does while closed, with an engine that changes on its own, with
// an empty history, and when Enter arrives while the typing's search still waits.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createFindController } from './find-controller';
import type { FindEngine, FindQuery, FindStatus } from './find-engine';
import { pushHistory } from './find-history';

function fakeEngine(seed = '', withChanges = true) {
  const calls: string[] = [];
  let changed: ((status: FindStatus) => void) | null = null;
  let disposed = 0;
  const engine: FindEngine = {
    search(query: FindQuery | null) {
      calls.push(`search ${query?.query ?? 'null'}`);
      return { total: 2, active: 0 };
    },
    step(direction) {
      calls.push(`step ${direction}`);
      return { total: 2, active: 1 };
    },
    seed: () => seed,
    restoreFocus() {
      calls.push('restoreFocus');
    },
    ...(withChanges
      ? {
          onChange(listener: (status: FindStatus) => void) {
            changed = listener;
            return () => {
              disposed++;
              changed = null;
            };
          },
        }
      : {}),
  };
  return { engine, calls, emit: (status: FindStatus) => changed?.(status), disposed: () => disposed };
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('while the bar is closed', () => {
  test('typing, toggling and refreshing search nothing, and isOpen says so', () => {
    const { engine, calls } = fakeEngine();
    const controller = createFindController(engine);
    expect(controller.isOpen()).toBe(false);
    controller.setQuery('abc');
    controller.toggle('matchCase');
    controller.refresh();
    expect(calls).toEqual([]);
    expect(controller.getState()).toMatchObject({ shown: false, query: 'abc', options: { matchCase: true } });
    controller.close();
    expect(calls).toEqual([]);
  });

  test('a change the engine reports is ignored until the bar is shown with a valid query', () => {
    const fake = fakeEngine();
    const controller = createFindController(fake.engine);
    fake.emit({ total: 9, active: 2 });
    expect(controller.getState().status).toEqual({ total: 0, active: -1 });
    controller.open({ seed: false });
    fake.emit({ total: 9, active: 2 });
    expect(controller.getState().status).toEqual({ total: 0, active: -1 });
  });
});

describe('refresh', () => {
  test('searches again what is typed when the bar is shown', () => {
    const fake = fakeEngine();
    const controller = createFindController(fake.engine);
    controller.open({ seed: false });
    controller.setQuery('again');
    fake.calls.length = 0;
    controller.refresh();
    expect(fake.calls).toEqual(['search again']);
  });
});

describe('open', () => {
  test('opening an open bar without a seed searches nothing again; with a seed it searches the selection', () => {
    const fake = fakeEngine('picked');
    const controller = createFindController(fake.engine);
    controller.open({ seed: false });
    expect(controller.isOpen()).toBe(true);
    controller.setQuery('typed');
    fake.calls.length = 0;
    controller.open({ seed: false });
    expect(fake.calls).toEqual([]);
    expect(controller.getState().query).toBe('typed');
    controller.open();
    expect(fake.calls).toEqual(['search picked']);
    expect(controller.getState().query).toBe('picked');
  });

  test('reopening keeps the last query and focus moves a token each time', () => {
    const fake = fakeEngine();
    const controller = createFindController(fake.engine);
    controller.open();
    controller.setQuery('keep');
    controller.close({ focus: false });
    expect(fake.calls).toContain('search null');
    expect(fake.calls).not.toContain('restoreFocus');
    const token = controller.getState().focusToken;
    controller.open();
    expect(controller.getState()).toMatchObject({ query: 'keep', shown: true, focusToken: token + 1 });
    controller.focus();
    expect(controller.getState().focusToken).toBe(token + 2);
  });
});

describe('an engine that changes on its own', () => {
  test('its changes update the status while the query is valid, not an invalid one or an empty one', () => {
    const fake = fakeEngine();
    const controller = createFindController(fake.engine);
    controller.open();
    fake.emit({ total: 7, active: 1 });
    expect(controller.getState().status).toEqual({ total: 0, active: -1 });
    controller.setQuery('a');
    fake.emit({ total: 7, active: 1 });
    expect(controller.getState().status).toEqual({ total: 7, active: 1 });
    controller.toggle('isRegex');
    controller.setQuery('a[');
    expect(controller.getState().error).not.toBe('');
    fake.emit({ total: 5, active: 0 });
    expect(controller.getState().status).toEqual({ total: 0, active: -1 });
  });

  test('dispose stops listening, drops the subscribers and cancels a waiting search', () => {
    vi.useFakeTimers();
    const fake = fakeEngine();
    const controller = createFindController(fake.engine, { delay: 50 });
    const seen: number[] = [];
    controller.subscribe(() => seen.push(1));
    controller.open();
    controller.setQuery('later');
    controller.dispose();
    expect(fake.disposed()).toBe(1);
    seen.length = 0;
    vi.advanceTimersByTime(100);
    expect(fake.calls.filter((call) => call === 'search later')).toEqual([]);
    controller.setQuery('x');
    expect(seen).toEqual([]);
  });

  test('dispose of a controller whose engine has no onChange still stops the timer', () => {
    const fake = fakeEngine('', false);
    const controller = createFindController(fake.engine);
    controller.open();
    expect(() => controller.dispose()).not.toThrow();
  });
});

describe('stepping', () => {
  test("Enter while the typing's search waits runs it, and goes forward only from its first match", () => {
    vi.useFakeTimers();
    const fake = fakeEngine();
    const controller = createFindController(fake.engine, { delay: 100, historyKind: 'step' });
    controller.open();
    controller.setQuery('ab');
    expect(fake.calls).toEqual([]);
    controller.step(1);
    expect(fake.calls).toEqual(['search ab']);
    expect(readHistoryOf('step')).toEqual(['ab']);

    controller.setQuery('abc');
    controller.step(-1);
    expect(fake.calls.slice(-2)).toEqual(['search abc', 'step -1']);
  });

  test('a step with no query, a closed bar or an invalid query does not reach the engine', () => {
    const fake = fakeEngine();
    const controller = createFindController(fake.engine);
    controller.step(1);
    controller.open({ seed: false });
    controller.step(1);
    controller.toggle('isRegex');
    controller.setQuery('(');
    controller.step(-1);
    expect(fake.calls.some((call) => call.startsWith('step'))).toBe(false);
    controller.setQuery('x');
    controller.step(1);
    expect(fake.calls).toContain('step 1');
    expect(controller.getState().status).toEqual({ total: 2, active: 1 });
  });
});

describe('the history', () => {
  test('with nothing in it the arrows do nothing', () => {
    const fake = fakeEngine();
    const controller = createFindController(fake.engine, { historyKind: 'empty-kind' });
    controller.open({ seed: false });
    controller.setQuery('typed');
    controller.browseHistory(-1);
    expect(controller.getState().query).toBe('typed');
  });

  test('walks back through the entries and forward to an empty field', () => {
    pushHistory('walk', 'one');
    pushHistory('walk', 'two');
    const controller = createFindController(fakeEngine().engine, { historyKind: 'walk' });
    controller.open({ seed: false });
    controller.browseHistory(-1);
    expect(controller.getState().query).toBe('two');
    controller.browseHistory(-1);
    expect(controller.getState().query).toBe('one');
    controller.browseHistory(-1);
    expect(controller.getState().query).toBe('one');
    controller.browseHistory(1);
    controller.browseHistory(1);
    expect(controller.getState().query).toBe('');
  });
});

function readHistoryOf(kind: string): string[] {
  return JSON.parse(localStorage.getItem(`editorFindHistory:${kind}`) ?? '[]') as string[];
}
