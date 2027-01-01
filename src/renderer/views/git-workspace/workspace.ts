// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab of a project (project-git-view.js's shell): the repositories on
// top, and under them History (the Git Graph, with its actions) and Worktrees,
// then the views of the service the shown repository is on (shared/src/git-views.ts):
// GitHub's pull requests, issues and Actions, GitLab's merge requests, issues
// and pipelines. And the helpers the other Git views call by their global names: gitTabState, projectGitView, setProjectGitView,
// renderProjectGitWorkspace, gitDiffLines, buildGitChangeTree, gitTreeRows,
// gitChangesConfirm: modules the other Git views import (testing/page-names/views/git-workspace/workspace.ts
// puts them on a test page under their old names); the views they hand a body to and the states they
// read are given by app/wire/git.ts (setGitViews), as those views import this module, and called through pageDeps
// (the tests' seam, testing/git-workspace-vm.js) when used.
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { isGitView } from '../../../../shared/src/git-views';
import type { GitViewId } from '../../../../shared/src/git-views';
import * as RepoSelection from '../../../../shared/src/repo-selection';
import { buildGitChangeTree, gitTreeRows } from '../git-changes/changes-model';
import type { TreeNode, TreeRow } from '../git-changes/changes-model';
import { lateBound } from '../../state/late-bound';
import type { actTabState } from '../actions/tab/controller';
import type { renderProjectActionsTab } from '../actions/tab/mount';
import { gitGraphDropOldAsk } from '../git-graph/asked';
import type { renderProjectGitGraphTab } from '../git-graph/data';
import type { gitGraphState } from '../git-graph/state';
import { gitlabTabState } from '../gitlab/model';
import type { GitlabView } from '../gitlab/model';
import { renderGitlabView } from '../gitlab/mount';
import { issuesTabState } from '../issues/model';
import { renderProjectIssuesTab } from '../issues/mount';
import type { renderProjectPullRequestsTab } from '../pull-requests/tab';
import type { prTabState } from '../pull-requests/tab-model';
import type { renderProjectWorktreesTab } from '../worktrees/worktrees-tab';
import type { wtTabState } from '../worktrees/worktrees-actions';
import { forgesOfRepo, openGitBar, refreshForges } from './bar-state';
import { mountGitWorkspaceShell, openGitChangesConfirmDialog } from './GitWorkspaceParts';
import { listenOnBothWindows } from '../sidebar/owner-document';

// --- The per-project state of the Changes view, shared with the other Git views ---

/** A diff of a file as the Changes view keeps it. */
export interface GitDiffEntry {
  stale?: boolean;
  [field: string]: unknown;
}

export interface GitTabState {
  workspaceView: string;
  repositories: unknown[] | null;
  selectedRepo: string | null;
  selectedRepos?: string[];
  selectedFiles: Map<string, string>; // repo path -> `${side}\0${path}`
  selectionHint: Map<string, { side: string; path: string; index: number }>; // repo path -> where to land after a change
  diffs: Map<string, GitDiffEntry>; // `${repo}\0${side}\0${path}` -> { diff, truncated, diffId, parsed } | { error }
  picked: Map<string, Set<number>>; // same key -> Set of picked line indices
  editors: Map<string, unknown>; // `${repo}\0${path}` -> a file in edit mode (gitStartEdit)
  busy: boolean;
  collapsedFolders: Map<string, Set<string>>; // repo path -> Set of collapsed tree folder keys
  request: number;
  error: string;
}

const projectGitTabState = new Map<string, GitTabState>();

export function gitTabState(projectId: string): GitTabState {
  if (!projectGitTabState.has(projectId)) {
    projectGitTabState.set(projectId, {
      workspaceView: 'history',
      repositories: null,
      selectedRepo: null,
      selectedFiles: new Map(),
      selectionHint: new Map(),
      diffs: new Map(),
      picked: new Map(),
      editors: new Map(),
      busy: false,
      collapsedFolders: new Map(),
      request: 0,
      error: '',
    });
  }
  return present(projectGitTabState.get(projectId), 'state of the Git tab');
}

// --- Views of the workspace ---

// The Changes are the History's Uncommitted Changes (their row opens them):
// 'changes', the view they had, is read as 'history'.
// The views that can show several repositories at once (git-repo-tabs.js).
const GIT_MULTI_REPO_VIEWS = ['history', 'pulls', 'worktrees'];

type ProjectRef = string | { id?: string } | null | undefined;

const projectIdOf = (projectOrId: ProjectRef): string | undefined => (typeof projectOrId === 'string' ? projectOrId : projectOrId?.id);

export function projectGitView(projectOrId: ProjectRef): GitViewId {
  const projectId = projectIdOf(projectOrId);
  const view = projectId && gitTabState(projectId).workspaceView;
  return isGitView(view) ? view : 'history';
}

/** The repository choice a view keeps (each view's own state object). */
interface RepoState {
  selectedRepo?: string | null;
  selectedRepos?: string[] | null;
}

/** A view of the workspace drawn into its body (each view keeps its own project and body types). */
type DrawView = (project: Project, body: HTMLElement) => void;

/** What the views above this module give it: their repository state and their draw. */
export interface GitViews {
  gitGraphState: typeof gitGraphState;
  prTabState: typeof prTabState;
  wtTabState: typeof wtTabState;
  actTabState: typeof actTabState;
  renderProjectWorktreesTab: typeof renderProjectWorktreesTab;
  renderProjectPullRequestsTab: typeof renderProjectPullRequestsTab;
  renderProjectActionsTab: typeof renderProjectActionsTab;
  renderProjectGitGraphTab: typeof renderProjectGitGraphTab;
}

let givenViews: GitViews | null = null;

export function setGitViews(given: GitViews): void {
  givenViews = given;
}

const views = lateBound<GitViews>(() => {
  if (!givenViews) throw new ReferenceError('the views of the Git tab are not wired');
  return givenViews;
});

/**
 * What the workspace asks of the views it holds: each one's repository state and its draw. Called as
 * pageDeps.X(...) so a test can stand in for one (testing/git-workspace-vm.js).
 */
export const pageDeps = {
  gitGraphState: (projectId: string): RepoState => views.gitGraphState(projectId),
  prTabState: (projectId: string): RepoState => views.prTabState(projectId),
  wtTabState: (projectId: string): RepoState => views.wtTabState(projectId),
  actTabState: (projectId: string): RepoState => views.actTabState(projectId),
  issuesTabState: (projectId: string): RepoState => issuesTabState(projectId),
  gitlabTabState: (projectId: string): RepoState => gitlabTabState(projectId),
  renderProjectWorktreesTab: (project: Project, body: HTMLElement): void => views.renderProjectWorktreesTab(project, body),
  renderProjectPullRequestsTab: (project: Project, body: HTMLElement): void => views.renderProjectPullRequestsTab(project, body),
  renderProjectActionsTab: (project: Project, body: HTMLElement): void => views.renderProjectActionsTab(project, body),
  renderProjectIssuesTab: (project: Project, body: HTMLElement): void => renderProjectIssuesTab(project, body),
  renderGitlabView: (project: Project, body: HTMLElement, view: GitlabView): void => renderGitlabView(project, body, view),
  renderProjectGitGraphTab: (project: Project, body: HTMLElement): void => {
    gitGraphDropOldAsk(views.gitGraphState(project.id));
    views.renderProjectGitGraphTab(project, body);
  },
};

/** The repositories a view shows: its list, else the one. */
function shownPaths(state: RepoState): string[] {
  if (Array.isArray(state.selectedRepos)) return state.selectedRepos;
  return state.selectedRepo ? [state.selectedRepo] : [];
}

/**
 * The repositories a view takes from the one the user leaves: the primary
 * always; every repository shown between History, Pull Requests and
 * Worktrees; and a view that shows several keeps its own when it already
 * shows the repository handed over by Changes or Actions.
 */
function gitCarryRepoSelection(from: RepoState | undefined, to: RepoState | undefined, fromView: string, toView: string): void {
  if (!from || !to || from === to || !from.selectedRepo) return;
  const fromMulti = GIT_MULTI_REPO_VIEWS.includes(fromView);
  const toMulti = GIT_MULTI_REPO_VIEWS.includes(toView);
  if (!toMulti) {
    to.selectedRepo = from.selectedRepo;
    return;
  }
  if (fromMulti && Array.isArray(from.selectedRepos) && from.selectedRepos.length) {
    to.selectedRepo = from.selectedRepo;
    to.selectedRepos = [...from.selectedRepos];
    return;
  }
  const target = { primary: to.selectedRepo || null, paths: shownPaths(to) };
  const carried = RepoSelection.carryRepoSelection(target, from.selectedRepo);
  to.selectedRepo = carried.primary;
  to.selectedRepos = carried.paths;
}

/** What each view keeps of the repositories it shows. */
function repoStateOf(projectId: string, view: GitViewId): RepoState | undefined {
  switch (view) {
    case 'history':
      return pageDeps.gitGraphState(projectId);
    case 'worktrees':
      return pageDeps.wtTabState(projectId);
    case 'pulls':
      return pageDeps.prTabState(projectId);
    case 'issues':
      return pageDeps.issuesTabState(projectId);
    case 'actions':
      return pageDeps.actTabState(projectId);
    default:
      return pageDeps.gitlabTabState(projectId);
  }
}

/** The repository the tab shows, or would show; null before it was ever open. */
export const shownGitRepo = (projectId: string): string | null => repoStateOf(projectId, projectGitView(projectId))?.selectedRepo ?? null;

/** Pull Requests is one list of several repositories: of the ones handed over it takes those that are on GitHub. */
function keepOnGithub(projectId: string, state: RepoState | undefined): void {
  if (!state?.selectedRepos) return;
  state.selectedRepos = state.selectedRepos.filter((path) => path === state.selectedRepo || forgesOfRepo(projectId, path)?.github !== false);
}

/** Opens a view on the repositories shown in the one the user leaves, or on `repoPath` alone. */
export function setProjectGitView(projectOrId: ProjectRef, view: string, repoPath?: string): void {
  const projectId = projectIdOf(projectOrId);
  if (!projectId || !isGitView(view)) return;
  const current = projectGitView(projectId);

  // Each view has its own richer state, but the repositories shown are a
  // workspace-level choice. Carry them across when the user changes views.
  const to = repoStateOf(projectId, view);
  if (repoPath) gitCarryRepoSelection({ selectedRepo: repoPath, selectedRepos: [repoPath] }, to, 'history', view);
  else gitCarryRepoSelection(repoStateOf(projectId, current), to, current, view);
  if (view === 'pulls') keepOnGithub(projectId, to);
  gitTabState(projectId).workspaceView = view;
}

interface Project {
  id: string;
  [field: string]: unknown;
}

const GITLAB_VIEWS: Partial<Record<GitViewId, GitlabView>> = { 'gitlab-mrs': 'mrs', 'gitlab-issues': 'issues', 'gitlab-pipelines': 'pipelines' };

/** Draws a view into its element, by the module that owns it. */
function drawView(project: Project, view: GitViewId, viewBody: HTMLElement): void {
  const draw = (render: DrawView) => render(project, viewBody);
  const gitlab = GITLAB_VIEWS[view];
  if (gitlab) pageDeps.renderGitlabView(project, viewBody, gitlab);
  else if (view === 'worktrees') draw(pageDeps.renderProjectWorktreesTab);
  else if (view === 'pulls') draw(pageDeps.renderProjectPullRequestsTab);
  else if (view === 'actions') draw(pageDeps.renderProjectActionsTab);
  else if (view === 'issues') draw(pageDeps.renderProjectIssuesTab);
  else draw(pageDeps.renderProjectGitGraphTab);
}

/** What the tab was last drawn with. */
let drawn: { project: Project; body: HTMLElement } | null = null;

/** Draws the tab again when it is on screen with this project. */
export function redrawGitWorkspace(projectId: string): void {
  if (drawn?.project.id === projectId && drawn.body.isConnected && drawn.body.matches('.git-workspace-body')) renderProjectGitWorkspace(drawn.project, drawn.body);
}

/**
 * The Git tab: the repositories (the row of the view on screen, bar-state.ts), the bar of the views the shown one has,
 * and the view. The Changes are the Uncommitted Changes of History, staged and committed in their row's panel.
 */
export function renderProjectGitWorkspace(project: Project, body: HTMLElement): void {
  drawn = { project, body };
  const view = projectGitView(project);
  const state = repoStateOf(project.id, view);
  const go = (next: GitViewId, repoPath?: string) => {
    setProjectGitView(project, next, repoPath);
    renderProjectGitWorkspace(project, body);
  };
  openGitBar(project.id, {
    view,
    handed: () => ({ primary: state?.selectedRepo ?? null, paths: state?.selectedRepos ?? [] }),
    // It comes after a read: the user may have gone to another tab.
    onMove: (next, repoPath) => {
      if (body.isConnected) go(next, repoPath);
    },
  });
  refreshForges(project.id);
  body.className = 'ws-body git-workspace-body';
  mountGitWorkspaceShell(body, {
    projectId: project.id,
    view,
    onPick: (next) => {
      if (next !== projectGitView(project)) go(next);
    },
    onMove: go,
  });
  drawView(project, view, present(body.querySelector<HTMLElement>('#git-workspace-view'), 'view of the Git workspace'));
}

export { gitDiffLines } from './diff-lines';

// --- The tree of changed files ---

// Built by the changes tab's model (git-changes/changes-model.ts), and reached from here by the views above.
export type GitTreeNode<C = unknown> = TreeNode<C>;
export type GitTreeRow<C = unknown> = TreeRow<C>;

export { buildGitChangeTree, gitTreeRows };

// --- The confirm dialog of discarding and ignoring ---

export function gitChangesConfirm({ title, detail, confirm }: { title: string; detail: string; confirm: string }): Promise<boolean> {
  if (typeof document === 'undefined' || !maybe(document.body)) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let closed = false;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        finish(false);
      }
    };
    function finish(value: boolean) {
      if (closed) return;
      closed = true;
      dialog.close();
      stopKey();
      resolve(value);
    }
    const stopKey = listenOnBothWindows('document', 'keydown', onKey, { capture: true });
    const dialog = openGitChangesConfirmDialog({ title, detail, confirm, onAnswer: finish });
  });
}
/** Nothing to start: the entry of the page keeps the call where project-git-view.js was. */
export function installGitWorkspace(): void {}
