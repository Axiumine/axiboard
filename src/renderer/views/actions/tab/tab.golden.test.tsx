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
import { ActionsTab } from './ActionsTab';
import { resetActionsTabState } from './controller';
import { pageDeps } from '../page-deps';
import { SCENARIOS, NOW, drive } from './scenarios';
import { golden, piconsSource } from '../../../../../testing/golden-api';
import { legacyOrClassic, runInPage } from '../../../../../testing/actions-classic';

const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r8/__goldens__');
const LEGACY = path.join(import.meta.dirname, '../../../legacy');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

/** The scripts of the page the tab leans on at call time, as index.html loads them; the Pull Requests view's repositories and notice helpers are tab.ts's (installed per page). */
const HOST_SCRIPTS = ['session-config.js', 'utils.js'];

const PAGE = '<!doctype html><html><head></head><body><div id="git-workspace-view" class="git-workspace-view git-tab-body act-tab-body"></div></body></html>';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`actions tab React equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    resetActionsTabState();
    pageDeps.prSavedRemote = (_projectId, repoPath) => scenario.savedRemotes?.[repoPath] ?? null;
    const menus: unknown[] = [];
    const lastMenu: { label?: string; onClick?: () => void }[] = [];
    const env = golden.createEnv({
      html: PAGE,
      results: scenario.results,
      time: NOW,
      globals: {
        showContextMenu: (items: { label?: string; danger?: boolean; sep?: boolean; onClick?: () => void }[]) => {
          lastMenu.splice(0, lastMenu.length, ...items);
          menus.push(items.map((item) => (item.sep ? { sep: true } : { label: item.label, danger: !!item.danger })));
        },
      },
    });
    runInPage(env, piconsSource());
    await installPullRequestHelpersIn(env.window);
    for (const file of HOST_SCRIPTS) runInPage(env, fs.readFileSync(legacyOrClassic(LEGACY, file), 'utf8'), file);
    installGitGraphDialogsIn(env.window);
    const react = Object.assign(await golden.renderReact(React.createElement(ActionsTab, { project: scenario.project }), { env, container: '#git-workspace-view' }), { menus, lastMenu });
    const out = await drive(react, name);
    await react.unmount();
    golden.matchGolden(`tab-${name}`, out, { dir: GOLDENS });
  });
}
