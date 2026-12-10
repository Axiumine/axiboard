// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The legacy side of the project helpers' goldens: a jsdom page with the helpers' world as
// window globals, legacy projects-view.js (its first block) and session-launches.js loaded, and
// a Driver over them. Used by helpers.capture.test.ts and launches.capture.test.ts.
/// <reference types="node" />
/// <reference lib="dom" />
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { GLOBAL_NAMES, NOW, PAGE_BODY, createWorld, plainValue } from './helpers.fixtures';
import type { Consts, Driver, Scenario, World } from './helpers.fixtures';

const require = createRequire(__filename);
const golden = require('../index.js');
export const GOLDENS = path.join(__dirname, '__goldens__');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const END = '// --- Sidebar: the project list ---';

const read = (file: string): string => fs.readFileSync(legacyOrClassic(legacyDir, file), 'utf8');
const exists = (file: string): boolean => fs.existsSync(legacyOrClassic(legacyDir, file));

/** The helpers' block of projects-view.js: from the top of the file to the sidebar's project list. */
export function helpersBlock(): string {
  const text = read('projects-view.js');
  return text.slice(0, text.indexOf(END));
}
/** Is there something left to capture: the block still in projects-view.js. */
export const hasHelpersBlock = (): boolean => exists('projects-view.js') && read('projects-view.js').includes('function buildSessionRow(');
export const hasLaunchesScript = (): boolean => exists('session-launches.js');

export const missingDeps = (): string => golden.missingDeps();

const SCRIPTS = ['session-config.js', 'utils.js', 'action-icons.js', 'icons.js'];

export type Wanted = 'helpers' | 'launches';

/** Runs a scenario on the legacy code, returns its steps. */
export async function runLegacy(scenario: Scenario | { results?: Record<string, unknown>; run(d: Driver): Promise<void> }, wanted: Wanted): Promise<unknown[]> {
  const tags = [...SCRIPTS, ...(wanted === 'launches' || hasLaunchesScript() ? ['session-launches.js'] : [])].filter((f) => exists(f));
  const html = `<!doctype html><html><body>${PAGE_BODY}${tags.map((src) => `<script src="${src}"></script>`).join('')}</body></html>`;
  let world!: World;
  const legacy = await golden.loadLegacy({
    html, results: scenario.results, time: NOW,
    localStorage: (scenario as Scenario).localStorage, sessionStorage: (scenario as Scenario).sessionStorage,
    beforeScripts: (env: { window: Window; document: Document }) => {
      world = createWorld(env.document);
      for (const name of GLOBAL_NAMES) Object.defineProperty(env.window, name, { get: () => world[name], configurable: true });
    },
  });
  const win = legacy.window as unknown as Record<string, unknown> & Window;
  const context = legacy.dom.getInternalVMContext();
  if (wanted === 'helpers') {
    new vm.Script(helpersBlock(), { filename: 'projects-view.js' }).runInContext(context);
    new vm.Script('window.__r20a = { projectsUi, PICONS, PROJECT_WORKSPACE_TABS, PLAN_TABS, GROUP_STATE_ORDER, GROUP_STATE_LABEL, PROJECT_DOT_STATES };').runInContext(context);
  }
  const steps: unknown[] = [];
  const driver: Driver = {
    world,
    document: legacy.document,
    consts: (win.__r20a || {}) as unknown as Consts,
    async call(fn, ...args) {
      let out: unknown;
      await legacy.run(() => { out = (win[fn] as (...a: unknown[]) => unknown)(...args); });
      return out;
    },
    callSync: (fn, ...args) => (win[fn] as (...a: unknown[]) => unknown)(...args),
    async fire(el, type, init = {}) {
      await legacy.run((w: Window) => { el.dispatchEvent(new (w as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent(type, { bubbles: true, cancelable: true, ...init })); });
    },
    click: (el) => driver.fire(el, 'click'),
    tick: (ms) => legacy.tick(ms),
    settle: () => golden.settle(),
    setPlatform(platform) {
      const real = win.api;
      Object.defineProperty(win, 'api', { value: new Proxy(real as object, { get: (target, prop) => (prop === 'platform' ? platform : Reflect.get(target, prop)) }), configurable: true, writable: true });
    },
    html: (node) => (node ? golden.normalizeHtml(node) : null),
    storage: () => ({ local: legacy.localStorage.dump(), session: legacy.sessionStorage.dump() }),
    snap(label, extra) {
      steps.push({ label, calls: legacy.fake.take(), effects: world.effects.splice(0), dialogs: legacy.dialogs.splice(0), extra: extra === undefined ? undefined : plainValue(extra) });
    },
  };
  await scenario.run(driver);
  await golden.settle();
  steps.push({ label: 'end', calls: legacy.fake.take(), effects: world.effects.splice(0), dialogs: legacy.dialogs.splice(0) });
  legacy.close();
  return steps;
}

export function expectGolden(name: string, steps: unknown[]): void {
  golden.expectGolden(name, { steps }, { dir: GOLDENS });
}
