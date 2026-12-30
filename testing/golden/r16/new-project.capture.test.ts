// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy New project dialog (src/renderer/legacy/projects-view.js:
// slugifyClient, npChecklist, showNewProjectDialog) into
// testing/golden/r16/__goldens__/new-project-*.json: per scenario
// (new-project.fixtures.ts), the dialog's normalized HTML after each step, the
// window.api calls, what it asked of the page (projectsUi, setProjectTab,
// loadProjects, the Projects tab, alert), and the focused element.
// Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r16/new-project.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { PAGE_BODY, SCENARIOS, makeHost } from './new-project.fixtures';
import type { Driver, PageSetup } from './new-project.fixtures';
import type { Golden } from '../types';
import { must } from '../../must';

const require = createRequire(__filename);
const golden: Golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic }: { legacyOrClassic(dir: string, ...parts: string[]): string } = createRequire(import.meta.url)('../../classic/pages.js');
const projectsView = legacyOrClassic(legacyDir, 'projects-view.js');
// Without the legacy function (removed by R16 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(projectsView) || !fs.readFileSync(projectsView, 'utf8').includes('function showNewProjectDialog(');

/** From the first `start` to the first `end` after it, of projects-view.js (too big to load whole). */
function block(start: string, end: string): string {
  const text = fs.readFileSync(projectsView, 'utf8');
  const from = text.indexOf(start);
  return text.slice(from, text.indexOf(end, from) + end.length);
}

const hasDialog = (w: object): w is { showNewProjectDialog(o?: unknown): unknown } => 'showNewProjectDialog' in w;
const hasSlugify = (w: object): w is { slugifyClient(name: unknown): string } => 'slugifyClient' in w;
const isCheckable = (el: Element): el is HTMLInputElement => 'checked' in el;
const isFocusable = (el: Element): el is HTMLElement => 'focus' in el;

const PAGE = `<!doctype html><html><body>${PAGE_BODY}<script src="session-config.js"></script><script src="utils.js"></script></body></html>`;

for (const [name, build] of Object.entries(SCENARIOS)) {
  test(`new project dialog legacy golden: ${name}`, { skip }, async () => {
    const { results, run } = build();
    const effects: unknown[] = [];
    const host = makeHost(effects);
    const legacy = await golden.loadLegacy({
      html: PAGE,
      results,
      time: Date.UTC(2026, 0, 1, 12),
      globals: { ...host },
      beforeScripts: (env) => {
        const context = env.dom.getInternalVMContext();
        // The classic script the page loads before the dialog: the model main shares with it.
        const model: unknown = require('../../../src/common/new-project-model.ts');
        Object.assign(env.dom.window, { NewProjectModel: model });
        new vm.Script(block('function pathBasename(', '\n}\n')).runInContext(context);
        new vm.Script(block('const PICONS = {', '\n};\n')).runInContext(context);
        new vm.Script(block('function slugifyClient(', '\n}\n') + '\n' + block('function npChecklist(', '\n}\n') + '\n' + block('const NP_REPO_KINDS', '\n') + '\n' + block('async function showNewProjectDialog(', '\n}\n')).runInContext(context);
      },
    });
    const win = legacy.window;
    const tab = legacy.document.querySelector('.sidebar-tab');
    tab?.addEventListener('click', () => {
      effects.push({ projectsTabClicked: true });
    });
    const steps: unknown[] = [];

    const pick = (selector: string, nth = 0): Element => {
      const el = Array.from(legacy.document.querySelectorAll(selector)).at(nth);
      if (!el) throw new Error(`nothing matches ${selector} (${nth})`);
      return el;
    };
    const driver: Driver = {
      setup(s: PageSetup) {
        if (s.activeTab !== undefined) win.activeTab = s.activeTab;
        if (s.projectsTab === false) legacy.document.querySelector('.sidebar-tab')?.remove();
      },
      open: (options) =>
        legacy.run((w) => {
          if (!hasDialog(w)) throw new TypeError('showNewProjectDialog is not on the page');
          w.showNewProjectDialog(options);
        }),
      click: async (sel, nth = 0) => {
        await legacy.click(pick(sel, nth));
      },
      input: async (sel, value, nth = 0) => {
        await legacy.input(pick(sel, nth), value);
      },
      check: async (sel, on, nth = 0) => {
        const el = pick(sel, nth);
        if (!isCheckable(el)) throw new TypeError(`${sel} (${nth}) has no checked state`);
        if (el.checked !== on) await legacy.click(el);
      },
      keydown: async (sel, key) => {
        await legacy.keydown(sel, key);
      },
      focus: async (sel) => {
        const el = pick(sel);
        if (!isFocusable(el)) throw new TypeError(`${sel} cannot take the focus`);
        el.focus();
      },
      act: async (fn) => {
        await legacy.run(() => {
          fn();
        });
      },
      settle: () => golden.settle(),
      snap(label) {
        const overlay = legacy.document.querySelector('.add-project-overlay');
        const active = legacy.document.activeElement;
        steps.push({
          label,
          html: overlay ? legacy.html('.add-project-overlay') : null,
          calls: legacy.fake.take(),
          effects: effects.splice(0),
          dialogs: legacy.dialogs.splice(0),
          selectedProject: host.projectsUi.selectedProjectId,
          focus: active && active !== legacy.document.body ? active.id || active.className : null,
          overlays: legacy.document.querySelectorAll('.add-project-overlay').length,
        });
      },
    };
    await run(driver);
    await golden.settle();
    steps.push({ label: 'end', calls: legacy.fake.take(), effects: effects.splice(0), dialogs: legacy.dialogs.splice(0), overlays: legacy.document.querySelectorAll('.add-project-overlay').length });
    if (legacy.errors.length) throw must(legacy.errors[0], 'the first error of the page');
    golden.expectGolden(`new-project-${name}`, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}

test('slugifyClient legacy golden', { skip }, async () => {
  const legacy = await golden.loadLegacy({
    html: '<!doctype html><html><body></body></html>',
    time: Date.UTC(2026, 0, 1, 12),
    beforeScripts: (env) => {
      new vm.Script(block('function slugifyClient(', '\n}\n')).runInContext(env.dom.getInternalVMContext());
    },
  });
  if (!hasSlugify(legacy.window)) throw new TypeError('slugifyClient is not on the page');
  const slugify = legacy.window.slugifyClient;
  const inputs: unknown[] = ['My Project', '  Hello,   World!  ', 'ÄÖÜ ß', '', null, undefined, 0, 'a'.repeat(80), `${'ab-'.repeat(25)}x`, '---', 'Crème brûlée 2', 'a/b\\c', `${'a'.repeat(59)} b`];
  golden.expectGolden('new-project-slugify', { cases: inputs.map((value) => ({ input: value === undefined ? '[undefined]' : value, slug: slugify(value) })) }, { dir: path.join(__dirname, '__goldens__') });
  legacy.close();
});
