// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals' GPU budget, driven with fake addons, a fake observer and a fake timer: WebGL goes only to the terminals
// on screen, at most `max` of them (test/terminal-gpu.test.js runs the same behaviour over the bundled classic copy, which
// no coverage reads).
import { describe, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';
import { setupBudget } from '../../../testing/terminal-gpu-fakes';
import type { FakeAddon, FakeItem } from '../../../testing/terminal-gpu-fakes';
import { createGpuBudget } from './terminal-gpu';

/** The `at`th addon a terminal was given. */
const addonOf = (item: FakeItem, at: number): FakeAddon => need(item.terminal.loaded.at(at), 'addon');

describe('the budget', () => {
  test('visible terminals get WebGL up to the budget, the most recently touched first', () => {
    const { budget, active, addons, make, register, show } = setupBudget({ max: 2 });
    const a = make('a');
    const b = make('b');
    const c = make('c');
    register(a, b, c);
    expect(active()).toEqual([]);
    show(a);
    show(b);
    expect(active()).toEqual(['a', 'b']);
    show(c);
    expect(active()).toEqual(['b', 'c']);
    expect(addons.filter((addon) => addon.disposed === 1)).toHaveLength(1);
    expect(addonOf(a, 0).disposed).toBe(1);
    budget.touch('a');
    expect(active()).toEqual(['a', 'c']);
    expect(addonOf(b, 0).disposed).toBe(1);
    expect(a.terminal.loaded).toHaveLength(2);
  });

  test('a terminal out of sight gives its context back to one still on screen', () => {
    const { active, addons, make, register, show } = setupBudget({ max: 2 });
    const a = make('a');
    const b = make('b');
    const c = make('c');
    register(a, b, c);
    show(a);
    show(b);
    show(c);
    show(b, false);
    expect(addonOf(b, 0).disposed).toBe(1);
    expect(active()).toEqual(['a', 'c']);
    show(a, false);
    expect(active()).toEqual(['c']);
    expect(addons.every((addon) => addon.disposed <= 1)).toBe(true);
  });

  test('a released addon frees its WebGL context right after the dispose', () => {
    const { budget, calls, make, register, show } = setupBudget({ max: 1 });
    const a = make('a');
    const b = make('b');
    register(a, b);
    show(a);
    expect(calls).toEqual([]);
    show(b);
    expect(calls).toEqual(['find a', 'dispose a', 'free a']);
    calls.length = 0;
    show(b, false);
    expect(calls).toEqual(['find b', 'dispose b', 'free b']);
    calls.length = 0;
    budget.unregister('a');
    expect(calls).toEqual(['find a', 'dispose a', 'free a']);
    calls.length = 0;
    budget.unregister('b');
    expect(calls).toEqual([]);
  });

  test('the default options: a budget of ten, real timers and no context to free', () => {
    vi.useFakeTimers();
    try {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      let addon!: FakeAddon;
      const budget = createGpuBudget({
        makeAddon: () =>
          (addon = {
            disposed: 0,
            owner: '',
            lossHandlers: [],
            onContextLoss(h) {
              this.lossHandlers.push(h);
            },
            dispose() {
              this.disposed++;
            },
            loseContext() {},
          }),
        observe: (_element, cb) => {
          cb(true);
          return () => {};
        },
      });
      const item = { id: 'a', element: document.createElement('div'), terminal: { loadAddon() {} } };
      budget.register('a', item.terminal, item.element);
      expect(budget.active()).toEqual(['a']);
      need(addon.lossHandlers.at(0), 'handler')();
      expect(budget.active()).toEqual([]);
      vi.advanceTimersByTime(5000);
      expect(budget.active()).toEqual(['a']);
      // Unregistered while waiting to retry: the default clearTimer takes the timer away.
      need(addon.lossHandlers.at(0), 'handler')();
      expect(vi.getTimerCount()).toBe(1);
      budget.unregister('a');
      expect(vi.getTimerCount()).toBe(0);
      expect(addon.disposed).toBe(1);
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  test('a lost context is only disposed, and a failing free does not stop the release', () => {
    const calls: string[] = [];
    const warnings: unknown[][] = [];
    let lose!: () => void;
    const elements = new Map<string, (visible: boolean) => void>();
    const budget = createGpuBudget({
      max: 1,
      makeAddon: () => ({
        onContextLoss(handler: () => void) {
          lose = handler;
        },
        dispose() {
          calls.push('dispose');
        },
      }),
      observe: (element, cb) => {
        elements.set(element.id, cb);
        return () => {};
      },
      freeContext: () => {
        calls.push('find');
        return () => {
          calls.push('free');
          throw new Error('boom');
        };
      },
      setTimer: () => 1,
      warn: (...args) => warnings.push(args),
    });
    const first = document.createElement('div');
    first.id = 'first';
    budget.register('a', { loadAddon() {} }, first);
    need(elements.get('first'), 'observer')(true);
    lose();
    expect(calls).toEqual(['dispose']);

    const second = document.createElement('div');
    second.id = 'second';
    budget.register('b', { loadAddon() {} }, second);
    need(elements.get('second'), 'observer')(true);
    calls.length = 0;
    budget.unregister('b');
    expect(calls).toEqual(['find', 'dispose', 'free']);
    expect(warnings).toHaveLength(1);
    expect(warnings.at(0)?.at(0)).toBe('[terminal] freeing the WebGL context failed');
  });

  test('a failing lookup of the context is reported, and the addon is still disposed', () => {
    const warnings: unknown[][] = [];
    let disposed = 0;
    let show!: (visible: boolean) => void;
    const budget = createGpuBudget({
      max: 1,
      makeAddon: () => ({
        onContextLoss() {},
        dispose() {
          disposed++;
        },
      }),
      observe: (_element, cb) => {
        show = cb;
        return () => {};
      },
      freeContext: () => {
        throw new Error('no lookup');
      },
      warn: (...args) => warnings.push(args),
    });
    budget.register('a', { loadAddon() {} }, document.createElement('div'));
    show(true);
    budget.unregister('a');
    expect(disposed).toBe(1);
    expect(warnings.map((args) => args[0])).toEqual(['[terminal] finding the WebGL context failed']);
  });

  test('an addon that throws on dispose is reported, not thrown', () => {
    const warnings: unknown[][] = [];
    let show!: (visible: boolean) => void;
    const budget = createGpuBudget({
      max: 1,
      makeAddon: () => ({
        onContextLoss() {},
        dispose() {
          throw new Error('dispose failed');
        },
      }),
      observe: (_element, cb) => {
        show = cb;
        return () => {};
      },
      warn: (...args) => warnings.push(args),
    });
    budget.register('a', { loadAddon() {} }, document.createElement('div'));
    show(true);
    expect(() => budget.unregister('a')).not.toThrow();
    expect(warnings.map((args) => args[0])).toEqual(['[terminal] WebGL addon dispose failed']);
  });

  test('an addon that fails to load is disposed and the terminal stays on the DOM renderer, not tried again', () => {
    const warnings: unknown[][] = [];
    let disposed = 0;
    let show!: (visible: boolean) => void;
    const budget = createGpuBudget({
      max: 1,
      makeAddon: () => ({
        onContextLoss() {},
        dispose() {
          disposed += 1;
        },
      }),
      observe: (_element, cb) => {
        show = cb;
        return () => {};
      },
      warn: (...args) => warnings.push(args),
    });
    budget.register(
      'a',
      {
        loadAddon() {
          throw new Error('no WebGL');
        },
      },
      document.createElement('div'),
    );
    show(true);
    expect(disposed).toBe(1);
    expect(budget.active()).toEqual([]);
    show(false);
    show(true);
    expect(warnings).toHaveLength(1);
    expect(disposed).toBe(1);
  });

  test('a WebGL addon that cannot be made leaves the terminal on the DOM renderer', () => {
    const warnings: unknown[][] = [];
    let show!: (visible: boolean) => void;
    const budget = createGpuBudget({
      max: 2,
      makeAddon: () => {
        throw new Error('no WebGL');
      },
      observe: (_element, cb) => {
        show = cb;
        return () => {};
      },
      warn: (...args) => warnings.push(args),
    });
    budget.register('a', { loadAddon() {} }, document.createElement('div'));
    show(true);
    expect(budget.active()).toEqual([]);
    expect(warnings).toHaveLength(1);
    show(false);
    show(true);
    expect(warnings).toHaveLength(1);
  });

  test('a lost context falls back to the DOM renderer and is retried when the terminal is still on screen', () => {
    const { active, pending, make, register, show } = setupBudget({ max: 2 });
    const a = make('a');
    register(a);
    show(a);
    const first = addonOf(a, 0);
    first.loseContext();
    expect(first.disposed).toBe(1);
    expect(active()).toEqual([]);
    expect(pending()).toHaveLength(1);
    expect(need(pending().at(0), 'timer').ms).toBe(5000);
    need(pending().at(0), 'timer').fn();
    expect(active()).toEqual(['a']);
    expect(a.terminal.loaded[1]).not.toBe(first);
    addonOf(a, 1).loseContext();
    show(a, false);
    need(pending().at(0), 'timer').fn();
    expect(active()).toEqual([]);
    expect(a.terminal.loaded).toHaveLength(2);
  });

  test('a stale context loss, of an addon already replaced or of a terminal already gone, is ignored', () => {
    const { budget, active, pending, make, register, show } = setupBudget({ max: 1 });
    const a = make('a');
    const b = make('b');
    register(a, b);
    show(a);
    const old = addonOf(a, 0);
    show(b);
    old.loseContext();
    expect(pending()).toHaveLength(0);
    expect(active()).toEqual(['b']);
    const current = addonOf(b, 0);
    budget.unregister('b');
    current.loseContext();
    expect(pending()).toHaveLength(0);
  });

  test('a terminal that lost its context keeps no slot while it waits', () => {
    const { active, pending, make, register, show } = setupBudget({ max: 1 });
    const a = make('a');
    const b = make('b');
    register(a, b);
    show(a);
    addonOf(a, 0).loseContext();
    show(b);
    expect(active()).toEqual(['b']);
    need(pending().at(0), 'timer').fn();
    expect(active()).toEqual(['b']);
  });

  test('unregister disposes, stops observing, clears the retry timer and forgets late calls', () => {
    const { budget, active, watching, pending, make, register, show } = setupBudget({ max: 2 });
    const a = make('a');
    const b = make('b');
    register(a, b);
    show(a);
    show(b);
    addonOf(a, 0).loseContext();
    expect(pending()).toHaveLength(1);
    budget.unregister('a');
    expect(watching(a)).toBe(false);
    expect(pending()).toHaveLength(0);
    budget.unregister('b');
    expect(addonOf(b, 0).disposed).toBe(1);
    expect(active()).toEqual([]);
    budget.touch('a');
    budget.unregister('a');
    expect(active()).toEqual([]);
  });

  test('registering an id twice replaces the first terminal', () => {
    const { active, watching, make, register, show, budget } = setupBudget({ max: 2 });
    const first = make('a');
    const second = make('a');
    register(first);
    show(first);
    budget.register('a', second.terminal, second.element);
    expect(watching(first)).toBe(false);
    expect(addonOf(first, 0).disposed).toBe(1);
    expect(active()).toEqual([]);
    show(second);
    expect(active()).toEqual(['a']);
  });

  test('focus in a terminal touches it', () => {
    const { active, make, register, show } = setupBudget({ max: 1 });
    const a = make('a');
    const b = make('b');
    register(a, b);
    show(a);
    show(b);
    expect(active()).toEqual(['b']);
    a.element.dispatchEvent(new Event('focusin'));
    expect(active()).toEqual(['a']);
  });
});
