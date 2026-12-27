// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What terminal-gpu.test.js and terminal-gpu-contexts.test.js share.

const vm = require('node:vm');

// The TypeScript module (src/renderer/terminal/terminal-gpu.ts) as the classic
// script it was: its functions as globals, window.terminalGpu installed.
const SOURCE = require('../../testing/terminal-classic').terminalScript({
  names: ['createGpuBudget', 'findWebglContextLoser'],
  install: ['installTerminalGpu'],
});

function load() {
  const context = vm.createContext({ window: {}, console, setTimeout, clearTimeout });
  vm.runInContext(SOURCE, context);
  return context;
}

// A budget over fakes. Each addon counts its dispose; each observed element
// exposes the callback the observer would run (cb) and whether it still watches.
function setup({ max = 2 } = {}) {
  const { createGpuBudget } = load();
  const addons = [];
  const watchers = new Map();
  const timers = [];
  const calls = [];
  const budget = createGpuBudget({
    max,
    makeAddon: () => {
      const addon = {
        disposed: 0,
        lossHandlers: [],
        onContextLoss(handler) {
          this.lossHandlers.push(handler);
        },
        dispose() {
          this.disposed += 1;
          calls.push(`dispose ${this.owner}`);
        },
        loseContext() {
          this.lossHandlers.forEach((handler) => handler());
        },
      };
      addons.push(addon);
      return addon;
    },
    observe: (element, cb) => {
      const watcher = { cb, watching: true };
      watchers.set(element, watcher);
      return () => {
        watcher.watching = false;
      };
    },
    // What the budget frees, in order: the lookup before a dispose, the freeing right after it.
    freeContext: (element) => {
      calls.push(`find ${element.id}`);
      return () => calls.push(`free ${element.id}`);
    },
    setTimer: (fn, ms) => {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      timer.cleared = true;
    },
  });
  // Arrays from the vm context are of another realm; deepEqual wants this one's.
  const active = () => Array.from(budget.active());
  const make = (id) => {
    const listeners = [];
    const element = {
      id,
      addEventListener: (type, listener) => listeners.push({ type, listener }),
      removeEventListener: (type, listener) => {
        const at = listeners.findIndex((l) => l.type === type && l.listener === listener);
        if (at !== -1) listeners.splice(at, 1);
      },
    };
    const terminal = {
      id,
      loaded: [],
      loadAddon(addon) {
        addon.owner = this.id;
        this.loaded.push(addon);
      },
    };
    return { id, element, terminal, listeners };
  };
  const show = (item, visible = true) => watchers.get(item.element).cb(visible);
  const pending = () => timers.filter((timer) => !timer.cleared);
  return { budget, active, calls, addons, watchers, timers, pending, make, show };
}

module.exports = { SOURCE, load, setup };
