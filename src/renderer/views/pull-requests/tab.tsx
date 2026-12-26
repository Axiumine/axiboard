// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab's Pull Requests view for a project (project-pull-requests-view.js):
// the pull requests of each of the project's repositories on GitHub, one tab
// per repository as in History: a click on a name shows that repository alone,
// the checkbox before it adds it to those shown, and the pull requests of
// several repositories then come in one list, each row naming its repository
// in its color (git-repo-tabs.js). Every open pull request is listed, drafts
// too; closed and merged ones join the list 10 at a time when the filter asks
// for them. A row opens on its tabs (detail.ts). Merge sits on the row, and
// its "…" menu has Convert to draft (or Ready for review) and Close; each of
// them asks first. Before Merge, icons copy the pull request's address and
// open its page on GitHub: in a panel, in a window of its own, or in the browser.
// Over the list: a search box (search.ts), the states filter, a People filter
// and Prompt, which copies a prompt naming the pull requests shown.
//
// The state and the reading are the legacy view's, typed: the same window.api
// calls, in the same order, and the same repaints. What it drew by replacing
// HTML is one React tree (tab-view.tsx) drawn from a controller (tab-ctl.ts);
// a legacy "paint" here asks the controller to paint a region again
// (paint = new nodes, touch = the same ones drawn again), and the rows, the
// lists, the footers and the search's line are the components of list.tsx.
// What lives outside this folder (PICONS, the context menu, the project page's
// selection, the Git Graph's repository list: page-deps.ts) is imported and
// read when used; the repository tabs' helpers come from worktrees/repo-tabs.ts.
import { present } from '../../../common/present';
import { pageDeps } from './page-deps';
import { pageHas } from './page-has';
import { gitRepoColors, gitRepoSelectionOf, gitSetRepoSelection } from '../worktrees/repo-tabs';
import { mountIsland, unmountIsland } from '../../app/mount';
import type { RepoSelection } from '../../ui/RepoTabs';
import type { GgRepo } from '../git-graph/types';
import { buildGitChangeTree, gitTabState, gitTreeRows } from '../git-workspace/workspace';
import type { Icons } from './commits-checks-helpers';
import {
  PR_DEFAULT_FILTER, PR_FILTERS, PR_ICONS, PR_NARROWED_PAGE_SIZE, PR_PAGE_SIZE, PR_STATE_LABELS,
  prCanEdit, prEmptyText, prFilterLabel, prIsDefaultFilter, prMergeBlock, prMergeLists, prMultiSummaryText,
  prPageStates, prPagedWords, prRowMenuItems as rowMenuItems, prStatus, prToggleFilter, prVisible, prWebTitle, prWebUrl,
  prWhenText, prWordList,
  type MultiEntry, type PrRepo, type RowMenuActions, type RowMenuItem,
} from './list-helpers';
import type { ListDeps } from './list';
import { prMarkHtml, prSearchWhereText } from './search';
import { prRemotesKey, prSavedRemote, prSaveRemote } from './saved-remote';
import { prChangeBaseDialog, prdContext, prdRepaint, prdState, prFindPr, prFlushPending, prTypingIn } from './detail';
import { PrTabCtl, type PickerSnap } from './tab-ctl';
import { PullRequestsTab } from './tab-view';
import { PR_ACTION_COPY, PR_METHOD_LABELS, type PrAction } from './tab-parts';
import { listenOnThisWindow } from '../sidebar/owner-document';
import { makeActions } from './tab-actions';
import { bindTabHost } from './tab-host';
import { prRepaintDetail, prRepaintItem, prPaintList, prRepaint, prToggle } from './tab-paint';
import { prEnsureLoaded } from './tab-reading';
import {
  prRepoState, prSelectedRepo, prShownRepos, prSummaryText, prTabState,
  type Notice, type Pr, type PrEntry, type PrFile, type PrFileRow, type PrTabState, type Project, type Repository,
} from './tab-model';
import { prMultiEntries } from './tab-views';

export {
  PR_DEFAULT_FILTER, PR_FILTERS, PR_ICONS, PR_NARROWED_PAGE_SIZE, PR_PAGE_SIZE, PR_STATE_LABELS,
  prCanEdit, prEmptyText, prFilterLabel, prIsDefaultFilter, prMergeBlock, prMergeLists, prMultiSummaryText,
  prPageStates, prPagedWords, prStatus, prToggleFilter, prVisible, prWebTitle, prWebUrl, prWhenText, prWordList,
  PR_ACTION_COPY, PR_METHOD_LABELS, prRemotesKey, prSavedRemote, prSaveRemote,
};
export type { PrAction };

export { makeActions, prSetRemote, rowLiveFor, prFocusTitle, prSaveTitle } from './tab-actions';
export { prConfirmDialog, prMergeDialog, prMergeParams, prOpenActionDialog, prRunAction, type ActionDialogOptions } from './tab-dialogs';
export { prCloseFilterMenu, prOpenCheckMenu, prOpenFilterMenu, prOpenPeopleMenu, prOpenPromptMenu, prRemotesMenuItems, prSetFilter, prSetPeople } from './tab-menus';
export {
  PR_FILE_VIEW_KEY, PR_STALE_MS, PR_STATUS_LETTERS, PR_TEXTS_BATCH, PR_TEXTS_PARALLEL, PR_TEXT_DIFFS_PARALLEL,
  prEmptyPage, prFileView, prFilesKey, prIsShown, prItemSelector, prItemSelectorFor, prMultiViewKey, prNeedsTextDiff, prPlural, prReadTextDiff,
  prRelative, prRemoteOpts, prRepoData, prRepoIndex, prRepoLabel, prRepoState, prSearchOf, prSelectedRepo, prShownRepos, prSummaryText, prTabState,
  prTextDiffQueue, prViewKey, setPrFileView,
} from './tab-model';
export type {
  FilesEntry, Notice, Pr, PrDetailEntry, PrEntry, PrFile, PrFileRow, PrMerged, PrMergedRow, PrPage, PrRepoData, PrTabState, PrTextsState, PrView,
  Project, Remote, Repository, TextDiff,
} from './tab-model';
export { prOpenOnHits, prPaintList, prPaintMultiList, prQueueRepaint, prRepaint, prRepaintDetail, prRepaintItem, prRepaintNow, prToggle } from './tab-paint';
export {
  prAfterTexts, prAfterTextsMulti, prEnsureLoaded, prLoad, prLoadFiles, prLoadMorePages, prLoadPage, prReadTexts, prRefresh, prRefreshShown, prSearchEnsure,
} from './tab-reading';
export { prMergeRepoViews, prMultiEntries, prMultiPromptText, prShownView, prTitleEditOf } from './tab-views';

import { prApi, type Answer } from './pr-api';
export { prApi };
export type { Answer };

const asMulti = (entries: PrEntry[]): MultiEntry[] => entries;

/** PICONS of projects-view.js, read now. */
export function picons(): Icons {
  return (pageDeps.PICONS() ?? {}) as Icons;
}

/** What the list's components take from the page: the icons, and the search's marks. */
export function listDeps(): ListDeps {
  return {
    icons: picons(),
    markHtml: (text, search) => prMarkHtml(text, search),
    whereText: where => prSearchWhereText(where),
  };
}

/** escapeHtml leaves quotes alone; attribute values need them escaped too. */
export function prAttr(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * The row's "…" menu: Convert to draft or Ready for review, Change base, then
 * Close; a closed one has Reopen; a merged one has none.
 */
export function prRowMenuItems(pr: Pr, repo: PrRepo | null | undefined, actions: RowMenuActions = {}): RowMenuItem[] {
  return rowMenuItems(pr, repo, picons(), actions);
}

/**
 * A pull request's files as rows: a tree, as the Changes tab draws one
 * (buildGitChangeTree and gitTreeRows: folders first, a chain of single folders
 * on one row, a closed folder keeping only its own row), or a list. Each file
 * row carries the file's index in `files`.
 */
export function prFileRows(files: PrFile[] | null | undefined, view = 'tree', closedFolders: Set<string> = new Set()): PrFileRow[] {
  const indexed = (files || []).map((file, index) => ({ ...file, index }));
  // As the legacy view: a tree only when the page has the Changes tab's helpers (pageHas.changeTree, false only in tests).
  if (view !== 'tree' || !pageHas.changeTree) return indexed.map(file => ({ kind: 'file', depth: 0, file }));
  return gitTreeRows(buildGitChangeTree(indexed), closedFolders, '').map((row): PrFileRow => (row.kind === 'folder'
    ? { kind: 'folder', depth: row.depth, name: row.name, key: row.key, count: row.count, collapsed: row.collapsed }
    : { kind: 'file', depth: row.depth, file: row.change as PrFile & { index: number } }));
}

// --- Painting ---

/** The view's body when it is the one on screen for this project (Git → Pull Requests), else null. */
export function prActiveBody(project: Project): HTMLElement | null {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  const body = document.getElementById('git-workspace-view');
  if (!body || !body.isConnected) return null;
  if (pageDeps.selectedProject()?.id !== project.id || pageDeps.projectTab(project) !== 'git' || pageDeps.projectGitView(project) !== 'pulls') return null;
  return body;
}

// --- The tab's controller: what its React tree is drawn from (tab-ctl.ts, tab-view.tsx) ---

const controllers = new WeakMap<HTMLElement, PrTabCtl>();
const controllerOfProject = new Map<string, PrTabCtl>();

/** The controller of the tab drawn into `body`, if there is one. */
const ctlOf = (body: HTMLElement | null | undefined): PrTabCtl | null => (body && controllers.get(body)) || null;

/**
 * The tab drawn into `body`, mounted when it was not. A project has one tab
 * at a time: the Git workspace draws it into a new body each time it paints
 * itself, and the one before it is let go (what the tab held, a dialog on
 * screen too, goes with the controller to the new body).
 */
function bind(project: Project, state: PrTabState, body: HTMLElement): PrTabCtl {
  const known = controllers.get(body);
  if (known) { known.project = project; known.state = state; return known; }
  let ctl = controllerOfProject.get(project.id);
  if (ctl) {
    unmountIsland(ctl.body, { sync: true });
    controllers.delete(ctl.body);
    ctl.body = body;
    ctl.phase = 'blank';
    ctl.shell = null;
    ctl.list = null;
    ctl.statusSnap = null;
    ctl.rowOverrides.clear();
  } else {
    ctl = new PrTabCtl(project, state, body);
    ctl.actions = makeActions(ctl);
    controllerOfProject.set(project.id, ctl);
  }
  ctl.project = project;
  ctl.state = state;
  controllers.set(body, ctl);
  mountIsland(body, <PullRequestsTab ctl={ctl} />, { sync: true });
  return ctl;
}

/** The repository tabs: the repositories, the selection made valid for them, their colors. */
function pickerSnap(project: Project, state: PrTabState, repos: Repository[]): PickerSnap {
  return { repos, selection: gitRepoSelectionOf(state, repos) as RepoSelection, colors: gitRepoColors(project, repos) };
}

export function prPaint(project: Project, state: PrTabState, body: HTMLElement): void {
  const ctl = bind(project, state, body);
  const repos = state.repositories || [];
  ctl.phase = 'shell';
  ctl.list = null;
  ctl.statusSnap = null;
  ctl.rowOverrides.clear();
  if (!repos.length) {
    ctl.shell = { kind: 'empty' };
    ctl.paint('tab');
    return;
  }
  // The selection made valid for the repositories there are, and its primary one among those shown.
  gitSetRepoSelection(state, gitRepoSelectionOf(state, repos));
  const first = prShownRepos(state)[0];
  if (first && !prShownRepos(state).some(r => r.path === state.selectedRepo)) state.selectedRepo = first.path;
  const repo = present(prSelectedRepo(state), 'repository');
  state.selectedRepo = repo.path;
  const picker = pickerSnap(project, state, repos);
  if (repo.git === false) {
    ctl.shell = { kind: 'norepo', repo, picker };
    ctl.paint('tab');
    return;
  }
  const data = prRepoState(project.id, state, repo.path);
  const shown = prShownRepos(state);
  const multi = shown.length > 1;
  const entries = multi ? prMultiEntries(project, state) : [];
  ctl.summary = multi ? prMultiSummaryText(asMulti(entries)) : prSummaryText(data);
  ctl.shell = { kind: 'tab', picker, summaryTitle: multi ? shown.map(r => r.path).join('\n') : repo.path, search: state.search };
  ctl.paint('tab');
  prPaintList(project, state, body);
  // A repaint held back while a field had the focus runs once it leaves (after
  // the click that moved it). Kept as the legacy view has it: the onfocusout
  // property, which jsdom never calls (a pre-existing quirk).
  Object.assign(body, { onfocusout: () => setTimeout(() => { prFlushPending(project, state); }, 200) });
}

export function prSetNotice(project: Project, state: PrTabState, notice: Notice): void {
  state.notice = notice;
  const body = prActiveBody(project);
  const ctl = ctlOf(body);
  if (!body || !ctl || !body.querySelector('#pr-notice')) return;
  ctl.paint('notice');
}

// --- Reading ---

export function prRepoPaths(project: Project): string[] {
  if (pageHas.gitGraph) return pageDeps.gitGraphRepoList(project).map(r => r.path);
  const seen = new Set<string>();
  return [project.root, ...((project.folders || []).map(f => f.path))].filter((p): p is string => !!p && !seen.has(p) && !!seen.add(p));
}

export function prSameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((value, i) => value === sortedB[i]);
}

export async function prLoadRepositories(project: Project, state: { repositories: Repository[] | null }): Promise<void> {
  // Whether the page has the Git Graph is read before the wait (a test's page may be gone after it).
  if (!pageHas.gitGraph) { state.repositories = prRepoPaths(project).map(path => ({ path })); return; }
  const holder: { repositories?: GgRepo[] } = {};
  await pageDeps.gitGraphLoadRepositories(project, holder);
  state.repositories = pageDeps.gitGraphSortRepositories(holder.repositories || [], pageDeps.gitGraphState(project.id).repositoryDropdownOrder) as Repository[];
}

// The modules split out of this one take what they need of it from here (tab-host.ts).
bindTabHost({
  get page() { return pageDeps; },
  activeBody: prActiveBody,
  controller: body => ctlOf(body),
  projectController: projectId => controllerOfProject.get(projectId),
  changeBase: (project, state, repoPath, pr) => prChangeBaseDialog(project, state, repoPath, pr),
  detailState: (data, pr) => prdState(data, pr),
  findPr: (data, number) => prFindPr(data, number),
  typingIn: el => prTypingIn(el),
  redraw: ({ project, state, repoPath }, item, pr) => prdRepaint(prdContext(project, state, repoPath, item, pr), pr),
  listDeps,
  rowMenuItems: prRowMenuItems,
  setNotice: prSetNotice,
  paint: prPaint,
  paintList: (project, state, body) => prPaintList(project, state, body),
  repaint: (project, state, repoPath) => prRepaint(project, state, repoPath),
  repaintDetail: (project, state, repoPath, pr) => prRepaintDetail(project, state, repoPath, pr),
  repaintItem: (project, state, repoPath, number) => prRepaintItem(project, state, repoPath, number),
  toggle: (project, state, repoPath, pr) => prToggle(project, state, repoPath, pr),
});

export function renderProjectPullRequestsTab(project: Project, body: HTMLElement): void {
  const state = prTabState(project.id);
  body.className = 'git-workspace-view git-tab-body pr-tab-body';
  if (!state.selectedRepo) {
    // The repository chosen in Changes or History, the first time.
    const history = pageHas.gitGraph ? pageDeps.gitGraphState(project.id).selectedRepo : null;
    const changes = gitTabState(project.id).selectedRepo;
    state.selectedRepo = history || changes || null;
  }
  // Folders attached since the list was read show up, as in History.
  const stale = !!state.repositories && !prSameSet(state.repositories.map(r => r.path), prRepoPaths(project));
  if (state.repositories && !stale) {
    prPaint(project, state, body);
    prEnsureLoaded(project, state);
    return;
  }
  if (!state.repositories) {
    const ctl = bind(project, state, body);
    ctl.phase = 'loading';
    ctl.paint('tab');
  } else bind(project, state, body);
  void prLoadRepositories(project, state).then(() => {
    const active = prActiveBody(project);
    if (!active) return;
    prPaint(project, state, active);
    prEnsureLoaded(project, state);
  });
}

const focusInstalled = new WeakSet<Window>();

/** Back to the window: what changed on GitHub meanwhile shows up. Installed once per window, by the islands bundle. */
export function installPullRequestsFocus(): void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function' || focusInstalled.has(window)) return;
  focusInstalled.add(window);
  // Installed with the islands, before the sidebar bridge: this window only, as before.
  listenOnThisWindow('window', 'focus', () => {
    const project = (pageDeps.selectedProject() as Project | null | undefined) ?? null;
    if (!project || !prActiveBody(project)) return;
    const state = prTabState(project.id);
    if (state.dialogOpen) return;
    prEnsureLoaded(project, state);
  });
}
