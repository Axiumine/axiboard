// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals' GPU budget (public/terminal-gpu.js): WebGL goes only to the
// terminals on screen, at most `max` of them. Loaded in a vm context without
// IntersectionObserver or WebglAddon, as the page's other plain scripts are,
// then driven with fake addons, a fake observe and a fake timer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { load, SOURCE, setup } = require('./helpers/terminal-gpu-world');

test('the page object exists only where its browser parts do', () => {
  assert.equal(load().window.terminalGpu, undefined);
  const context = vm.createContext({
    window: {},
    console,
    setTimeout,
    clearTimeout,
    IntersectionObserver: class {
      observe() {}
      disconnect() {}
    },
    WebglAddon: { WebglAddon: class {} },
  });
  vm.runInContext(SOURCE, context);
  assert.equal(typeof context.window.terminalGpu.register, 'function');
});

test('visible terminals get WebGL up to the budget, most recent first', () => {
  const { budget, active, addons, make, show } = setup({ max: 2 });
  const [a, b, c] = ['a', 'b', 'c'].map(make);
  for (const item of [a, b, c]) budget.register(item.id, item.terminal, item.element);
  assert.deepEqual(active(), [], 'nothing is on screen yet');
  show(a);
  show(b);
  assert.deepEqual(active().sort(), ['a', 'b']);
  show(c);
  // Eviction follows the touch order: a, touched least recently, gives its addon back.
  assert.deepEqual(active().sort(), ['b', 'c']);
  assert.equal(addons.filter((addon) => addon.disposed === 1).length, 1);
  assert.equal(a.terminal.loaded[0].disposed, 1);
  assert.equal(b.terminal.loaded[0].disposed, 0);
  assert.equal(c.terminal.loaded.length, 1);
  // Touching a (its focus) takes the slot of b, now the least recent.
  budget.touch('a');
  assert.deepEqual(active().sort(), ['a', 'c']);
  assert.equal(b.terminal.loaded[0].disposed, 1);
  assert.equal(a.terminal.loaded.length, 2, 'a gets a new addon, not the disposed one');
});

test('a hidden terminal gives its context back', () => {
  const { budget, active, addons, make, show } = setup({ max: 2 });
  const [a, b, c] = ['a', 'b', 'c'].map(make);
  for (const item of [a, b, c]) budget.register(item.id, item.terminal, item.element);
  show(a);
  show(b);
  show(c);
  assert.deepEqual(active().sort(), ['b', 'c']);
  show(b, false);
  assert.equal(b.terminal.loaded[0].disposed, 1);
  // The slot b left goes to a, which is still on screen.
  assert.deepEqual(active().sort(), ['a', 'c']);
  assert.equal(a.terminal.loaded.length, 2);
  show(a, false);
  assert.deepEqual(active(), ['c']);
  assert.equal(
    addons.every((addon) => addon.disposed <= 1),
    true,
  );
});

test('a released addon frees its WebGL context at once', () => {
  const { budget, calls, make, show } = setup({ max: 1 });
  const [a, b] = ['a', 'b'].map(make);
  for (const item of [a, b]) budget.register(item.id, item.terminal, item.element);
  show(a);
  assert.deepEqual(calls, [], 'a new addon frees nothing');
  // Evicted: b is touched more recently.
  show(b);
  assert.deepEqual(calls, ['find a', 'dispose a', 'free a']);
  // Hidden.
  calls.length = 0;
  show(b, false);
  assert.deepEqual(calls, ['find b', 'dispose b', 'free b']);
  // Unregistered: a, still on screen, took the slot b left.
  calls.length = 0;
  budget.unregister('a');
  assert.deepEqual(calls, ['find a', 'dispose a', 'free a']);
  // Nothing to free once there is no addon.
  calls.length = 0;
  budget.unregister('b');
  assert.deepEqual(calls, []);
});

test('a lost context is not freed again, and a failing free does not stop the release', () => {
  const { createGpuBudget } = load();
  const calls = [];
  const warnings = [];
  const budget = createGpuBudget({
    max: 1,
    makeAddon: () => ({
      onContextLoss(handler) {
        this.lose = handler;
      },
      dispose() {
        calls.push('dispose');
      },
    }),
    observe: (element, cb) => {
      element.cb = cb;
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
  const lost = { addEventListener() {}, removeEventListener() {} };
  const terminal = {
    loadAddon(addon) {
      this.addon = addon;
    },
  };
  budget.register('a', terminal, lost);
  lost.cb(true);
  terminal.addon.lose();
  assert.deepEqual(calls, ['dispose'], 'the lost context is only disposed');

  const other = { addEventListener() {}, removeEventListener() {} };
  const second = { loadAddon() {} };
  budget.register('b', second, other);
  other.cb(true);
  calls.length = 0;
  budget.unregister('b');
  assert.deepEqual(calls, ['find', 'dispose', 'free']);
  assert.equal(warnings.length, 1, 'the failure is reported, not thrown');
});

test('an addon that fails to load is disposed', () => {
  const { createGpuBudget } = load();
  let disposed = 0;
  const budget = createGpuBudget({
    max: 1,
    makeAddon: () => ({
      onContextLoss() {},
      dispose() {
        disposed += 1;
      },
    }),
    observe: (element, cb) => {
      element.cb = cb;
      return () => {};
    },
    warn: () => {},
  });
  const element = { addEventListener() {}, removeEventListener() {} };
  budget.register(
    'a',
    {
      loadAddon() {
        throw new Error('no WebGL');
      },
    },
    element,
  );
  element.cb(true);
  assert.equal(disposed, 1);
});

test('a lost context falls back and is retried when still visible', () => {
  const { budget, active, pending, make, show } = setup({ max: 2 });
  const a = make('a');
  budget.register(a.id, a.terminal, a.element);
  show(a);
  const first = a.terminal.loaded[0];
  first.loseContext();
  assert.equal(first.disposed, 1);
  assert.deepEqual(active(), [], 'the terminal is back on the DOM renderer');
  assert.equal(pending().length, 1);
  assert.equal(pending()[0].ms, 5000);
  pending()[0].fn();
  assert.deepEqual(active(), ['a']);
  assert.equal(a.terminal.loaded.length, 2);
  assert.notEqual(a.terminal.loaded[1], first);

  // Lost again, and gone from the screen before the retry: nothing is loaded.
  a.terminal.loaded[1].loseContext();
  show(a, false);
  pending()[0].fn();
  assert.deepEqual(active(), []);
  assert.equal(a.terminal.loaded.length, 2);
});

test('a terminal that lost its context does not keep a slot while it waits', () => {
  const { budget, active, pending, make, show } = setup({ max: 1 });
  const [a, b] = ['a', 'b'].map(make);
  for (const item of [a, b]) budget.register(item.id, item.terminal, item.element);
  show(a);
  a.terminal.loaded[0].loseContext();
  show(b);
  assert.deepEqual(active(), ['b']);
  pending()[0].fn();
  // Back from the wait, a is on screen but b was touched last and holds the only slot.
  assert.deepEqual(active(), ['b']);
});
