// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs a scenario of the sidebar list, drawers, order dragging or menus on the legacy code:
// the two sections of legacy/projects-view.js ("Sidebar: the project list" up to "Main area" and
// "Session lists" up to "Flows") run in a jsdom page with the classic scripts they use, and the
// World (list-world.ts) as the other scripts' globals. Used by the four capture tests of R20a.
/// <reference types="node" />
/// <reference lib="dom" />
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { GLOBAL_NAMES, NOW, createWorld, plainValue } from './list-world';
import type { Driver, Scenario } from './list-world';

const require = createRequire(__filename);
const golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };

export const GOLDENS = path.join(__dirname, '__goldens__');
const BLOCKS: Array<[string, string]> = [
  ['// --- Sidebar: the project list ---', '// --- Main area: which project view to show ---'],
  ['// --- Session lists: the drawers in the sidebar ---', '// --- Flows (create, rename, attach, detach, done, remove) ---'],
];

const legacyText = (): string => {
  const file = legacyOrClassic(legacyDir, 'projects-view.js');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''; // gone with R20b
};
/** Without the sections in projects-view.js (removed by R20a phase B) there is nothing to capture: the goldens stay as committed. */
export const legacySkip = (): boolean => !!golden.missingDeps() || !legacyText().includes(BLOCKS[0][0]);

const PAGE = `<!doctype html><html><body>
<select id="projects-group-select"><option value="time">Time</option><option value="track">Track</option><option value="state">State</option><option value="launcher">Launched by</option></select>
<script src="../node_modules/morphdom/dist/morphdom-umd.js"></script>
<script src="action-icons.js"></script><script src="icons.js"></script><script src="session-config.js"></script><script src="utils.js"></script>
<script src="snooze.js"></script><script src="pinned-order.js"></script><script src="plan-parser.js"></script>
</body></html>`;

/** The sections' code, in page order. */
function blocks(): string[] {
  const text = legacyText();
  return BLOCKS.map(([from, to]) => {
    const start = text.indexOf(from);
    return text.slice(start, text.indexOf(to, start));
  });
}

export async function captureScenario(name: string, scenario: Scenario, prefix: string): Promise<void> {
  const legacy = await golden.loadLegacy({
    html: PAGE, results: scenario.results, time: NOW, dialogs: { confirm: scenario.confirm ?? true },
    allow: ['snooze.js', 'action-icons.js', 'icons.js'],
  });
  const win = legacy.window as unknown as Record<string, unknown> & Window & typeof globalThis;
  const world = createWorld(legacy.document);
  // The other scripts' globals: live views of the world, so a scenario can swap a member.
  for (const key of GLOBAL_NAMES) Object.defineProperty(win, key, { get: () => world[key], configurable: true });
  for (const code of blocks()) new vm.Script(code).runInContext(legacy.dom.getInternalVMContext());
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
      await legacy.run(() => { out = (win[fn] as (...a: unknown[]) => unknown)(...args); });
      return await out;
    },
    async start(fn, ...args) {
      const box: { done: Promise<unknown> } = { done: Promise.resolve() };
      await legacy.run(() => { box.done = Promise.resolve((win[fn] as (...a: unknown[]) => unknown)(...args)); });
      return box;
    },
    click: (sel) => legacy.click(sel),
    async contextmenu(sel) {
      let prevented = false;
      await legacy.run((w: Window & typeof globalThis) => { prevented = fire('contextmenu', { clientX: 11, clientY: 22 })(w, w.document.querySelector(sel) as Element).defaultPrevented; });
      return { prevented };
    },
    keydown: (sel, key) => legacy.keydown(sel, key),
    change: (sel, value) => legacy.change(sel, value),
    async drag(sel, type, options = {}) {
      let prevented = false;
      const data: Record<string, unknown> = {};
      await legacy.run((w: Window & typeof globalThis) => {
        const transfer = { setData: (key: string, value: string) => { data[key] = value; }, effectAllowed: '', dropEffect: '' };
        const related = options.related ? w.document.querySelector(options.related) : null;
        const event = fire(type, { dataTransfer: transfer, clientY: options.clientY ?? 0, relatedTarget: related })(w, w.document.querySelector(sel) as Element);
        prevented = event.defaultPrevented;
        data.effectAllowed = transfer.effectAllowed;
        data.dropEffect = transfer.dropEffect;
      });
      return { prevented, data };
    },
    tick: (ms) => legacy.tick(ms),
    settle: () => golden.settle(),
    snap(label, extra, selector = '#projects-content') {
      steps.push({
        label,
        html: (Array.from(legacy.document.querySelectorAll(selector)) as Element[]).map(el => golden.normalizeHtml(el)),
        calls: legacy.fake.take(),
        effects: world.effects.splice(0),
        dialogs: legacy.dialogs.splice(0),
        extra: extra === undefined ? undefined : plainValue(extra),
      });
    },
  };
  await scenario.run(driver);
  await golden.settle();
  steps.push({ label: 'end', calls: legacy.fake.take(), effects: world.effects.splice(0), dialogs: legacy.dialogs.splice(0) });
  golden.expectGolden(`${prefix}-${name}`, { steps }, { dir: GOLDENS });
  legacy.close();
}
