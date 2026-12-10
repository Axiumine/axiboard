// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy Worktrees dialogs (src/renderer/legacy/project-worktrees-view.js:
// wtFormDialog, wtLockDialog, wtMoveDialog, wtRemoveDialog,
// wtForceDeleteBranchDialog) into testing/golden/r7/__goldens__/worktrees-dialogs-*.json:
// per scenario, the dialog's normalized HTML after each step, the window.api calls,
// what the tab was told (notice, reload), and what the dialog resolved with.
// Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r7/worktrees-dialogs.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { PROJECT, REPO, SCENARIOS } from './worktrees-dialogs.fixtures';
import type { Driver, OpenArgs, Setup } from './worktrees-dialogs.fixtures';

const require = createRequire(__filename);
const golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
// Without the legacy file (removed by R7 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'project-worktrees-view.js'));

/** From the first `start` to the first `end` after it, of projects-view.js (too big to load whole). */
function block(start: string, end: string): string {
  const text = fs.readFileSync(legacyOrClassic(legacyDir, 'projects-view.js'), 'utf8');
  const from = text.indexOf(start);
  return text.slice(from, text.indexOf(end, from) + end.length);
}

const PAGE = '<!doctype html><html><body><script src="session-config.js"></script><script src="utils.js"></script><script src="project-worktrees-view.js"></script></body></html>';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`worktrees dialogs legacy golden: ${name}`, { skip }, async () => {
    const legacy = await golden.loadLegacy({
      html: PAGE, results: scenario.results, time: Date.UTC(2026, 0, 1, 12),
      beforeScripts: (env: { dom: { getInternalVMContext(): vm.Context } }) => {
        const context = env.dom.getInternalVMContext();
        new vm.Script(block('function pathBasename(', '\n}\n')).runInContext(context);
        new vm.Script(block('function dialogListHtml(', '\n}\n')).runInContext(context);
      },
    });
    const win = legacy.window as unknown as Record<string, (...args: unknown[]) => unknown>;
    const effects: unknown[] = [];
    // What the tab owns, recorded instead of run (the tab is not on screen).
    win.wtSetNotice = (project: unknown, notice: unknown) => { effects.push({ notice }); };
    win.wtReload = async () => { effects.push({ reload: true }); };
    let live = new Map<string, unknown[]>();
    win.wtSessionsByWorktree = () => live;
    let pending: Promise<unknown> | null = null;
    const steps: unknown[] = [];
    const state = () => win.wtTabState(PROJECT.id) as unknown as { dialogOpen: boolean; repositories: unknown; settings: unknown };

    const driver: Driver = {
      setup(s: Setup) {
        live = new Map(Object.entries(s.live || {}));
        Object.assign(state(), { repositories: [REPO], settings: s.settings || null });
      },
      open(args: OpenArgs) {
        const f = win;
        const project = PROJECT;
        if (args.kind === 'form') pending = f.wtFormDialog(args.options) as Promise<unknown>;
        else if (args.kind === 'lock') pending = f.wtLockDialog(project, args.wt) as Promise<unknown>;
        else if (args.kind === 'move') pending = f.wtMoveDialog(project, args.wt) as Promise<unknown>;
        else if (args.kind === 'remove') pending = f.wtRemoveDialog(project, REPO, args.wt) as Promise<unknown>;
        else pending = f.wtForceDeleteBranchDialog(project, REPO, args.branch, args.why) as Promise<unknown>;
      },
      click: sel => legacy.click(sel),
      input: (sel, value) => legacy.input(sel, value),
      keydown: (sel, key) => legacy.keydown(sel, key),
      check: (sel, on) => legacy.run((w: Window & typeof globalThis) => {
        const el = w.document.querySelector(sel) as HTMLInputElement;
        el.checked = on;
        el.dispatchEvent(new w.Event('change', { bubbles: true }));
      }),
      settle: () => golden.settle(),
      snap(label) {
        const overlay = legacy.document.querySelector('.add-project-overlay');
        const active = legacy.document.activeElement as HTMLElement | null;
        steps.push({
          label,
          html: overlay ? legacy.html('.add-project-overlay') : null,
          calls: legacy.fake.take(),
          effects: effects.splice(0),
          dialogOpen: state().dialogOpen,
          focus: active && active !== legacy.document.body ? (active.id || active.className) : null,
          overlays: legacy.document.querySelectorAll('.add-project-overlay').length,
        });
      },
      async result() { await golden.settle(); return pending; },
    };
    // The page opens with a tab state for the project, as the tab makes it.
    driver.setup({});
    await scenario.run(driver);
    await golden.settle();
    const result = await driver.result();
    steps.push({ label: 'end', calls: legacy.fake.take(), effects: effects.splice(0), dialogOpen: state().dialogOpen, overlays: legacy.document.querySelectorAll('.add-project-overlay').length });
    golden.expectGolden(`worktrees-dialogs-${name}`, { steps, result }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
