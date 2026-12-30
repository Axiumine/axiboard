// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab as a whole, wired (worktrees-tab.tsx installed by island.ts,
// its names published by testing/page-names) against the goldens captured from the legacy tab
// (testing/golden/r7/worktrees-tab.capture.test.ts): the same page (index.html's
// supporting scripts, without project-worktrees-view.js and git-repo-tabs.js),
// the same scenarios, the same view HTML, window.api calls, menus, dialogs and
// tab state after each step.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-tab
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, describe, expect, test, vi } from 'vitest';

// The tab opens its dialogs through imports: they are replaced by the page's stand-ins, which record
// the calls by name (the golden page defines them on its window); the action dialogs are replaced on
// the tab's instance in the scenario below.
const hoisted = vi.hoisted(() => {
  const state = { win: null as Record<string, unknown> | null };
  const standIn =
    (name: string, count: number) =>
    (...args: unknown[]): unknown => {
      const stub = state.win?.[name];
      return typeof stub === 'function' ? Reflect.apply(stub, state.win, args.slice(0, count)) : undefined;
    };
  return { state, standIn };
});
const { standIn } = hoisted;
vi.mock('./worktrees-changes-dialog', async (importActual) => ({
  ...(await importActual<typeof import('./worktrees-changes-dialog')>()),
  wtChangesDialog: hoisted.standIn('wtChangesDialog', 3),
}));
vi.mock('./worktrees-create-dialog', async (importActual) => ({
  ...(await importActual<typeof import('./worktrees-create-dialog')>()),
  wtCreateDialog: hoisted.standIn('wtCreateDialog', 2),
}));
import path from 'node:path';
import * as React from 'react';
import { SCENARIOS } from '../../../../testing/golden/r7/worktrees-tab.fixtures';
import { TIME, beforeScripts, createAnswers, createDriver, pageHtml, results } from '../../../../testing/golden/r7/worktrees-tab.page';
import { installRepoTabs, installWorktreesTab } from './island';
import { installWorktreesTab as publishWorktreesNames } from '../../../../testing/page-names/views/worktrees/island';
import { wtActionDialogs } from './wt-actions';
import { pointWorktreesPageFrom, resetWorktreesPage } from '../../../../testing/worktrees-page';
import { golden } from '../../../../testing/golden-api';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireProjects();
wireShell();

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r7/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

/** The scenario's project: p1, p2... in the order of SCENARIOS, whichever runs. */
const projectIdOf = (name: string) => `p${Object.keys(SCENARIOS).indexOf(name) + 1}`;
describe('worktrees tab, React against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      const answers = createAnswers();
      const page = await golden.loadLegacy({ html: pageHtml([]), results: results(answers), time: TIME, beforeScripts });
      const env = await golden.renderReact(React.createElement(React.Fragment), { env: page, lexical: true });
      // icons.js's ICONS, read off globalThis as in the page (where globalThis is the window).
      const icons: unknown = env.window.eval('typeof ICONS === "undefined" ? undefined : ICONS');
      Reflect.set(globalThis, 'ICONS', icons);
      installRepoTabs();
      installWorktreesTab();
      publishWorktreesNames();
      const { driver, steps } = createDriver(env, projectIdOf(name), answers);
      // The twin reads the page's calls through its seams, and the dialogs through the stand-ins.
      hoisted.state.win = env.window;
      pointWorktreesPageFrom(() => env.window);
      const dialogs = wtActionDialogs();
      Reflect.set(dialogs, 'merged', standIn('wtMergedDialog', 2));
      Reflect.set(dialogs, 'prune', standIn('wtPruneDialog', 2));
      Reflect.set(dialogs, 'settings', standIn('wtSettingsDialog', 1));
      await scenario.run(driver);
      await golden.settle();
      driver.snap('end');
      const [failed] = env.errors;
      if (failed) throw failed;
      golden.matchGolden(`worktrees-tab-${name}`, { steps }, { dir: GOLDENS });
      expect(true).toBe(true);
      Reflect.deleteProperty(globalThis, 'ICONS');
      await env.unmount();
    });
  }
});

afterAll(() => {
  hoisted.state.win = null;
  resetWorktreesPage();
});
