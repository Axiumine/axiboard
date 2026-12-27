// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's ties to the rest of the page (page-deps.ts), made once when the page starts. Only
// islands/index.tsx imports this module, so what it imports closes no cycle.
import { createElement } from 'react';
import { LinkedBadge } from '../project-page/LinkedBadge';
import { showStartItemMenu } from '../project-page/start-menu';
import { prLoadRepositories, prRepoPaths, prSavedRemote, prSaveRemote } from '../pull-requests/tab';
import { openWebPagePanel } from '../web/WebPage';
import { pageDeps } from './page-deps';
import type { IssuesProject, IssuesRepository } from './page-deps';

/**
 * The page's functions as the view calls them. The project the Git tab hands the view is the tree's own, which these take
 * whole: a method's parameter is not held to the view's narrower type.
 */
interface PageCalls {
  repoPaths(project: IssuesProject): string[];
  loadRepositories(project: IssuesProject, holder: { repositories: IssuesRepository[] | null }): Promise<void>;
  startItemMenu(project: IssuesProject, item: { kind: string; itemText: string; prompt: string }, anchor: Element): void;
}

export function installIssuesIsland(): void {
  const calls: PageCalls = { repoPaths: prRepoPaths, loadRepositories: prLoadRepositories, startItemMenu: showStartItemMenu };
  Object.assign(pageDeps, {
    repoPaths: (project) => calls.repoPaths(project),
    loadRepositories: (project, holder) => calls.loadRepositories(project, holder),
    savedRemote: (projectId, path) => prSavedRemote(projectId, path),
    saveRemote: (projectId, path, remote) => prSaveRemote(projectId, path, remote),
    startMenu: (project, item, anchor) => calls.startItemMenu(project, { kind: 'issues', itemText: item.itemText, prompt: item.prompt }, anchor),
    openHere: (url, title) => {
      openWebPagePanel({ url, title });
    },
    // The badge reads the links only: the plan's paths are not asked for.
    Badge: ({ links, itemText }) => createElement(LinkedBadge, { data: { links, trackerPath: '', planPath: '', todosPath: '' }, kind: 'issues', text: itemText }),
  } satisfies typeof pageDeps);
}
