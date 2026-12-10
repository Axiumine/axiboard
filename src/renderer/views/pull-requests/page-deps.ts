// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Pull Requests view calls outside its own folder: the context menu, the project page's
// selection, the Git workspace's helpers, the Git Graph's repository list, the web panel and the
// Actions run opener, imported from the modules that define them. The modules of this folder call
// them as pageDeps.X(...), looked up when used (the views import each other in a cycle), so a test
// can stand in for one (testing/pull-requests-vm.js and testing/pr-page.ts point a key at the
// stub the test put on its page, and put it back).
import { PICONS } from '../../ui/icons';
import { showContextMenu } from '../../ui/context-menu';
import { fileIconHtml } from '../../ui/file-icons';
import { openActionsRun } from '../actions/tab/mount';
import { projectGitView } from '../git-workspace/workspace';
import { gitGraphLoadRepositories, gitGraphRepoList } from '../git-graph/data';
import { gitGraphSortRepositories } from '../git-graph/settings/settings';
import { gitGraphState } from '../git-graph/state';
import { pathBasename } from '../projects/helpers';
import { projectHelpers } from '../projects/helpers-island';
import { openWebPagePanel } from '../web/WebPage';

/** What these modules pass the callees: their own loose types, cast at the edge. */
type Loose = never;

export interface PrPageDeps {
  PICONS(): Record<string, ((size?: number) => string) | undefined>;
  showContextMenu(items: unknown, position: unknown): unknown;
  selectedProject(): { id?: string } | null | undefined;
  projectTab(project: unknown): unknown;
  projectGitView(project: unknown): unknown;
  pathBasename(path: string): string;
  fileIconHtml(name: string): string;
  openWebPagePanel(options: { url: string; title: string }): unknown;
  openActionsRun(project: unknown, target: { repoPath: string; runId: number; jobId: number | null }): unknown;
  gitGraphRepoList(project: unknown): { path: string }[];
  gitGraphLoadRepositories(project: unknown, holder: { repositories?: unknown[] }): Promise<void>;
  gitGraphSortRepositories(repos: unknown[], order: string): unknown[];
  gitGraphState(projectId: string): { repositoryDropdownOrder: string; selectedRepo?: string | null };
}

export const pageDeps: PrPageDeps = {
  PICONS: () => PICONS as unknown as ReturnType<PrPageDeps['PICONS']>,
  showContextMenu: (items, position) => showContextMenu(items as Loose, position as Loose),
  selectedProject: () => projectHelpers().selectedProject(),
  projectTab: (project) => projectHelpers().projectTab(project as Loose),
  projectGitView: (project) => projectGitView(project as Loose),
  pathBasename: (path) => pathBasename(path),
  fileIconHtml: (name) => fileIconHtml(name),
  openWebPagePanel: (options) => openWebPagePanel(options),
  openActionsRun: (project, target) => openActionsRun(project as Loose, target),
  gitGraphRepoList: (project) => gitGraphRepoList(project as Loose),
  gitGraphLoadRepositories: async (project, holder) => {
    // gitGraphLoadRepositories fills the state it is given; the view reads the list from it.
    await gitGraphLoadRepositories(project as Loose, holder as Loose);
  },
  gitGraphSortRepositories: (repos, order) => gitGraphSortRepositories(repos as Loose, order),
  gitGraphState: (projectId) => gitGraphState(projectId) as unknown as ReturnType<PrPageDeps['gitGraphState']>,
};

export { pageHas } from './page-has';
export type { PrPageHas } from './page-has';
