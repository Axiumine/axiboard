// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The whole Actions tab (renderProjectActionsTab: the tab with the run, job
// and Management pages wired into it) against the goldens of the legacy view,
// the three scripts project-actions-view.js, actions-run-view.js and
// actions-manage-view.js together (deleted since): the same canned window.api gives the same
// body, dialogs, menus and api calls across the flows of wired-scenarios.ts.
// Goldens: testing/golden/r8/__goldens__/wired-*.json.
// Run: npx vitest run src/renderer/views/actions/wired.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import '../../../../testing/pull-requests-page-setup';
import { test } from 'vitest';
import * as React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import * as gitGraphRender from '../git-graph/render';
import { resetActionsTabState } from './tab/controller';
import { installPullRequestHelpersIn } from '../pull-requests/legacy-page';
import { installGitGraphDialogsIn } from '../git-graph/dialogs/legacy-page';
import { WiredActionsTab } from './wired';
import { SCENARIOS, NOW, drive } from './wired-scenarios';
import type { WiredEnv } from './wired-scenarios';

const require = createRequire(import.meta.url);
// git-graph-render.js's functions (render.ts since R12a), run against the page's globals.
const { installGitGraphRender } = require('../../../../testing/git-graph-render-vm.js') as { installGitGraphRender(context: unknown, render: unknown): unknown };
const golden = require('../../../../testing/golden/index.js');

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r8/__goldens__');
const LEGACY = path.join(import.meta.dirname, '../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

/** The scripts of the page the tab leans on at call time (the Pull Requests view's repositories and notice helpers, the dialogs). */
// The Pull Requests view's helpers the tab borrows (prRelative, prNoticeHtml, prLoadRepositories…) are tab.ts's, installed per page.
const HOST_SCRIPTS = ['session-config.js', 'utils.js'];

/** PICONS, which projects-view.js declared: the typed dictionary of src/renderer/ui/icons.ts as a script of the page (R20a). */
function piconsSource(): string {
  return require('../../../../testing/r20a-islands-classic.js').r20aGlobalsScript(['PICONS']) as string;
}

const PAGE = '<!doctype html><html><head></head><body><div id="git-workspace-view" class="git-workspace-view git-tab-body act-tab-body"></div></body></html>';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`actions tab wired React equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    resetActionsTabState();
    const menus: unknown[] = [];
    const lastMenu: { label?: string; onClick?: () => void }[] = [];
    const env = golden.createEnv({
      html: PAGE, results: scenario.results, localStorage: scenario.localStorage, time: NOW,
      globals: {
        // Nothing else is on screen: the tab is the one the page shows (the old tab took a page without these as that).
        selectedProject: () => scenario.project,
        projectTab: () => 'git',
        projectGitView: () => 'actions',
        showContextMenu: (items: { label?: string; danger?: boolean; sep?: boolean; disabled?: boolean; onClick?: () => void }[]) => {
          lastMenu.splice(0, lastMenu.length, ...items);
          menus.push(items.map(item => (item.sep ? { sep: true } : { label: item.label, danger: !!item.danger, disabled: !!item.disabled })));
        },
      },
    });
    const context = env.dom.getInternalVMContext();
    new vm.Script(piconsSource()).runInContext(context);
    await installPullRequestHelpersIn(env.window);
    installGitGraphRender(env.window, gitGraphRender);
    for (const file of HOST_SCRIPTS) new vm.Script(fs.readFileSync(legacyOrClassic(LEGACY, file), 'utf8'), { filename: file }).runInContext(context);
    installGitGraphDialogsIn(env.window);
    const body = env.window.document.getElementById('git-workspace-view');
    const react: WiredEnv & { unmount(): Promise<void> } = await golden.renderReact(
      React.createElement(WiredActionsTab, { project: scenario.project, body }), { env, container: '#git-workspace-view' });
    react.menus = menus;
    react.lastMenu = lastMenu;
    const out = await drive(react, name);
    await react.unmount();
    golden.matchGolden(`wired-${name}`, out, { dir: GOLDENS });
  });
}
