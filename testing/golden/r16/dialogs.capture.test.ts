// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy session dialogs and launch helpers (src/renderer/legacy/dialogs.js)
// into testing/golden/r16/__goldens__/dialogs-*.json: per scenario, the dialogs'
// normalized HTML after each step, the window.api calls, the calls to the page's
// other functions, the state they change and what the functions resolved with.
// Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r16/dialogs.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SCENARIOS, createWorld, installLayout, outcomeOf, placeAnchor, stepOf } from './dialogs.fixtures';
import type { Driver, Op } from './dialogs.fixtures';
import type { Golden } from '../types';

const require = createRequire(__filename);
const golden: Golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic }: { legacyOrClassic(dir: string, ...parts: string[]): string } = createRequire(import.meta.url)('../../classic/pages.js');
// Without the legacy file (removed by R16 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'dialogs.js'));

const PAGE = '<!doctype html><html><body><button id="anchor"></button>' + ['icons.js', 'session-config.js', 'session-config-form.js', 'utils.js', 'dialogs.js'].map((src) => `<script src="${src}"></script>`).join('') + '</body></html>';

type Fn = (...args: unknown[]) => unknown;
const isFn = (v: unknown): v is Fn => typeof v === 'function';
/** The page's global function `name`, which is `value`. */
function pageFn(value: unknown, name: string): Fn {
  if (!isFn(value)) throw new TypeError(`${name} is not a function`);
  return value;
}

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`dialogs legacy golden: ${name}`, { skip }, async () => {
    const world = createWorld();
    const legacy = await golden.loadLegacy({ html: PAGE, results: scenario.results, time: Date.UTC(2026, 0, 1, 12), globals: world.globals() });
    const win = legacy.window;
    const page = (name: string, ...args: unknown[]): unknown => Reflect.apply(pageFn(win[name], name), win, args);
    installLayout(win);
    const steps: unknown[] = [];
    const outcomes: Promise<unknown>[] = [];
    const htmlOf = (selector: string) => [...legacy.document.querySelectorAll(selector)].map((el) => golden.normalizeHtml(el));

    const run = (op: Op): unknown => {
      const rec = world.rec;
      switch (op.op) {
        case 'newSession':
          return page('showNewSessionDialog', op.project, op.runtime, { overrides: op.overrides, onStart: op.onStart ? (options: unknown) => rec('onStart', options) : undefined });
        case 'resume':
          return page('showResumeSessionDialog', op.session, op.resumeWith ? (session: unknown, options: unknown) => rec('resumeWith', session, options) : undefined);
        case 'addProject': {
          const onAdded = op.onAdded === true ? (path: unknown) => rec('onAdded', path) : op.onAdded;
          return op.onAdded === undefined ? page('showAddProjectDialog') : page('showAddProjectDialog', { onAdded });
        }
        case 'popover':
          return page('showNewSessionPopover', op.project, placeAnchor(win, op));
        case 'launchTerminal':
          return op.show === undefined ? page('launchTerminalSession', op.project) : page('launchTerminalSession', op.project, { show: op.show });
        case 'openRaw':
          return op.noOptions ? page('openRawTerminalSession', op.session) : page('openRawTerminalSession', op.session, op.show === undefined ? {} : { show: op.show });
        case 'fork':
          return page('forkSession', op.session, op.project);
        case 'resolveDefaults':
          return page('resolveDefaultSessionOptions', op.project);
        case 'runtimeLabel':
          return page('runtimeLabel', op.runtime);
      }
    };

    const driver: Driver = {
      world,
      async call(op) {
        await legacy.run(() => {
          outcomes.push(outcomeOf(() => run(op)));
        });
      },
      click: async (sel) => {
        await legacy.click(sel);
      },
      input: async (sel, value) => {
        await legacy.input(sel, value);
      },
      change: async (sel, value) => {
        await legacy.change(sel, value);
      },
      keydown: async (sel, key, mods) => {
        await legacy.keydown(sel, key, mods);
      },
      dispatch: async (sel, type) => {
        await legacy.dispatch(sel, type, {}, 'MouseEvent');
      },
      tick: (ms) => legacy.tick(ms),
      settle: () => golden.settle(),
      setResult: (method, result) => legacy.fake.setResult(method, result),
      removeGlobal: (name) => {
        win[name] = undefined;
      },
      snap(label) {
        const active = legacy.document.activeElement;
        steps.push(
          stepOf(label, {
            overlayHtml: htmlOf('.new-session-overlay'),
            addProjectHtml: htmlOf('.add-project-overlay'),
            popoverHtml: htmlOf('.new-session-popover'),
            calls: legacy.fake.take(),
            effects: world.effects.splice(0),
            world: world.state(),
            focus: active && active !== legacy.document.body ? active.id || active.className : null,
          }),
        );
      },
    };
    await scenario.run(driver);
    await golden.settle();
    const results = await Promise.all(outcomes);
    steps.push({ label: 'end', calls: legacy.fake.take(), effects: world.effects.splice(0), world: world.state(), overlays: legacy.document.querySelectorAll('.new-session-overlay, .add-project-overlay, .new-session-popover').length });
    golden.expectGolden(`dialogs-${name}`, { steps, results }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
