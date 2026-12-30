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
import { present } from '../../../common/present';
import { editorGlobal } from '../../editor/factories';
import { escapeHtml } from '../../ui/utils';
import { isGitView } from '../../../../shared/src/git-views';
import type { GitViewId } from '../../../../shared/src/git-views';
import * as RepoSelection from '../../../../shared/src/repo-selection';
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
  const target = { primary: to.selectedRepo || null, paths: Array.isArray(to.selectedRepos) ? to.selectedRepos : to.selectedRepo ? [to.selectedRepo] : [] };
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

// --- Diffs ---

/**
 * A unified diff as lines, green the added ones and red the removed ones.
 * With `filename`, and the editors' highlighter loaded (codemirror-setup.js,
 * cmHighlightLines), the code takes the editors' colours instead and the lines
 * keep only their green and red backgrounds (gitDiffCodeLines).
 */
export function gitDiffLines(diff: unknown, { filename = '' }: { filename?: string } = {}): string {
  const lines = String(diff || '').split('\n');
  const code = filename ? gitDiffCodeLines(lines, filename) : null;
  return lines
    .map((line, i) => {
      let cls = '';
      if (line.startsWith('@@')) cls = ' hunk';
      else if (line.startsWith('+') && !line.startsWith('+++')) cls = ' add';
      else if (line.startsWith('-') && !line.startsWith('---')) cls = ' remove';
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, fixed words with no repetition
      else if (/^(diff --git|index |--- |\+\+\+ |new file|deleted file|similarity index|rename (from|to))/.test(line)) cls = ' header';
      if (code && code[i] !== null) {
        // Inside a hunk the first character is the line's kind, whatever follows it.
        const kind = line[0] === '+' ? ' add' : line[0] === '-' ? ' remove' : '';
        return `<span class="git-diff-line code${kind}"><span class="git-diff-sign">${escapeHtml(line[0] || ' ')}</span>${code[i]}</span>`;
      }
      return `<span class="git-diff-line${cls}">${line ? escapeHtml(line) : ' '}</span>`;
    })
    .join('');
}

type Highlighter = (text: string, filename: string) => string[] | null;

/**
 * The code of a diff's hunks in the editors' colours: one HTML string per
 * line of `lines` inside a hunk, null for the others (headers, @@ lines, "\ No
 * newline"). Each hunk's old side (its context and removed lines) and new
 * side (its context and added lines) are coloured as wholes, so a comment or a
 * string over several lines stays one. Null when the file's language is not
 * one the editors highlight.
 */
function gitDiffCodeLines(lines: string[], filename: string): (string | null)[] | null {
  const highlight: Highlighter | null = editorGlobal('cmHighlightLines'); // null: no editor bundle in this window
  if (typeof highlight !== 'function') return null;
  const out: (string | null)[] = new Array<string | null>(lines.length).fill(null);
  let i = 0;
  const at = (n: number): string => present(lines[n], 'line of the diff');
  while (i < lines.length) {
    if (!at(i).startsWith('@@')) {
      i++;
      continue;
    }
    const before: number[] = [];
    const after: number[] = [];
    let j = i + 1;
    for (; j < lines.length && !at(j).startsWith('@@') && !at(j).startsWith('diff --git '); j++) {
      const kind = at(j)[0];
      if (kind === '-') before.push(j);
      else if (kind === '+') after.push(j);
      else if (kind === ' ' || lines[j] === '') {
        before.push(j);
        after.push(j);
      }
    }
    // The new side last: a context line shows as it reads now.
    for (const rows of [before, after]) {
      if (!rows.length) continue;
      const html = highlight(rows.map((r) => at(r).slice(1)).join('\n'), filename);
      if (!Array.isArray(html)) return null;
      rows.forEach((r, k) => {
        out[r] = html[k] ?? '';
      });
    }
    i = j;
  }
  return out;
}

// --- The tree of changed files ---

export interface GitTreeFile<C = unknown> {
  kind: 'file';
  name: string;
  change: C;
}
export interface GitTreeFolder<C = unknown> {
  kind: 'folder';
  name: string;
  children: GitTreeNode<C>[];
}
export type GitTreeNode<C = unknown> = GitTreeFile<C> | GitTreeFolder<C>;

interface BuildFolder<C> {
  kind: 'folder';
  name: string;
  children: Map<string, BuildNode<C>>;
}
type BuildNode<C> = GitTreeFile<C> | BuildFolder<C>;

function gitNaturalCompare(a: unknown, b: unknown): number {
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

// Folders before files; a folder whose only child is a folder is merged into
// one row ("src/app"), like VS Code's compact folders.
function gitSortTreeLevel<C>(nodes: GitTreeNode<C>[]): GitTreeNode<C>[] {
  const sorted = nodes.map((node): GitTreeNode<C> => {
    if (node.kind !== 'folder') return node;
    let name = node.name;
    let children = gitSortTreeLevel(node.children);
    while (children.length === 1) {
      const only = present(children[0], 'only child');
      if (only.kind !== 'folder') break;
      name = `${name}/${only.name}`;
      children = only.children;
    }
    return { kind: 'folder', name, children };
  });
  sorted.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    return gitNaturalCompare(a.name, b.name);
  });
  return sorted;
}

// Git reports paths with '/' on every platform; renames sit at their new path.
export function buildGitChangeTree<C extends { path?: unknown }>(changes: C[]): GitTreeNode<C>[] {
  const root = new Map<string, BuildNode<C>>();
  for (const change of changes) {
    const path = String(change.path || '');
    const parts = path.split('/').filter(Boolean);
    let level = root;
    for (const part of parts.slice(0, -1)) {
      let node = level.get(part);
      if (!node || node.kind !== 'folder') {
        node = { kind: 'folder', name: part, children: new Map() };
        level.set(part, node);
      }
      level = node.children;
    }
    const fileName = parts.at(-1) || path;
    level.set(`\0${fileName}`, { kind: 'file', name: fileName, change });
  }
  const toArray = (map: Map<string, BuildNode<C>>): GitTreeNode<C>[] => [...map.values()].map((node) => (node.kind === 'folder' ? { ...node, children: toArray(node.children) } : node));
  return gitSortTreeLevel(toArray(root));
}

function gitTreeFileCount(node: GitTreeFolder): number {
  let count = 0;
  for (const child of node.children) count += child.kind === 'file' ? 1 : gitTreeFileCount(child);
  return count;
}

export type GitTreeRow<C = unknown> = { kind: 'folder'; depth: number; name: string; key: string; count: number; collapsed: boolean } | { kind: 'file'; depth: number; name: string; key: string; change: C };

// Visible rows in display order; collapsed folders keep their own row only.
export function gitTreeRows<C>(tree: GitTreeNode<C>[], collapsedSet: Set<string>, keyPrefix: string, depth = 0): GitTreeRow<C>[] {
  const rows: GitTreeRow<C>[] = [];
  for (const node of tree) {
    const key = keyPrefix ? `${keyPrefix}/${node.name}` : node.name;
    if (node.kind === 'folder') {
      const collapsed = collapsedSet.has(key);
      rows.push({ kind: 'folder', depth, name: node.name, key, count: gitTreeFileCount(node), collapsed });
      if (!collapsed) rows.push(...gitTreeRows(node.children, collapsedSet, key, depth + 1));
    } else {
      rows.push({ kind: 'file', depth, name: node.name, key, change: node.change });
    }
  }
  return rows;
}

// --- The confirm dialog of discarding and ignoring ---

export function gitChangesConfirm({ title, detail, confirm }: { title: string; detail: string; confirm: string }): Promise<boolean> {
  if (typeof document === 'undefined' || !document.body) return Promise.resolve(false);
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
