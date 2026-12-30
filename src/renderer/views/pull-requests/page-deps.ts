// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Pull Requests view calls outside its own folder: the context menu, the project page's
// selection, the Git workspace's helpers, the Git Graph's repository list, the web panel and the
// Actions run opener, imported from the modules that define them. The modules of this folder call
// them as pageDeps.X(...), looked up when used, so a test
// can stand in for one (testing/pull-requests-vm.js and testing/pr-page.ts point a key at the
// stub the test put on its page, and put it back).
import { PICONS } from '../../ui/icons';
import { showContextMenu } from '../../ui/context-menu';
import { fileIconHtml } from '../../ui/file-icons';
import type { openActionsRun } from '../actions/tab/mount';
import { projectGitView } from '../git-workspace/workspace';
import { gitGraphLoadRepositories, gitGraphRepoList } from '../git-graph/data';
import { gitGraphSortRepositories } from '../git-graph/settings/settings';
import { gitGraphState } from '../git-graph/state';
import { pathBasename } from '../projects/helpers';
import { projectHelpers } from '../projects/helpers-island';
import { openWebPagePanel } from '../web/WebPage';
import type { MenuEntry, MenuPosition } from '../../ui/menu-model';
import type { GgProject, GgRepo } from '../git-graph/types';
import type { Project } from './tab';

/** The loader fills what it is given and reads none of it: a holder of the list is enough. */
interface RepositoryLoader {
  load(project: GgProject, holder: { repositories?: GgRepo[] | null }): Promise<unknown>;
}

export interface PrPageDeps {
  PICONS(): Record<string, ((size?: number) => string) | undefined>;
  showContextMenu(items: readonly MenuEntry[], position: MenuPosition): unknown;
  selectedProject(): Project | null | undefined;
  projectTab(project: Project): unknown;
  projectGitView(project: Project): unknown;
  pathBasename(path: string): string;
  fileIconHtml(name: string): string;
  openWebPagePanel(options: { url: string; title: string }): unknown;
  openActionsRun(project: Project, target: { repoPath: string; runId: number; jobId: number | null }): unknown;
  /** The menu that starts a session on something of a pull request (island.ts sets it, to close no cycle). */
  startMenu(project: Project, item: { kind: string; itemText: string; prompt: string }, anchor: Element): void;
  gitGraphRepoList(project: Project): { path: string }[];
  gitGraphLoadRepositories(project: Project, holder: { repositories?: GgRepo[] }): Promise<void>;
  gitGraphSortRepositories(repos: GgRepo[], order?: string): GgRepo[];
  gitGraphState(projectId: string): { repositoryDropdownOrder?: string; selectedRepo?: string | null };
}

// The Actions view shows the run, and it imports this view: it is given here by app/wire/git.ts.
let runOpener: typeof openActionsRun | null = null;

export function setActionsRunOpener(given: typeof openActionsRun): void {
  runOpener = given;
}

const absent = (): void => {};

export const pageDeps: PrPageDeps = {
  startMenu: absent,
  PICONS: () => PICONS,
  showContextMenu: (items, position) => showContextMenu(items, position),
  selectedProject: () => projectHelpers().selectedProject(),
  projectTab: (project) => projectHelpers().projectTab(project),
  projectGitView: (project) => projectGitView(project),
  pathBasename: (path) => pathBasename(path),
  fileIconHtml: (name) => fileIconHtml(name),
  openWebPagePanel: (options) => openWebPagePanel(options),
  openActionsRun: (project, target) => {
    if (!runOpener) throw new ReferenceError('the run opener of the pull requests is not wired');
    runOpener(project, target);
  },
  gitGraphRepoList: (project) => gitGraphRepoList(project),
  gitGraphLoadRepositories: async (project, holder) => {
    // gitGraphLoadRepositories fills the state it is given; the view reads the list from it.
    const loader: RepositoryLoader = { load: gitGraphLoadRepositories };
    await loader.load(project, holder);
  },
  gitGraphSortRepositories: (repos, order) => gitGraphSortRepositories(repos, order),
  gitGraphState: (projectId) => gitGraphState(projectId),
};

export { pageHas } from './page-has';
