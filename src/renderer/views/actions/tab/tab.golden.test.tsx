// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Actions tab (project-actions-view.js: renderProjectActionsTab)
// against its React rewrite: the same canned window.api gives the same body
// (shell, sidebar, runs page, workflow head, workflow file, the gh missing /
// not signed in / empty / error / loading states), the same api calls, run
// menus and timers, at load and after each interaction. Goldens:
// testing/golden/r8/__goldens__/tab-*.json, captured from the legacy view
// (project-actions-view.js, deleted since: the capture test went with it).
// Run: npx vitest run src/renderer/views/actions/tab/tab.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import '../../../../../testing/pull-requests-page-setup';
import { test } from 'vitest';
import { installPullRequestHelpersIn } from '../../pull-requests/legacy-page';
import { installGitGraphDialogsIn } from '../../git-graph/dialogs/legacy-page';
import * as React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { ActionsTab } from './ActionsTab';
import { resetActionsTabState } from './controller';
import { SCENARIOS, NOW, drive } from './scenarios';
import type { Env } from './scenarios';

const require = createRequire(import.meta.url);
const golden = require('../../../../../testing/golden/index.js');

const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r8/__goldens__');
const LEGACY = path.join(import.meta.dirname, '../../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

/** The scripts of the page the tab leans on at call time, as index.html loads them; the Pull Requests view's repositories and notice helpers are tab.ts's (installed per page). */
const HOST_SCRIPTS = ['session-config.js', 'utils.js'];

/** PICONS, which projects-view.js declared: the typed dictionary of src/renderer/ui/icons.ts as a script of the page (R20a). */
function piconsSource(): string {
  return require('../../../../../testing/r20a-islands-classic.js').r20aGlobalsScript(['PICONS']) as string;
}

const PAGE = '<!doctype html><html><head></head><body><div id="git-workspace-view" class="git-workspace-view git-tab-body act-tab-body"></div></body></html>';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`actions tab React equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    resetActionsTabState();
    const menus: unknown[] = [];
    const lastMenu: { label?: string; onClick?: () => void }[] = [];
    const env = golden.createEnv({
      html: PAGE, results: scenario.results, localStorage: scenario.localStorage, time: NOW,
      globals: {
        showContextMenu: (items: { label?: string; danger?: boolean; sep?: boolean; onClick?: () => void }[]) => {
          lastMenu.splice(0, lastMenu.length, ...items);
          menus.push(items.map(item => (item.sep ? { sep: true } : { label: item.label, danger: !!item.danger })));
        },
      },
    });
    const context = env.dom.getInternalVMContext();
    new vm.Script(piconsSource()).runInContext(context);
    await installPullRequestHelpersIn(env.window);
    for (const file of HOST_SCRIPTS) new vm.Script(fs.readFileSync(legacyOrClassic(LEGACY, file), 'utf8'), { filename: file }).runInContext(context);
    installGitGraphDialogsIn(env.window);
    const react: Env & { unmount(): Promise<void> } = await golden.renderReact(
      React.createElement(ActionsTab, { project: scenario.project }), { env, container: '#git-workspace-view' });
    react.menus = menus;
    react.lastMenu = lastMenu;
    const out = await drive(react, name);
    await react.unmount();
    golden.matchGolden(`tab-${name}`, out, { dir: GOLDENS });
  });
}
