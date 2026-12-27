// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's ties to the rest of the page (page-deps.ts), made once when the page starts. Only
// islands/index.tsx imports this module, so what it imports closes no cycle.
import { createElement } from 'react';
import { gitDiffLines } from '../git-workspace/workspace';
import { LinkedBadge } from '../project-page/LinkedBadge';
import type { PlanData } from '../project-page/plan-model';
import { showStartItemMenu } from '../project-page/start-menu';
import { prLoadRepositories, prRepoPaths } from '../pull-requests/tab';
import { openWebPagePanel } from '../web/WebPage';
import { pageDeps } from './page-deps';
import type { GitlabLink, GitlabProject, GitlabRepository } from './page-deps';

/** The page's project, as the Pull Requests' code holds it: what the GitLab views call a project is the same one (the overload says so). */
function prProject(project: GitlabProject): Parameters<typeof prRepoPaths>[0];
function prProject(project: GitlabProject): object {
  return project;
}

/** The page's project, as the start menu holds it. */
function menuProject(project: GitlabProject): Parameters<typeof showStartItemMenu>[0];
function menuProject(project: GitlabProject): object {
  return project;
}

/** The holder of the repositories the Pull Requests' code fills. */
function prHolder(holder: { repositories: GitlabRepository[] | null }): Parameters<typeof prLoadRepositories>[1];
function prHolder(holder: { repositories: GitlabRepository[] | null }): object {
  return holder;
}

/** The plan with only its links, which is all the badge reads. */
function planOf(links: GitlabLink[]): PlanData;
function planOf(links: GitlabLink[]): object {
  return { links };
}

// What these modules pass the callees: their own loose types, adapted at the edge.
export function installGitlabIsland(): void {
  Object.assign(pageDeps, {
    repoPaths: (project) => prRepoPaths(prProject(project)),
    loadRepositories: (project, holder) => prLoadRepositories(prProject(project), prHolder(holder)),
    openHere: (url, title) => {
      openWebPagePanel({ url, title });
    },
    startMenu: (project, kind, item, anchor) => showStartItemMenu(menuProject(project), { kind, itemText: item.itemText, prompt: item.prompt }, anchor),
    SessionBadge: ({ links, kind, text }) => createElement(LinkedBadge, { data: planOf(links), kind, text }),
    gitDiffLines: (diff, options) => gitDiffLines(diff, options),
  } satisfies Partial<typeof pageDeps>);
}
