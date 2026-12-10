// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects view's helpers and session-launches in TypeScript (helpers.ts, hover-preview.ts,
// session-launches.ts, ui-state.ts) against the goldens captured from the legacy ones
// (testing/golden/r20a/helpers.capture.test.ts and launches.capture.test.ts, written from
// the former projects-view.js and the former session-launches.js): the same steps give the same return
// values, DOM, window.api calls, requests to the other scripts, storage and dialogs.
// Run: npx vitest run src/renderer/views/projects
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterEach, describe, expect, test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as React from 'react';
import { NOW, PAGE_BODY, SCENARIOS, createWorld, plainValue } from '../../../../testing/golden/r20a/helpers.fixtures';
import type { Consts, Driver, Scenario } from '../../../../testing/golden/r20a/helpers.fixtures';
import { SCENARIOS as LAUNCH_SCENARIOS } from '../../../../testing/golden/r20a/launches.fixtures';
import { ICONS, PICONS } from '../../ui/icons';
import { createProjectHelpers } from './helpers';
import type { HelpersEnv } from './env';
import { createHoverPreview } from './hover-preview';
import { createSessionLaunches } from './session-launches';
import { GROUP_STATE_LABEL, GROUP_STATE_ORDER, PLAN_TABS, PROJECT_DOT_STATES, PROJECT_WORKSPACE_TABS, createProjectsUi } from './ui-state';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r20a/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;
const g = globalThis as unknown as Record<string, unknown>;

afterEach(() => { delete g.ICONS; });

async function runTwin(name: string, scenario: Scenario | { results?: Record<string, unknown>; run(d: Driver): Promise<void> }, prefix: string): Promise<void> {
  const env = await golden.renderReact(React.createElement('div'), {
    html: `<!doctype html><html><body>${PAGE_BODY}</body></html>`,
    results: scenario.results, time: NOW,
    localStorage: (scenario as Scenario).localStorage, sessionStorage: (scenario as Scenario).sessionStorage,
  });
  // icons.js is a classic script of the page: harnessIcon reads its global.
  g.ICONS = ICONS;
  const world = createWorld(env.document);
  world.projectsUi = createProjectsUi();
  world.PICONS = PICONS;
  const helpersEnv = world as unknown as HelpersEnv;
  const launches = createSessionLaunches(helpersEnv);
  const hover = createHoverPreview(helpersEnv);
  const helpers = createProjectHelpers(helpersEnv, launches, hover);
  const fns = { ...helpers, ...launches, ...hover } as unknown as Record<string, (...args: unknown[]) => unknown>;
  const consts: Consts = {
    projectsUi: world.projectsUi as Consts['projectsUi'], PICONS: PICONS as Consts['PICONS'],
    PROJECT_WORKSPACE_TABS: PROJECT_WORKSPACE_TABS as Set<string>, PLAN_TABS: PLAN_TABS as Set<string>,
    GROUP_STATE_ORDER: [...GROUP_STATE_ORDER], GROUP_STATE_LABEL: { ...GROUP_STATE_LABEL }, PROJECT_DOT_STATES: [...PROJECT_DOT_STATES],
  };
  const steps: unknown[] = [];
  const driver: Driver = {
    world,
    document: env.document,
    consts,
    async call(fn, ...args) {
      let out: unknown;
      await env.run(() => { out = fns[fn](...args); });
      return out;
    },
    callSync: (fn, ...args) => fns[fn](...args),
    async fire(el, type, init = {}) {
      await env.run((w: Window & typeof globalThis) => { el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, ...init })); });
    },
    click: (el) => driver.fire(el, 'click'),
    tick: (ms) => env.tick(ms),
    settle: () => golden.settle(),
    setPlatform(platform) {
      const real = env.window.api;
      Object.defineProperty(env.window, 'api', { value: new Proxy(real, { get: (target, prop) => (prop === 'platform' ? platform : Reflect.get(target, prop)) }), configurable: true, writable: true });
    },
    html: (node) => (node ? golden.normalizeHtml(node) : null),
    storage: () => ({ local: env.localStorage.dump(), session: env.sessionStorage.dump() }),
    snap(label, extra) {
      steps.push({ label, calls: env.fake.take(), effects: world.effects.splice(0), dialogs: env.dialogs.splice(0), extra: extra === undefined ? undefined : plainValue(extra) });
    },
  };
  await scenario.run(driver);
  await golden.settle();
  steps.push({ label: 'end', calls: env.fake.take(), effects: world.effects.splice(0), dialogs: env.dialogs.splice(0) });
  golden.matchGolden(`${prefix}-${name}`, { steps }, { dir: GOLDENS });
  expect(true).toBe(true);
  await env.unmount();
}

describe('project helpers, TypeScript twin against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, () => runTwin(name, scenario, 'helpers'));
  }
});

describe('session launches, TypeScript twin against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(LAUNCH_SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, () => runTwin(name, scenario, 'launches'));
  }
});
