// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's ties to the rest of the page (page-deps.ts), made once when the page starts. Only
// islands/index.tsx imports this module, so what it imports closes no cycle.
import { createElement } from 'react';
import { LinkedBadge } from '../project-page/LinkedBadge';
import type { PlanData } from '../project-page/plan-model';
import { showStartItemMenu } from '../project-page/start-menu';
import { prLoadRepositories, prRepoPaths, prSavedRemote, prSaveRemote } from '../pull-requests/tab';
import { openWebPagePanel } from '../web/WebPage';
import { pageDeps } from './page-deps';

// What these modules pass the callees: their own loose types, cast at the edge.
export function installIssuesIsland(): void {
  Object.assign(pageDeps, {
    repoPaths: project => prRepoPaths(project as never),
    loadRepositories: (project, holder) => prLoadRepositories(project as never, holder as never),
    savedRemote: (projectId, path) => prSavedRemote(projectId, path),
    saveRemote: (projectId, path, remote) => prSaveRemote(projectId, path, remote),
    startMenu: (project, item, anchor) => showStartItemMenu(project as never, 'issues', item.itemText, item.prompt, anchor),
    openHere: (url, title) => { openWebPagePanel({ url, title }); },
    Badge: ({ links, itemText }) => createElement(LinkedBadge, { data: { links } as unknown as PlanData, kind: 'issues', text: itemText }),
  } satisfies typeof pageDeps);
}
