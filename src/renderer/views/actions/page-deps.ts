// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Actions view calls outside its own folder: the context menu, the project page's
// selection, the Git workspace's helpers, the web panel, and the Pull Requests view's helpers (its
// relative time, its saved remote and repository list, its menus), imported from the modules that
// define them. The modules of this folder call them as pageDeps.X(...), looked up when used (the
// views import each other in a cycle), so a test can stand in for one (testing/actions-page.ts
// and the Actions golden tests point a key at their stub, and put it back).
import { showContextMenu } from '../../ui/context-menu';
import { gitGraphState } from '../git-graph/state';
import { gitTabState, projectGitView, renderProjectGitWorkspace, setProjectGitView } from '../git-workspace/workspace';
import { projectHelpers } from '../projects/helpers-island';
import {
  prCloseFilterMenu, prLoadRepositories, prOpenCheckMenu, prRelative, prRepoPaths, prSameSet, prSavedRemote, prSaveRemote, prTabState,
} from '../pull-requests/tab';
import { openWebPagePanel } from '../web/WebPage';

export interface ActionsPageDeps {
  showContextMenu(...args: Parameters<typeof showContextMenu>): unknown;
  selectedProject(): { id?: string } | null | undefined;
  projectTab(project: { id?: string }): unknown;
  projectGitView(project: Parameters<typeof projectGitView>[0]): unknown;
  setProjectGitView(project: Parameters<typeof setProjectGitView>[0], view: string): unknown;
  renderProjectGitWorkspace(project: Parameters<typeof renderProjectGitWorkspace>[0], body: HTMLElement): unknown;
  gitTabState(projectId: string): { selectedRepo: string | null };
  gitGraphState(projectId: string): { selectedRepo: string | null };
  openWebPagePanel(options: { url: string; title: string }): unknown;
  prTabState(projectId: string): { selectedRepo: string | null };
  prSavedRemote(projectId: string, path: string): string | null;
  prSaveRemote(projectId: string, path: string, remote: string): unknown;
  prRelative(iso: string | null | undefined, now: Date): string;
  prRepoPaths(project: Parameters<typeof prRepoPaths>[0]): string[];
  prSameSet(a: string[], b: string[]): boolean;
  prLoadRepositories(...args: Parameters<typeof prLoadRepositories>): Promise<void>;
  prCloseFilterMenu(): unknown;
  prOpenCheckMenu(button: HTMLElement, id: string, fill: (menu: HTMLElement) => void): HTMLElement | null;
}

export const pageDeps: ActionsPageDeps = {
  showContextMenu: (items, position) => showContextMenu(items, position),
  selectedProject: () => projectHelpers().selectedProject(),
  projectTab: (project) => projectHelpers().projectTab(project),
  projectGitView: (project) => projectGitView(project),
  setProjectGitView: (project, view) => setProjectGitView(project, view),
  renderProjectGitWorkspace: (project, body) => renderProjectGitWorkspace(project, body),
  gitTabState: (projectId) => gitTabState(projectId),
  gitGraphState: (projectId) => gitGraphState(projectId),
  openWebPagePanel: (options) => openWebPagePanel(options),
  prTabState: (projectId) => prTabState(projectId),
  prSavedRemote: (projectId, path) => prSavedRemote(projectId, path),
  prSaveRemote: (projectId, path, remote) => prSaveRemote(projectId, path, remote),
  prRelative: (iso, now) => prRelative(iso, now),
  prRepoPaths: (project) => prRepoPaths(project),
  prSameSet: (a, b) => prSameSet(a, b),
  prLoadRepositories: (project, state) => prLoadRepositories(project, state),
  prCloseFilterMenu: () => prCloseFilterMenu(),
  prOpenCheckMenu: (button, id, fill) => prOpenCheckMenu(button, id, fill),
};
