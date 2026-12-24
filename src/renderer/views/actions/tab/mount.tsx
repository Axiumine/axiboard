// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab as the Git tab calls it: renderProjectActionsTab(project,
// body) draws it into the Git workspace's body, openActionsRun(project, ...)
// opens a run or a job in it (from a pull request's checks, a deployment's
// log). The island publishes both (views/actions/island.ts).
import { pageDeps } from '../page-deps';
import { mountIsland, unmountIsland } from '../../../app/mount';
import { WiredActionsTab } from '../wired';
import type { ActionsTabProps } from './ActionsTab';
import { actTabState, ActionsTabController } from './controller';
import type { Page, Project } from './types';

export const ACTIONS_BODY_CLASS = 'git-workspace-view git-tab-body act-tab-body';

/** The body each project's tab was last drawn into: a new body (the Git workspace draws itself again) retires the old one. */
const bodies = new Map<string, HTMLElement>();

/** renderProjectActionsTab(project, body): the tab in the Git workspace's body, started afresh as the legacy view painted it afresh. */
export function renderProjectActionsTab(project: Project, body: HTMLElement, props: Omit<ActionsTabProps, 'project'> = {}): void {
  body.className = ACTIONS_BODY_CLASS;
  for (const [id, old] of bodies) {
    if (old === body || (id !== project.id && old.isConnected)) continue;
    unmountIsland(old);
    bodies.delete(id);
  }
  bodies.set(project.id, body);
  mountIsland(body, <WiredActionsTab project={project} body={body} {...props} />, { sync: true });
}

/** The page where the Actions view opens in a repository: a run or one of its jobs, over the page the user left there. */
export function turnToRun(project: Project, repoPath: string, page: Extract<Page, { kind: 'run' | 'job' }>): void {
  const data = new ActionsTabController(project).repoData(repoPath);
  data.stack.push(data.page);
  data.page = page;
}

/** Open a run (or one of its jobs) in the Actions view: from a pull request's checks, a deployment's log. */
export function openActionsRun(project: Project | null, { repoPath = null, runId, jobId = null, attempt = null }: { repoPath?: string | null; runId?: number | string; jobId?: number | string | null; attempt?: number | null } = {}): void {
  if (!project || !runId) return;
  const state = actTabState(project.id);
  if (repoPath) state.selectedRepo = repoPath;
  const repo = repoPath || state.selectedRepo;
  if (repo) {
    turnToRun(project, repo, jobId
      ? { kind: 'job', runId: Number(runId), jobId: Number(jobId), attempt }
      : { kind: 'run', runId: Number(runId), attempt, tab: 'summary' });
  }
  pageDeps.setProjectGitView(project, 'actions');
  const workspace = document.querySelector<HTMLElement>('.git-workspace-body');
  if (workspace) pageDeps.renderProjectGitWorkspace(project, workspace);
}
