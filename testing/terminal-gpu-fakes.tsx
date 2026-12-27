// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A GPU budget over fakes (src/renderer/terminal/terminal-gpu.ts): each addon counts its dispose, each observed element
// exposes the callback of its observer, and the timers wait for the test.
import { createGpuBudget } from '../src/renderer/terminal/terminal-gpu';
import type { GpuAddon, GpuTerminal } from '../src/renderer/terminal/terminal-gpu';
import { partly, unchecked } from './stand-in';

export interface FakeAddon extends GpuAddon {
  disposed: number;
  owner: string;
  lossHandlers: (() => void)[];
  loseContext(): void;
}

export interface FakeItem {
  id: string;
  element: HTMLElement;
  terminal: GpuTerminal & { loaded: FakeAddon[] };
}

export interface FakeTimer {
  fn: () => void;
  ms: number;
  cleared: boolean;
}

/** A budget of `max` slots over fakes, and what the tests read of them. */
export function setupBudget({ max = 2 }: { max?: number } = {}) {
  const addons: FakeAddon[] = [];
  const watchers = new Map<HTMLElement, { cb: (visible: boolean) => void; watching: boolean }>();
  const timers: FakeTimer[] = [];
  const calls: string[] = [];
  const budget = createGpuBudget({
    max,
    makeAddon: () => {
      const addon: FakeAddon = {
        disposed: 0,
        owner: '',
        lossHandlers: [],
        onContextLoss(handler: () => void) {
          addon.lossHandlers.push(handler);
        },
        dispose() {
          addon.disposed += 1;
          calls.push(`dispose ${addon.owner}`);
        },
        loseContext() {
          addon.lossHandlers.forEach((handler) => handler());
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
    freeContext: (element) => {
      calls.push(`find ${element.id}`);
      return () => calls.push(`free ${element.id}`);
    },
    setTimer: (fn, ms) => {
      const timer: FakeTimer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      unchecked<FakeTimer>(timer).cleared = true;
    },
  });
  const active = () => [...budget.active()].sort((a, b) => a.localeCompare(b));
  const make = (id: string): FakeItem => {
    const element = document.createElement('div');
    element.id = id;
    const loaded: FakeAddon[] = [];
    const terminal = partly<FakeItem['terminal']>({
      loaded,
      loadAddon(addon: FakeAddon) {
        addon.owner = id;
        loaded.push(addon);
      },
    });
    return { id, element, terminal };
  };
  const register = (...items: FakeItem[]) => items.forEach((item) => budget.register(item.id, item.terminal, item.element));
  const show = (item: FakeItem, visible = true) => watchers.get(item.element)?.cb(visible);
  const pending = () => timers.filter((timer) => !timer.cleared);
  const watching = (item: FakeItem) => watchers.get(item.element)?.watching;
  return { budget, active, calls, addons, watching, pending, make, register, show };
}
