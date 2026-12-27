// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy project flows (src/renderer/legacy/projects-view.js, from
// promptNewTrack to removeProjectFlow: tracks, rename, attach and detach, delete
// track, running work, stop all, mark done, snooze, remove project) into
// testing/golden/r16/__goldens__/project-flows-*.json: per scenario, the overlays'
// normalized HTML after each step, the window.api calls, what the flows asked of
// the other scripts (loads, prompts, state saves), alert and confirm texts, focus.
// Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r16/project-flows.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { GLOBAL_NAMES, NOW, SCENARIOS, createWorld, plainValue } from './project-flows.fixtures';
import type { Driver, Started } from './project-flows.fixtures';
import type { Golden } from '../types';

const require = createRequire(__filename);
const golden: Golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic }: { legacyOrClassic(dir: string, ...parts: string[]): string } = createRequire(import.meta.url)('../../classic/pages.js');
const FIRST = 'async function promptNewTrack(';
const LAST = '// --- "Sessions start in" select';
// Without the flows in projects-view.js (removed by R16 phase B) there is nothing to capture: the goldens stay as committed.
const legacyText = (): string => {
  const file = legacyOrClassic(legacyDir, 'projects-view.js');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''; // gone with R20b
};
const skip = golden.missingDeps() || !legacyText().includes(FIRST);

/** The flows' block of projects-view.js (the file is too big to load whole). */
function flowsBlock(): string {
  const text = legacyText();
  const from = text.indexOf(FIRST);
  return text.slice(from, text.indexOf(LAST, from));
}

type Fn = (...args: unknown[]) => unknown;
const isFn = (v: unknown): v is Fn => typeof v === 'function';
/** The page's global function `name`, which is `value`. */
function pageFn(value: unknown, name: string): Fn {
  if (!isFn(value)) throw new TypeError(`${name} is not a function`);
  return value;
}
const isCheckable = (el: Element | null): el is HTMLInputElement => el !== null && 'checked' in el;

const PAGE = '<!doctype html><html><body><script src="session-config.js"></script><script src="utils.js"></script><script src="snooze.js"></script></body></html>';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`project flows legacy golden: ${name}`, { skip }, async () => {
    const legacy = await golden.loadLegacy({
      html: PAGE,
      results: scenario.results,
      time: NOW,
      dialogs: { confirm: scenario.confirm ?? true },
    });
    const win = legacy.window;
    const world = createWorld(legacy.document);
    // The other scripts' globals: live views of the world, so a scenario can swap a member.
    for (const key of GLOBAL_NAMES) Object.defineProperty(win, key, { get: () => world[key], configurable: true });
    new vm.Script(flowsBlock()).runInContext(legacy.dom.getInternalVMContext());
    const steps: unknown[] = [];

    const driver: Driver = {
      world,
      async call(fn, ...args) {
        let out: unknown;
        await legacy.run(() => {
          out = Reflect.apply(pageFn(win[fn], fn), win, args);
        });
        return out;
      },
      async start(fn, ...args): Promise<Started> {
        const box: Started = { done: Promise.resolve() };
        await legacy.run(() => {
          box.done = Promise.resolve(Reflect.apply(pageFn(win[fn], fn), win, args));
        });
        return box;
      },
      click: async (sel) => {
        await legacy.click(sel);
      },
      input: async (sel, value) => {
        await legacy.input(sel, value);
      },
      keydown: async (sel, key) => {
        await legacy.keydown(sel, key);
      },
      check: (sel, on) =>
        legacy.run((w) => {
          const el = w.document.querySelector(sel);
          if (!isCheckable(el)) throw new TypeError(`${sel} has no checked state`);
          el.checked = on;
          el.dispatchEvent(new w.Event('change', { bubbles: true }));
        }),
      focusWindow: () =>
        legacy.run((w) => {
          w.dispatchEvent(new w.Event('focus'));
        }),
      tick: (ms) => legacy.tick(ms),
      now: () => win.Date.now(),
      settle: () => golden.settle(),
      snap(label, extra) {
        const active = legacy.document.activeElement;
        const overlays = Array.from(legacy.document.querySelectorAll('.add-project-overlay'));
        steps.push({
          label,
          html: overlays.map((el) => golden.normalizeHtml(el)),
          calls: legacy.fake.take(),
          effects: world.effects.splice(0),
          dialogs: legacy.dialogs.splice(0),
          focus: active && active !== legacy.document.body ? active.id || active.className : null,
          extra: extra === undefined ? undefined : plainValue(extra),
        });
      },
    };
    await scenario.run(driver);
    await golden.settle();
    steps.push({ label: 'end', calls: legacy.fake.take(), effects: world.effects.splice(0), dialogs: legacy.dialogs.splice(0), overlays: legacy.document.querySelectorAll('.add-project-overlay').length });
    golden.expectGolden(`project-flows-${name}`, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
