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

/** What these modules pass the callees: their own loose types, cast at the edge. */
type Loose = never;

export interface ActionsPageDeps {
  showContextMenu(items: unknown, position: unknown): unknown;
  selectedProject(): { id?: string } | null | undefined;
  projectTab(project: unknown): unknown;
  projectGitView(project: unknown): unknown;
  setProjectGitView(project: unknown, view: string): unknown;
  renderProjectGitWorkspace(project: unknown, body: Element): unknown;
  gitTabState(projectId: string): { selectedRepo: string | null };
  gitGraphState(projectId: string): { selectedRepo: string | null };
  openWebPagePanel(options: { url: string; title: string }): unknown;
  prTabState(projectId: string): { selectedRepo: string | null };
  prSavedRemote(projectId: string, path: string): string | null;
  prSaveRemote(projectId: string, path: string, remote: string): unknown;
  prRelative(iso: string | null | undefined, now: Date): string;
  prRepoPaths(project: unknown): string[];
  prSameSet(a: string[], b: string[]): boolean;
  prLoadRepositories(project: unknown, state: unknown): Promise<void>;
  prCloseFilterMenu(): unknown;
  prOpenCheckMenu(button: HTMLElement, id: string, fill: (menu: HTMLElement) => void): HTMLElement | null;
}

export const pageDeps: ActionsPageDeps = {
  showContextMenu: (items, position) => showContextMenu(items as Loose, position as Loose),
  selectedProject: () => projectHelpers().selectedProject(),
  projectTab: (project) => projectHelpers().projectTab(project as Loose),
  projectGitView: (project) => projectGitView(project as Loose),
  setProjectGitView: (project, view) => setProjectGitView(project as Loose, view),
  renderProjectGitWorkspace: (project, body) => renderProjectGitWorkspace(project as Loose, body as HTMLElement),
  gitTabState: (projectId) => gitTabState(projectId) as unknown as { selectedRepo: string | null },
  gitGraphState: (projectId) => gitGraphState(projectId) as unknown as { selectedRepo: string | null },
  openWebPagePanel: (options) => openWebPagePanel(options),
  prTabState: (projectId) => prTabState(projectId) as unknown as { selectedRepo: string | null },
  prSavedRemote: (projectId, path) => prSavedRemote(projectId, path) as string | null,
  prSaveRemote: (projectId, path, remote) => prSaveRemote(projectId, path, remote),
  prRelative: (iso, now) => prRelative(iso, now),
  prRepoPaths: (project) => prRepoPaths(project as Loose),
  prSameSet: (a, b) => prSameSet(a, b),
  prLoadRepositories: (project, state) => prLoadRepositories(project as Loose, state as Loose),
  prCloseFilterMenu: () => prCloseFilterMenu(),
  prOpenCheckMenu: (button, id, fill) => prOpenCheckMenu(button, id, fill) as HTMLElement | null,
};
