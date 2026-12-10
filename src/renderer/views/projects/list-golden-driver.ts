// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs a scenario of testing/golden/r20a (list, order, drawers, menus) on the TypeScript twin and
// matches it with the golden the legacy capture wrote: the same steps give the same list HTML,
// window.api calls, what the sections asked of the other scripts, alerts and values. Shared by the
// four *.golden.test.tsx of this folder. The World (testing/golden/r20a/list-world.ts) is the
// environment (list-env.ts) the code is built over.
/// <reference types="node" />
import path from 'node:path';
import { createRequire } from 'node:module';
import * as React from 'react';
import { NOW, createWorld, plainValue } from '../../../../testing/golden/r20a/list-world';
import type { Driver, Scenario } from '../../../../testing/golden/r20a/list-world';
import * as ActionIcons from '../../../../shared/src/action-icons';
import { ICONS } from '../../ui/icons';
import { wireGroupSelect } from './drawers-render';
import { setListEnv } from './list-env';
import type { ListEnv } from './list-env';
import { PROJECT_LIST_FUNCTIONS } from '../../../../testing/page-names/views/projects/list-island';

const require = createRequire(import.meta.url);
export const golden = require('../../../../testing/golden/index.js');
export const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r20a/__goldens__');
export const skip = !!golden.missingDeps();
export const TIMEOUT = 60_000;

const functions = PROJECT_LIST_FUNCTIONS as unknown as Record<string, (...args: unknown[]) => unknown>;

export async function runTwin(name: string, scenario: Scenario, prefix: string): Promise<void> {
  const env = await golden.renderReact(React.createElement('div'), { results: scenario.results, time: NOW, dialogs: { confirm: scenario.confirm ?? true } });
  const win = env.window as unknown as Record<string, unknown>;
  // The classic scripts' globals the shared helpers read (utils.js reads ICONS; icons.js reads ActionIcons).
  win.ActionIcons = ActionIcons;
  win.ICONS = ICONS;
  (globalThis as unknown as Record<string, unknown>).ICONS = ICONS;
  env.document.body.insertAdjacentHTML('beforeend', '<select id="projects-group-select"><option value="time">Time</option><option value="track">Track</option><option value="state">State</option><option value="launcher">Launched by</option></select>');
  const world = createWorld(env.document);
  const before = setListEnv(world as unknown as ListEnv);
  wireGroupSelect();
  const steps: unknown[] = [];
  const fire = (type: string, init: Record<string, unknown> = {}) => (w: Window & typeof globalThis, el: Element): Event => {
    const event = new w.Event(type, { bubbles: true, cancelable: true });
    for (const [key, value] of Object.entries(init)) Object.defineProperty(event, key, { value, configurable: true });
    el.dispatchEvent(event);
    return event;
  };

  const driver: Driver = {
    world,
    async call(fn, ...args) {
      let out: unknown;
      await env.run(() => { out = functions[fn](...args); });
      return await out;
    },
    async start(fn, ...args) {
      const box: { done: Promise<unknown> } = { done: Promise.resolve() };
      await env.run(() => { box.done = Promise.resolve(functions[fn](...args)); });
      return box;
    },
    click: (sel) => env.click(sel),
    async contextmenu(sel) {
      let prevented = false;
      await env.run((w: Window & typeof globalThis) => { prevented = fire('contextmenu', { clientX: 11, clientY: 22 })(w, w.document.querySelector(sel) as Element).defaultPrevented; });
      return { prevented };
    },
    keydown: (sel, key) => env.keydown(sel, key),
    change: (sel, value) => env.change(sel, value),
    async drag(sel, type, options = {}) {
      let prevented = false;
      const data: Record<string, unknown> = {};
      await env.run((w: Window & typeof globalThis) => {
        const transfer = { setData: (key: string, value: string) => { data[key] = value; }, effectAllowed: '', dropEffect: '' };
        const related = options.related ? w.document.querySelector(options.related) : null;
        const event = fire(type, { dataTransfer: transfer, clientY: options.clientY ?? 0, relatedTarget: related })(w, w.document.querySelector(sel) as Element);
        prevented = event.defaultPrevented;
        data.effectAllowed = transfer.effectAllowed;
        data.dropEffect = transfer.dropEffect;
      });
      return { prevented, data };
    },
    tick: (ms) => env.tick(ms),
    settle: () => golden.settle(),
    snap(label, extra, selector = '#projects-content') {
      steps.push({
        label,
        html: (Array.from(env.document.querySelectorAll(selector)) as Element[]).map(el => golden.normalizeHtml(el)),
        calls: env.fake.take(),
        effects: world.effects.splice(0),
        dialogs: env.dialogs.splice(0),
        extra: extra === undefined ? undefined : plainValue(extra),
      });
    },
  };
  try {
    await scenario.run(driver);
    await golden.settle();
    steps.push({ label: 'end', calls: env.fake.take(), effects: world.effects.splice(0), dialogs: env.dialogs.splice(0) });
    golden.matchGolden(`${prefix}-${name}`, { steps }, { dir: GOLDENS });
  } finally {
    setListEnv(before);
    delete (globalThis as unknown as Record<string, unknown>).ICONS;
    await env.unmount();
  }
}
