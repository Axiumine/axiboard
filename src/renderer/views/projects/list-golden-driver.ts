// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs a scenario of testing/golden/r20a (list, order, drawers, menus) on the TypeScript twin and
// matches it with the golden the legacy capture wrote: the same steps give the same list HTML,
// window.api calls, what the sections asked of the other scripts, alerts and values. Shared by the
// four *.golden.test.tsx of this folder. The World (testing/golden/r20a/list-world.ts) is the
// environment (list-env.ts) the code is built over.
/// <reference types="node" />
import path from 'node:path';
import * as React from 'react';
import { NOW, createWorld, plainValue } from '../../../../testing/golden/r20a/list-world';
import type { Driver, Scenario } from '../../../../testing/golden/r20a/list-world';
import * as ActionIcons from '../../../../shared/src/action-icons';
import { ICONS } from '../../ui/icons';
import { wireGroupSelect } from './drawers-render';
import { setListEnv } from './list-env';
import type { ListEnv } from './list-env';
import { PROJECT_LIST_FUNCTIONS } from '../../../../testing/page-names/views/projects/list-island';
import { golden } from '../../../../testing/golden-api';
import { first, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

export { golden };
export const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r20a/__goldens__');
export const skip = !!golden.missingDeps();
export const TIMEOUT = 60_000;

const functions = unchecked<Record<string, (...args: unknown[]) => unknown>>(PROJECT_LIST_FUNCTIONS);

type Env = Awaited<ReturnType<typeof golden.renderReact>>;

const fire =
  (type: string, init: Record<string, unknown> = {}) =>
  (w: Window & typeof globalThis, el: Element): Event => {
    const event = new w.Event(type, { bubbles: true, cancelable: true });
    for (const [key, value] of Object.entries(init)) Object.defineProperty(event, key, { value, configurable: true });
    el.dispatchEvent(event);
    return event;
  };

/** The calls of the list's functions, by their names. */
function functionCalls(env: Env): Pick<Driver, 'call' | 'start'> {
  return {
    async call(fn, ...args) {
      let out: unknown;
      await env.run(() => {
        out = must(functions[fn], fn)(...args);
      });
      return await out;
    },
    async start(fn, ...args) {
      const box: { done: Promise<unknown> } = { done: Promise.resolve() };
      await env.run(() => {
        box.done = Promise.resolve(must(functions[fn], fn)(...args));
      });
      return box;
    },
  };
}

/** What the pointer and the keys do to the list. */
function inputCalls(env: Env): Pick<Driver, 'click' | 'contextmenu' | 'keydown' | 'change' | 'drag'> {
  return {
    click: async (sel) => {
      await env.click(sel);
    },
    async contextmenu(sel) {
      let prevented = false;
      await env.run((w: Window & typeof globalThis) => {
        prevented = fire('contextmenu', { clientX: 11, clientY: 22 })(w, first(w.document, sel)).defaultPrevented;
      });
      return { prevented };
    },
    keydown: async (sel, key) => {
      await env.keydown(sel, key);
    },
    change: async (sel, value) => {
      await env.change(sel, value);
    },
    async drag(sel, type, options = {}) {
      let prevented = false;
      const data: Record<string, unknown> = {};
      await env.run((w: Window & typeof globalThis) => {
        const transfer = {
          setData: (key: string, value: string) => {
            data[key] = value;
          },
          effectAllowed: '',
          dropEffect: '',
        };
        const related = options.related ? w.document.querySelector(options.related) : null;
        const event = fire(type, { dataTransfer: transfer, clientY: options.clientY ?? 0, relatedTarget: related })(w, first(w.document, sel));
        prevented = event.defaultPrevented;
        data.effectAllowed = transfer.effectAllowed;
        data.dropEffect = transfer.dropEffect;
      });
      return { prevented, data };
    },
  };
}

export async function runTwin(name: string, scenario: Scenario, prefix: string): Promise<void> {
  const env = await golden.renderReact(React.createElement('div'), { results: scenario.results, time: NOW, dialogs: { confirm: scenario.confirm ?? true } });
  // The classic scripts' globals the shared helpers read (utils.js reads ICONS; icons.js reads ActionIcons).
  Object.assign(env.window, { ActionIcons, ICONS });
  Object.assign(globalThis, { ICONS });
  env.document.body.insertAdjacentHTML('beforeend', '<select id="projects-group-select"><option value="time">Time</option><option value="track">Track</option><option value="state">State</option><option value="launcher">Launched by</option></select>');
  const world = createWorld(env.document);
  const before = setListEnv(unchecked<ListEnv>(world));
  wireGroupSelect();
  const steps: unknown[] = [];
  const driver: Driver = {
    world,
    ...functionCalls(env),
    ...inputCalls(env),
    tick: (ms) => env.tick(ms),
    settle: () => golden.settle(),
    snap(label, extra, selector = '#projects-content') {
      steps.push({
        label,
        html: Array.from(env.document.querySelectorAll(selector)).map((el) => golden.normalizeHtml(el)),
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
    Reflect.deleteProperty(globalThis, 'ICONS');
    await env.unmount();
  }
}
