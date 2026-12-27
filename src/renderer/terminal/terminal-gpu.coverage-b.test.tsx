// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals' GPU budget, second part: terminals that change id or are held back, the lookup of a WebGL context to
// free, and the page's own budget.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';
import { setupBudget } from '../../../testing/terminal-gpu-fakes';
import { findWebglContextLoser, installTerminalGpu, pageGpu, setPageGpu } from './terminal-gpu';
import type { GpuBudget } from './terminal-gpu';
import { must } from '../../../testing/must';

/** The test's window, kept: some tests stub the global away. */
const win: object = window;

describe('re-keys and holds', () => {
  test('a focus that arrives after the terminal was unregistered touches nothing', () => {
    const { budget, active, make, register, show } = setupBudget({ max: 1 });
    const a = make('a');
    const b = make('b');
    let focus!: () => void;
    const add = a.element.addEventListener.bind(a.element);
    Object.defineProperty(a.element, 'addEventListener', {
      value: (type: string, listener: () => void) => {
        focus = listener;
        add(type, listener);
      },
    });
    register(a, b);
    show(a);
    show(b);
    budget.unregister('a');
    focus();
    expect(active()).toEqual(['b']);
  });

  test("a terminal whose session changes id stays the budget's and goes with its session", () => {
    const { budget, active, calls, watching, make, register, show } = setupBudget({ max: 1 });
    const a = make('temp');
    const b = make('b');
    register(a, b);
    show(a);
    budget.rekey('temp', 'real');
    expect(active()).toEqual(['real']);
    show(b);
    expect(active()).toEqual(['b']);
    budget.touch('real');
    expect(active()).toEqual(['real']);
    show(b, false);
    calls.length = 0;
    budget.unregister('real', a.terminal);
    expect(calls).toEqual(['find temp', 'dispose temp', 'free temp']);
    expect(watching(a)).toBe(false);
    expect(active()).toEqual([]);
  });

  test('a re-key the budget missed: the terminal is found by itself, and never another one', () => {
    const { budget, active, watching, make, register, show } = setupBudget({ max: 2 });
    const a = make('temp');
    register(a);
    show(a);
    budget.unregister('real', a.terminal);
    expect(active()).toEqual([]);
    expect(watching(a)).toBe(false);
    const b = make('b');
    const c = make('c');
    register(b, c);
    show(b);
    show(c);
    budget.unregister('b', c.terminal);
    expect(active()).toEqual(['b']);
  });

  test('the old id used again after a re-key is another terminal, and a re-key onto an id in use changes nothing', () => {
    const { budget, active, make, register, show } = setupBudget({ max: 3 });
    const first = make('old');
    register(first);
    show(first);
    budget.rekey('old', 'new');
    const second = make('old');
    register(second);
    show(second);
    expect(active()).toEqual(['new', 'old']);
    budget.unregister('old', second.terminal);
    expect(active()).toEqual(['new']);
    const third = make('third');
    register(third);
    show(third);
    budget.rekey('third', 'new');
    budget.rekey('missing', 'other');
    budget.rekey('new', 'new');
    expect(active()).toEqual(['new', 'third']);
  });

  test('a terminal held back gives its context to one that draws, and gets it back when let go', () => {
    const { budget, active, calls, make, register, show } = setupBudget({ max: 1 });
    const a = make('a');
    const b = make('b');
    register(a, b);
    show(a);
    show(b);
    expect(active()).toEqual(['b']);
    calls.length = 0;
    budget.hold('b', true, b.terminal);
    expect(calls).toEqual(['find b', 'dispose b', 'free b']);
    expect(active()).toEqual(['a']);
    budget.hold('b', true, b.terminal);
    budget.touch('b');
    expect(active()).toEqual(['a']);
    budget.hold('b', false, b.terminal);
    expect(active()).toEqual(['b']);
    budget.rekey('b', 'b2');
    budget.hold('b', true, b.terminal);
    expect(active()).toEqual(['a']);
    budget.hold('gone', true);
    expect(active()).toEqual(['a']);
  });
});

describe('findWebglContextLoser', () => {
  function canvasOf(className: string, getContext: () => unknown): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.className = className;
    Object.defineProperty(canvas, 'getContext', { value: getContext });
    return canvas;
  }
  function terminalWith(...canvases: HTMLCanvasElement[]): HTMLElement {
    const element = document.createElement('div');
    const screen = document.createElement('div');
    screen.className = 'xterm-screen';
    screen.append(...canvases);
    element.append(screen);
    return element;
  }

  test('finds the WebGL canvas, leaves a layer canvas alone and returns the function that loses the context', () => {
    const asked: string[] = [];
    const lost: number[] = [];
    const layer = canvasOf('xterm-link-layer', () => {
      asked.push('layer');
      return null;
    });
    const webgl = canvasOf('', () => {
      asked.push('webgl');
      return { getExtension: () => ({ loseContext: () => lost.push(1) }) };
    });
    const free = need(findWebglContextLoser(terminalWith(layer, webgl)), 'function that loses the context');
    expect(asked).toEqual(['webgl']);
    free();
    expect(lost).toEqual([1]);
  });

  test('gives null for no canvas, no context, no extension, or a lookup that throws', () => {
    expect(findWebglContextLoser(terminalWith())).toBeNull();
    expect(findWebglContextLoser(terminalWith(canvasOf('', () => null)))).toBeNull();
    expect(findWebglContextLoser(terminalWith(canvasOf('', () => ({ getExtension: () => null }))))).toBeNull();
    expect(
      findWebglContextLoser(
        terminalWith(
          canvasOf('', () => {
            throw new Error('detached');
          }),
        ),
      ),
    ).toBeNull();
  });
});

describe('the page budget', () => {
  const real = globalThis.IntersectionObserver;
  afterEach(() => {
    setPageGpu(undefined);
    vi.unstubAllGlobals();
    Reflect.deleteProperty(win, 'api');
    Reflect.deleteProperty(win, 'WebglAddon');
    globalThis.IntersectionObserver = real;
  });
  beforeEach(() => {
    setPageGpu(undefined);
  });

  test('exists only where the browser has an IntersectionObserver', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    expect(pageGpu()).toBeUndefined();
    installTerminalGpu();
  });

  test("is made once, over the page's observer and WebGL addon, and can be replaced", () => {
    const observers: { cb: (records: { isIntersecting: boolean }[]) => void; observed: Element[]; disconnected: boolean }[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        cb: (records: { isIntersecting: boolean }[]) => void;
        observed: Element[] = [];
        disconnected = false;
        constructor(cb: (records: { isIntersecting: boolean }[]) => void) {
          this.cb = cb;
          observers.push(this);
        }
        observe(element: Element) {
          this.observed.push(element);
        }
        disconnect() {
          this.disconnected = true;
        }
      },
    );
    const made: unknown[] = [];
    Reflect.set(win, 'WebglAddon', {
      WebglAddon: class {
        constructor() {
          made.push(this);
        }
        onContextLoss() {}
        dispose() {}
      },
    });
    const budget = must(pageGpu());
    expect(pageGpu()).toBe(budget);
    const element = document.createElement('div');
    budget.register('a', { loadAddon() {} }, element);
    expect(need(observers.at(0), 'observer').observed).toEqual([element]);
    need(observers.at(0), 'observer').cb([]);
    expect(budget.active()).toEqual([]);
    need(observers.at(0), 'observer').cb([{ isIntersecting: false }, { isIntersecting: true }]);
    expect(budget.active()).toEqual(['a']);
    expect(made).toHaveLength(1);
    budget.unregister('a');
    expect(need(observers.at(0), 'observer').disconnected).toBe(true);
    const other: GpuBudget = { register() {}, unregister() {}, touch() {}, rekey() {}, hold() {}, active: () => [] };
    setPageGpu(other);
    expect(pageGpu()).toBe(other);
  });

  test("installTerminalGpu follows the sessions' re-keys", () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    const listeners: Record<string, (oldId: unknown, newId: unknown) => void> = {};
    Reflect.set(win, 'api', {
      onSessionDetected: (fn: (oldId: unknown, newId: unknown) => void) => {
        listeners.detected = fn;
      },
      onSessionForked: (fn: (oldId: unknown, newId: unknown) => void) => {
        listeners.forked = fn;
      },
    });
    const rekeys: string[] = [];
    setPageGpu({ register() {}, unregister() {}, touch() {}, hold() {}, active: () => [], rekey: (a, b) => rekeys.push(`${a}>${b}`) });
    installTerminalGpu();
    need(listeners.detected, 'listener')('temp', 'real');
    need(listeners.forked, 'listener')('real', 'fork');
    expect(rekeys).toEqual(['temp>real', 'real>fork']);
  });

  test("installTerminalGpu without the page's api subscribes to nothing", () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    Reflect.deleteProperty(win, 'api');
    expect(() => installTerminalGpu()).not.toThrow();
    Reflect.set(win, 'api', {});
    expect(() => installTerminalGpu()).not.toThrow();
  });
});
