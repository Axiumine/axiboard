// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The body of the Git and Mercurial tabs, on the project's page and in its windows.
import { projectForTab } from '../git-workspace/vcs-scope';
import type { ProjectWindowInfo } from './project-window';
import { call } from './shell-page';
import { own } from './shell-calls';
import type { ShellProject } from './shell-state';
import { tabWithRepo } from './vcs-presence';

/** The tab to draw: the one kept for the project, or the other of Git and Mercurial when it lost that one. */
export function shownTab(project: ShellProject): string {
  const tab = call.projectTab(project);
  const shown = tabWithRepo(project.id, tab);
  if (shown !== tab) call.setProjectTab(project, shown);
  return shown;
}

export function renderVcsBody(project: ShellProject, body: HTMLElement, { tab, win }: { tab: string; win: ProjectWindowInfo | null | undefined }): void {
  const scoped = projectForTab(project, tab);
  if (win?.compare) own.renderGitCompareWindow(scoped, body);
  else if (win?.file) own.renderGitFileWindow(scoped, body);
  else if (win?.changes) own.renderGitChangesWindow(scoped, body);
  else call.renderProjectGitWorkspace(scoped, body);
}
