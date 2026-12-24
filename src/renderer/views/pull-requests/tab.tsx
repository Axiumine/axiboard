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
import { reasonOf } from '../../../common/unknown-values';
import { present } from '../../../common/present';
import { createRef, type ReactNode } from 'react';
import { pageDeps } from './page-deps';
import { pageHas } from './page-has';
import {
  gitRepoColors, gitRepoSelectOnly, gitRepoSelectionOf, gitRepoTabLabel, gitRepoToggle, gitSetRepoSelection, gitShownRepos,
} from '../worktrees/repo-tabs';
import { mountIsland, unmountIsland } from '../../app/mount';
import type { RepoSelection, RepoTabRepo } from '../../ui/RepoTabs';
import type { GgRepo } from '../git-graph/types';
import { buildGitChangeTree, gitTabState, gitTreeRows } from '../git-workspace/workspace';
import { mergeRepoLists, repoPagePlan } from '../../../../shared/src/repo-selection';
import type { Icons } from './commits-checks-helpers';
import { relative } from './commits-checks-helpers';
import {
  PR_DEFAULT_FILTER, PR_FILTERS, PR_ICONS, PR_NARROWED_PAGE_SIZE, PR_PAGE_SIZE, PR_STATE_LABELS,
  plural, prCanEdit, prEmptyText, prFilterLabel, prIsDefaultFilter, prMergeBlock, prMergeLists, prMultiSummaryText,
  prPageStates, prPagedWords, prRowMenuItems as rowMenuItems, prStatus, prToggleFilter, prVisible, prWebTitle, prWebUrl,
  prWhenText, prWordList,
  type MultiEntry, type PrRepo, type PullRequest, type RowMenuActions, type RowMenuItem,
} from './list-helpers';
import { titleEditOf, type ListDeps, type RowLive, type TitleEdit } from './list';
import {
  prByPeople, prMarkHtml, prParseSearch, prPromptText, PR_PROMPTS,
  prSearchMatch, prSearchWhereText, prTextsStale,
  type PrTexts, type PromptKind, type PromptRepo, type Search, type SearchWhere,
} from './search';
import { prOpenNewPullRequest } from './new-pr';
import { prRemotesKey, prSavedRemote, prSaveRemote } from './saved-remote';
import { showWantedPr } from './wanted-pr';
import { prChangeBaseDialog, prdContext, prdRepaint, prdState, prFindPr, prFlushPending, prTypingIn } from './detail';
import { closeCheckMenu, openCheckMenu } from './check-menu';
import { PrTabCtl, itemKey, type PickerSnap, type TabActions } from './tab-ctl';
import { PullRequestsTab } from './tab-view';
import {
  PR_ACTION_COPY, PR_METHOD_LABELS, PrActionDialog, PrConfirmBody, PrFilterMenu, PrMergeBody, PrPeopleMenu,
  type MergeRepo, type PrAction,
} from './tab-parts';
import { listenOnThisWindow } from '../sidebar/owner-document';

export {
  PR_DEFAULT_FILTER, PR_FILTERS, PR_ICONS, PR_NARROWED_PAGE_SIZE, PR_PAGE_SIZE, PR_STATE_LABELS,
  prCanEdit, prEmptyText, prFilterLabel, prIsDefaultFilter, prMergeBlock, prMergeLists, prMultiSummaryText,
  prPageStates, prPagedWords, prStatus, prToggleFilter, prVisible, prWebTitle, prWebUrl, prWhenText, prWordList,
  PR_ACTION_COPY, PR_METHOD_LABELS, prRemotesKey, prSavedRemote, prSaveRemote,
};
export type { PrAction };

// --- Types ---

/** A pull request as getPullRequests and getPullRequestsPage give it. */
export type Pr = PullRequest & { id?: string; title?: string; updatedAt?: string | null; authorAvatar?: string | null; viewerCanUpdate?: boolean; viewerCanClose?: boolean; [key: string]: unknown };
export type Repository = RepoTabRepo & { git?: boolean };
export type Project = { id: string; name?: string; root?: string; folders?: { path: string }[]; [key: string]: unknown };
export type Remote = { name: string; slug: string };
export type Notice = { kind: string; text: string | undefined } | null;

export type PrPage = {
  key: string; items: Pr[]; endCursor: string | null; hasNextPage: boolean; totalCount: number; loaded: boolean; loading: boolean; error: string | null; request: number;
};

/** A changed file as getPullRequestFiles gives it, with the diff read for it when GitHub gave no patch. */
export type PrFile = {
  path: string; oldPath?: string | null; status?: string; insertions?: number; deletions?: number; patch?: string; tooLarge?: boolean;
  textDiff?: TextDiff | null; textDiffRead?: Promise<void>; index?: number;
};
export type TextDiff = { loading?: boolean; error?: string; ok?: boolean; patch?: string; binary?: boolean; tooLarge?: boolean };
export type FilesEntry = { loading?: boolean; files?: PrFile[]; truncated?: boolean; error?: string };

export type PrTextsState = { map: Map<number, PrTexts>; pending: Set<number>; failed: Set<number>; running: number; error: string | null };

/** What an open pull request's tabs hold (detail.ts prdState). */
export type PrDetailEntry = ReturnType<typeof prdState>;

export type PrRepoData = {
  remote: string | null;
  remotes: Remote[];
  open: { repo: MergeRepo & Record<string, unknown>; items: Pr[]; totalCount: number; truncated: boolean } | null;
  error: string | null;
  errorCode: string | null;
  loading: boolean;
  loadedAt: number;
  request: number;
  page: PrPage;
  expanded: Set<number>;
  files: Map<string, FilesEntry>;
  openFiles: Map<string, Set<string>>;
  closedFolders: Map<string, Set<string>>;
  detail: Map<number, PrDetailEntry>;
  drafts: Map<string, string>;
  titleEdit: { number: number; busy: boolean; error: string } | null;
  listPending: boolean;
  viewKey?: string;
  texts: PrTextsState;
};

export type PrTabState = {
  repositories: Repository[] | null;
  selectedRepo: string | null;
  selectedRepos: string[];
  repaintQueued: boolean;
  multiViewKey: string;
  filter: string[];
  people: string[];
  search: string;
  repos: Map<string, PrRepoData>;
  notice: Notice;
  dialogOpen: boolean;
};

/** The view for one repository (prShownView). */
export type PrView = {
  items: Pr[]; candidates: Pr[]; search: Search; where: Map<number, SearchWhere> | null; read: number; unread: number; people: string[]; narrowed: boolean;
};

export type PrEntry = { repo: Repository; path: string; index: number; data: PrRepoData; tag: { name: string; color: string; title: string } };
export type PrMergedRow = { entry: PrEntry; order: number; pr: Pr; where: SearchWhere | null };
export type PrMerged = {
  rows: PrMergedRow[]; items: Pr[]; views: Map<string, PrView | null>; lists: { key: string; items: Pr[]; hasMore: boolean }[];
  held: Record<string, number>; hasMore: boolean; search: Search; people: string[]; narrowed: boolean; read: number; unread: number;
};

import { prApi, type Answer, type ChangeAnswer, type FilesAnswer, type ListAnswer, type PageAnswer, type TextsAnswer } from './pr-api';
export { prApi };
export type { Answer };
type MenuItem = Record<string, unknown>;

const projectPullRequestsTabState = new Map<string, PrTabState>();

// How a pull request's files are laid out, 'tree' or 'list': one choice for
// every project, kept as the Changes tab keeps its own. Tree at first.
export const PR_FILE_VIEW_KEY = 'pullRequests.fileView';
// Showing the view again, or the window getting the focus back, reads the list
// again once it is older than this.
export const PR_STALE_MS = 60_000;
// Pull requests whose texts one request reads, and how many requests at once.
export const PR_TEXTS_BATCH = 20;
export const PR_TEXTS_PARALLEL = 2;
// Diffs of files GitHub gave no patch for (prReadTextDiff) read at once, the others waiting.
export const PR_TEXT_DIFFS_PARALLEL = 3;

// One sequence for every request this view makes, so an answer that arrives
// after a newer request (or after the remote or the filter changed) is dropped.
let prSeq = 0;

/** PICONS of projects-view.js, read now. */
export function picons(): Icons {
  return (pageDeps.PICONS() ?? {}) as Icons;
}

const icon = (name: string, size: number): string => picons()[name]?.(size) ?? '';

/** What the list's components take from the page: the icons, and the search's marks. */
export function listDeps(): ListDeps {
  return {
    icons: picons(),
    markHtml: (text, search) => prMarkHtml(text, search),
    whereText: where => prSearchWhereText(where),
  };
}


export function prTabState(projectId: string): PrTabState {
  const state: PrTabState = projectPullRequestsTabState.get(projectId) ?? {
    repositories: null,
    selectedRepo: null,
    // Every repository shown (git-repo-tabs.js): selectedRepo is the primary.
    selectedRepos: [],
    // A repaint waiting to run once, when several repositories answer together.
    repaintQueued: false,
    // What the rows of the merged list were, to tell when the texts changed them.
    multiViewKey: '',
    // The filter's choice, kept while the app runs (not saved): every start
    // shows the open pull requests, drafts included.
    filter: [...PR_DEFAULT_FILTER],
    // The People filter's authors (none is everyone) and the search box's
    // text: kept while the app runs, as the filter is.
    people: [],
    search: '',
    repos: new Map(), // repository path → its pull requests (prRepoData)
    notice: null,
    dialogOpen: false,
  };
  projectPullRequestsTabState.set(projectId, state);
  return state;
}

export function prEmptyPage(key = ''): PrPage {
  return { key, items: [], endCursor: null, hasNextPage: false, totalCount: 0, loaded: false, loading: false, error: null, request: 0 };
}

export function prRepoData(remote: string | null = null): PrRepoData {
  return {
    remote,           // the remote asked for; null lets main choose
    remotes: [],      // the repository's GitHub remotes, for the Remote combo
    open: null,       // { repo, items, totalCount, truncated } once read
    error: null,
    errorCode: null,
    loading: false,
    loadedAt: 0,
    request: 0,
    page: prEmptyPage(),
    expanded: new Set(),  // pull request numbers shown open
    files: new Map(),     // `${number}@${headOid}` → { loading } | { files, truncated } | { error }
    openFiles: new Map(), // the same key → Set of file paths whose diff is shown; none at first
    closedFolders: new Map(), // the same key → Set of tree folders closed
    detail: new Map(),    // number → what an open pull request's tabs hold (detail.ts)
    drafts: new Map(),    // editor key → its text, kept while it is open
    titleEdit: null,      // { number, busy, error } while a title is edited in place
    listPending: false,   // a repaint waiting for the focus to leave a field
    // What the search reads per pull request (pull-request-search.js in main):
    // number → { updatedAt, body, comments, files, truncated }.
    texts: { map: new Map(), pending: new Set(), failed: new Set(), running: 0, error: null },
  };
}

export function prRepoState(projectId: string, state: PrTabState, path: string): PrRepoData {
  const data = state.repos.get(path) ?? prRepoData(prSavedRemote(projectId, path));
  state.repos.set(path, data);
  return data;
}

/** escapeHtml leaves quotes alone; attribute values need them escaped too. */
export function prAttr(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const prPlural = (n: number, word: string): string => plural(n, word);

// --- Search and People (search.ts has the pure parts) ---

let prSearchCache: { raw: string | null; parsed: Search } = { raw: null, parsed: { raw: '', terms: [] } };

/** The search box's text, parsed once per text. */
export function prSearchOf(state: Partial<Pick<PrTabState, 'search'>> | null | undefined): Search {
  const raw = String(state?.search || '');
  if (prSearchCache.raw !== raw) prSearchCache = { raw, parsed: prParseSearch(raw) };
  return prSearchCache.parsed;
}

/**
 * What the list shows for the states filter, People and the search: { items,
 * candidates (what the search looks through), search, where (number → where
 * the words were found), read (how many candidates' texts have come), unread
 * (how many are still to come), people, narrowed }.
 */
export function prShownView(data: Pick<PrRepoData, 'open' | 'page'> & { texts?: Pick<PrTextsState, 'map' | 'failed'> }, state: Partial<Pick<PrTabState, 'filter' | 'people' | 'search'>> | null | undefined): PrView {
  const byState = prMergeLists(data.open?.items, data.page?.items, state?.filter || PR_DEFAULT_FILTER) as Pr[];
  const people = state?.people || [];
  const candidates = people.length ? byState.filter(pr => prByPeople(pr, people)) : byState;
  const search = prSearchOf(state);
  const narrowed = people.length > 0 || search.terms.length > 0;
  if (!search.terms.length) return { items: candidates, candidates, search, where: null, read: 0, unread: 0, people, narrowed };
  const texts = data.texts || { map: new Map<number, PrTexts>(), failed: new Set<number>() };
  const where = new Map<number, SearchWhere>();
  const items: Pr[] = [];
  let read = 0;
  let unread = 0;
  for (const pr of candidates) {
    const known = texts.map.get(pr.number) || null;
    if (known) read++;
    else if (!texts.failed.has(pr.number)) unread++;
    const result = prSearchMatch(pr, known, search);
    if (result.match) { items.push(pr); where.set(pr.number, result.where); }
  }
  return { items, candidates, search, where, read, unread, people, narrowed };
}

/** What makes the rows what they are (not the status line): the list is painted again only when it changes. */
export function prViewKey(view: PrView): string {
  return view.items.map(pr => `${pr.number}:${view.where ? prSearchWhereText(view.where.get(pr.number)) : ''}`).join(',');
}

/**
 * The row's "…" menu: Convert to draft or Ready for review, Change base, then
 * Close; a closed one has Reopen; a merged one has none.
 */
export function prRowMenuItems(pr: Pr, repo: PrRepo | null | undefined, actions: RowMenuActions = {}): RowMenuItem[] {
  return rowMenuItems(pr, repo, picons(), actions);
}

export function prFileView(): 'tree' | 'list' {
  let stored: string | null = null;
  try { stored = localStorage.getItem(PR_FILE_VIEW_KEY); } catch { /* none */ }
  return stored === 'list' ? 'list' : 'tree';
}

export function setPrFileView(view: string | undefined): void {
  try { localStorage.setItem(PR_FILE_VIEW_KEY, view === 'list' ? 'list' : 'tree'); } catch { /* storage refused */ }
}

export type PrFileRow =
  | { kind: 'folder'; depth: number; name: string; key: string; count: number; collapsed: boolean }
  | { kind: 'file'; depth: number; file: PrFile & { index: number } };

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

export function prFilesKey(pr: Pick<Pr, 'number' | 'headOid'>): string {
  return `${pr.number}@${pr.headOid || ''}`;
}

// --- Rows ---

export function prRelative(iso: string | null | undefined, now: Date = new Date()): string {
  return relative(iso, now);
}

/** The title edit of this row, if it is the one being edited: its text is the draft. */
export function prTitleEditOf(data: Pick<PrRepoData, 'titleEdit' | 'drafts'>, pr: Pick<Pr, 'number' | 'title'>): TitleEdit | null {
  return titleEditOf(data, pr);
}

// --- Several repositories at once ---
//
// With the checkbox of the tabs, the pull requests of several repositories
// share one list. Each repository keeps its own data (state.repos) and its own
// reading; what is merged is only what shows. A pull request's number is its
// repository's own, so everything that looks a row up takes the repository too.

export function prRepoLabel(repo: Repository): string {
  return gitRepoTabLabel(repo);
}

/** The repositories shown, in the tabs' order: the selected ones that are Git repositories, or the primary alone. */
export function prShownRepos(state: PrTabState): Repository[] {
  const repos = state.repositories || [];
  const shown = gitShownRepos(state, repos);
  if (!shown.length) {
    const one = prSelectedRepo(state);
    return one ? [one] : [];
  }
  if (shown.length === 1) return shown;
  const git = shown.filter(repo => repo.git !== false);
  return git.length ? git : shown.slice(0, 1);
}

export function prIsShown(state: PrTabState, repoPath: string): boolean {
  return prShownRepos(state).some(repo => repo.path === repoPath);
}

export function prRepoIndex(state: PrTabState, repoPath: string): number {
  return (state.repositories || []).findIndex(repo => repo.path === repoPath);
}

/** Which row: a number is a repository's own, so with several repositories shown the row's repository goes with it. */
export function prItemSelector(index: number | null | undefined, number: number): string {
  return index == null ? `.pr-item[data-pr="${number}"]` : `.pr-item[data-repo="${index}"][data-pr="${number}"]`;
}

export function prItemSelectorFor(state: PrTabState, repoPath: string, number: number): string {
  return prItemSelector(prShownRepos(state).length > 1 ? prRepoIndex(state, repoPath) : null, number);
}

/** The repositories shown with their data and the name and color their rows carry. */
export function prMultiEntries(project: Project, state: PrTabState): PrEntry[] {
  const colors = gitRepoColors(project, state.repositories);
  return prShownRepos(state).map(repo => ({
    repo,
    path: repo.path,
    index: prRepoIndex(state, repo.path),
    data: prRepoState(project.id, state, repo.path),
    tag: { name: prRepoLabel(repo), color: colors[repo.colorKey || repo.path] || '', title: repo.path },
  }));
}

/**
 * The list of several repositories, from entries [{ path, data, ... }]. Each
 * repository is narrowed by the states filter, People and the search as it is
 * alone (prShownView). Every open pull request shows: those lists are read
 * whole. Closed and merged ones come a page at a time per repository, newest
 * first, so they are merged by date only as far as every repository has read
 * (mergeRepoLists): past that, a page not read yet could hold newer ones.
 * Newest first, then the tabs' order, then the number.
 */
export function prMergeRepoViews(entries: PrEntry[], state: PrTabState): PrMerged {
  const paged = prPageStates(state?.filter || PR_DEFAULT_FILTER).length > 0;
  const views = new Map<string, PrView | null>();
  const open: PrMergedRow[] = [];
  const lists: { key: string; items: Pr[]; hasMore: boolean }[] = [];
  /* v8 ignore next -- the `|| null` cannot run: a row the view lists always has its where */
  const whereIn = (view: PrView | null | undefined, pr: Pr): SearchWhere | null => (view && view.where ? view.where.get(pr.number) || null : null);
  entries.forEach((entry, order) => {
    const { data } = entry;
    const view = data.open ? prShownView(data, state) : null;
    views.set(entry.path, view);
    const items = view ? view.items : [];
    for (const pr of items) if (pr.state === 'OPEN') open.push({ entry, order, pr, where: whereIn(view, pr) });
    // More to read: a page that was not read yet counts, one that failed does not (it has its Retry).
    let hasMore = false;
    if (paged) {
      if (!data.open) hasMore = !data.error;
      else if (data.page.loaded) hasMore = !!data.page.hasNextPage;
      else hasMore = !data.page.error;
    }
    lists.push({ key: entry.path, items: items.filter(pr => pr.state !== 'OPEN'), hasMore });
  });
  const merge = mergeRepoLists(lists, (pr: Pr) => Date.parse(String(pr.createdAt)));
  const rows = [...open];
  for (const { key, item } of merge.merged) {
    const order = entries.findIndex(entry => entry.path === key);
    rows.push({ entry: present(entries[order], 'repository'), order, pr: item, where: whereIn(views.get(key), item) });
  }
  rows.sort((a, b) => String(b.pr.createdAt || '').localeCompare(String(a.pr.createdAt || '')) || a.order - b.order || b.pr.number - a.pr.number);
  const read = [...views.values()].reduce((n, view) => n + (view ? view.read : 0), 0);
  const unread = [...views.values()].reduce((n, view) => n + (view ? view.unread : 0), 0);
  const search = prSearchOf(state);
  const people = state?.people || [];
  return {
    rows, items: rows.map(row => row.pr), views, lists, held: merge.held, hasMore: merge.hasMore,
    search, people, narrowed: people.length > 0 || search.terms.length > 0, read, unread,
  };
}

/** What makes the merged rows what they are: the list is painted again only when it changes. */
export function prMultiViewKey(merged: PrMerged): string {
  const searching = merged.search.terms.length > 0;
  return merged.rows.map(row => `${row.entry.path}#${row.pr.number}:${searching && row.where ? prSearchWhereText(row.where) : ''}`).join(',');
}

const asMulti = (entries: PrEntry[]): MultiEntry[] => entries;

export function prRemotesMenuItems(entries: PrEntry[], onPick: (path: string, remote: string) => void): MenuItem[] {
  const items: MenuItem[] = [];
  for (const entry of entries) {
    const remotes = entry.data.remotes || [];
    if (remotes.length < 2) continue;
    if (items.length) items.push({ sep: true });
    const current = entry.data.remote || present(remotes[0], 'remote').name;
    items.push({ head: entry.tag.name });
    for (const remote of remotes) {
      items.push({ label: `${remote.name} · ${remote.slug}`, icon: remote.name === current ? icon('check', 13) : '', onClick: () => onPick(entry.path, remote.name) });
    }
  }
  return items;
}

/** The prompt of several repositories: the one of each, with its own repository named, one after the other. */
export function prMultiPromptText(kind: string, rows: Pick<PrMergedRow, 'entry' | 'pr'>[]): string {
  const groups = new Map<string, { repo: PromptRepo | undefined; prs: Pr[] }>();
  for (const row of rows) {
    const group = groups.get(row.entry.path) ?? { repo: row.entry.data.open?.repo, prs: new Array<Pr>() };
    groups.set(row.entry.path, group);
    group.prs.push(row.pr);
  }
  return [...groups.values()].map(group => prPromptText(kind, group.prs, group.repo)).filter(Boolean).join('\n');
}

// --- Files and diffs ---

export const PR_STATUS_LETTERS: Readonly<Record<string, string>> = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R' };

/**
 * True for a file GitHub gave no patch for that may be text all the same: git,
 * and GitHub after it, takes a file with a NUL byte for binary, whatever its
 * .gitattributes say. Its diff is read when it opens (prReadTextDiff).
 */
export function prNeedsTextDiff(file: PrFile): boolean {
  return !file.patch && !file.tooLarge && !(file.status === 'renamed' && !file.insertions && !file.deletions);
}

/**
 * Read a file's diff through `read` (a call of prApi), PR_TEXT_DIFFS_PARALLEL
 * at once: Expand all can open many files GitHub gave no patch for.
 */
export const prTextDiffQueue: { running: number; waiting: (() => void)[] } = { running: 0, waiting: [] };
export function prReadTextDiff(read: () => TextDiff & Answer | Promise<TextDiff & Answer>): Promise<TextDiff & Answer> {
  return new Promise((resolve) => {
    const start = (): void => {
      prTextDiffQueue.running++;
      Promise.resolve().then(read).then(
        value => resolve(value),
        (err: unknown) => resolve({ error: reasonOf(err) }),
      ).finally(() => {
        prTextDiffQueue.running--;
        prTextDiffQueue.waiting.shift()?.();
      });
    };
    if (prTextDiffQueue.running < PR_TEXT_DIFFS_PARALLEL) start();
    else prTextDiffQueue.waiting.push(start);
  });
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

export function prSelectedRepo(state: PrTabState): Repository | null {
  const repos = state.repositories || [];
  return repos.find(r => r.path === state.selectedRepo) || repos[0] || null;
}

export function prSummaryText(data: PrRepoData): string {
  if (data.open) {
    const items = data.open.items || [];
    const drafts = items.filter(pr => pr.isDraft).length;
    const open = items.length - drafts;
    return `${data.open.repo?.nameWithOwner || ''} · ${open} open${drafts ? `, ${drafts} draft${drafts === 1 ? '' : 's'}` : ''}`;
  }
  if (data.loading) return 'Reading pull requests…';
  return '';
}

const pick = <E extends Element = HTMLElement>(root: ParentNode, selector: string): E | null => root.querySelector<E>(selector);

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

/** What a click does in the tab (tab-ctl.ts TabActions): the functions of this module, for the project's current tab. */
export function makeActions(ctl: PrTabCtl): TabActions {
  const project = (): Project => ctl.project;
  const entryOf = (index: number | null): PrEntry | undefined => (ctl.list?.kind === 'multi' ? ctl.list.entries.find(entry => entry.index === index) : undefined);
  const dataOf = (path: string): PrRepoData => prRepoState(ctl.project.id, ctl.state, path);
  return {
    refresh: () => { void prRefreshShown(project(), ctl.state, { notice: true }); },
    openFilter: button => prOpenFilterMenu(project(), ctl.state, ctl.body, button),
    openPeople: button => prOpenPeopleMenu(project(), ctl.state, ctl.body, button),
    openPrompt: button => prOpenPromptMenu(project(), ctl.state, button),
    openRemotes: button => pageDeps.showContextMenu(prRemotesMenuItems(prMultiEntries(project(), ctl.state), (path, remote) => prSetRemote(project(), ctl.state, path, remote)), { anchor: button }),
    openNew: () => prOpenNewPullRequest(project(), ctl.state, { prShownRepos, prRepoState, prApi, prRemoteOpts, prSetNotice, prLoad }),
    pickRemote: (path, remote) => prSetRemote(project(), ctl.state, path, remote),
    pickOnly: (repo) => { if (gitRepoSelectOnly(ctl.state, ctl.state.repositories || [], repo)) pickerChanged(ctl); },
    toggleRepo: (repo) => {
      if (!gitRepoToggle(ctl.state, ctl.state.repositories || [], repo)) return false;
      pickerChanged(ctl);
      return true;
    },
    search: (text) => {
      if (ctl.state.search === text) return;
      ctl.state.search = text;
      prPaintList(project(), ctl.state, ctl.body);
    },
    closeNotice: () => prSetNotice(project(), ctl.state, null),
    pageMore: () => {
      if (ctl.list?.kind === 'multi') { prLoadMorePages(project(), ctl.state); return; }
      const repo = prSelectedRepo(ctl.state);
      if (repo) void prLoadPage(project(), ctl.state, repo.path, { more: true });
    },
    pageRetry: (index) => {
      if (index === null) {
        const repo = prSelectedRepo(ctl.state);
        if (repo) void prLoadPage(project(), ctl.state, repo.path, { more: dataOf(repo.path).page.loaded });
        return;
      }
      const entry = entryOf(index);
      if (entry) void prLoadPage(project(), ctl.state, entry.path, { more: entry.data.page.loaded });
    },
    retry: (index) => {
      if (index === null) {
        const path = ctl.list?.kind === 'error' ? ctl.list.repoPath : prSelectedRepo(ctl.state)?.path;
        if (path) void prLoad(project(), ctl.state, path);
        return;
      }
      const entry = entryOf(index);
      if (entry) void prLoad(project(), ctl.state, entry.path);
    },
    textsRetry: () => {
      const shown = prShownRepos(ctl.state);
      if (!shown.length) return;
      for (const repo of shown) {
        const texts = dataOf(repo.path).texts;
        texts.failed.clear();
        texts.error = null;
      }
      prPaintList(project(), ctl.state, ctl.body);
    },
    rowLive: (repoPath, pr) => rowLiveFor(ctl, repoPath, pr),
    dataOf,
    remoteChoice: () => {
      const shown = prShownRepos(ctl.state);
      if (shown.length > 1) return { kind: 'multi', entries: prMultiEntries(project(), ctl.state) };
      const [only] = shown;
      return only ? { kind: 'single', path: only.path, data: dataOf(only.path) } : null;
    },
  };
}

/** What one row does: its click, its tools, its "…", Merge and the title edit. */
export function rowLiveFor(ctl: PrTabCtl, repoPath: string, pr: Pr): RowLive {
  const project = (): Project => ctl.project;
  const state = ctl.state;
  const data = (): PrRepoData => prRepoState(ctl.project.id, state, repoPath);
  const key = `title:${pr.number}`;
  const url = prWebUrl(pr) ?? '';
  return {
    toggle: () => {
      prToggle(project(), state, repoPath, pr);
    },
    merge: () => { prMergeDialog(project(), state, repoPath, pr); },
    more: anchor => pageDeps.showContextMenu(prRowMenuItems(pr, data().open?.repo, {
      draft: () => prConfirmDialog(project(), state, repoPath, pr, 'draft'),
      ready: () => prConfirmDialog(project(), state, repoPath, pr, 'ready'),
      close: () => prConfirmDialog(project(), state, repoPath, pr, 'close'),
      reopen: () => prConfirmDialog(project(), state, repoPath, pr, 'reopen'),
      base: () => prChangeBaseDialog(project(), state, repoPath, pr),
    }), { anchor }),
    copyUrl: () => { window.api?.writeClipboard?.(url); },
    openHere: () => pageDeps.openWebPagePanel({ url, title: prWebTitle(pr) }),
    openWindow: () => { window.api?.openWebWindow?.(url, prWebTitle(pr)); },
    openBrowser: () => { window.api?.openExternal?.(url); },
    editTitle: () => {
      data().titleEdit = { number: pr.number, busy: false, error: '' };
      data().drafts.set(key, pr.title ?? '');
      prFocusTitle(prRepaintItem(project(), state, repoPath, pr.number));
    },
    titleInput: (text) => { data().drafts.set(key, text); },
    saveTitle: () => { void prSaveTitle(project(), state, repoPath, pr); },
    cancelTitle: () => {
      data().titleEdit = null;
      data().drafts.delete(key);
      prRepaintItem(project(), state, repoPath, pr.number);
    },
  };
}

/** The repository tabs changed what is shown: the tab is painted again, and what is new is read. */
function pickerChanged(ctl: PrTabCtl): void {
  ctl.state.notice = null;
  prPaint(ctl.project, ctl.state, ctl.body);
  prEnsureLoaded(ctl.project, ctl.state);
}

/** Another remote for a repository: its pull requests are read again from that one. */
export function prSetRemote(project: Project, state: PrTabState, repoPath: string, remote: string): void {
  const previous = state.repos.get(repoPath);
  const fresh = prRepoData(remote);
  fresh.remotes = previous ? previous.remotes : [];
  state.repos.set(repoPath, fresh);
  prSaveRemote(project.id, repoPath, remote);
  void prLoad(project, state, repoPath);
}

export function prSetNotice(project: Project, state: PrTabState, notice: Notice): void {
  state.notice = notice;
  const body = prActiveBody(project);
  const ctl = ctlOf(body);
  if (!body || !ctl || !body.querySelector('#pr-notice')) return;
  ctl.paint('notice');
}

/**
 * Repaint the summary, the Remote choice and the list, when `repoPath` is one
 * of the repositories on screen. Several repositories answer together: their
 * repaints run once.
 */
export function prRepaint(project: Project, state: PrTabState, repoPath: string): void {
  const body = prActiveBody(project);
  if (!body || !prIsShown(state, repoPath) || !body.querySelector('#pr-list')) return;
  if (prShownRepos(state).length > 1) { prQueueRepaint(project, state); return; }
  prRepaintNow(project, state, body);
}

export function prQueueRepaint(project: Project, state: PrTabState): void {
  if (state.repaintQueued) return;
  state.repaintQueued = true;
  void Promise.resolve().then(() => {
    state.repaintQueued = false;
    const body = prActiveBody(project);
    if (body && body.querySelector('#pr-list')) prRepaintNow(project, state, body);
  });
}

export function prRepaintNow(project: Project, state: PrTabState, body: HTMLElement): void {
  const shown = prShownRepos(state);
  const ctl = ctlOf(body);
  if (!shown.length || !ctl) return;
  if (shown.length > 1) {
    const entries = prMultiEntries(project, state);
    ctl.summary = prMultiSummaryText(asMulti(entries));
    ctl.touch('live');
    ctl.paint('remote');
  } else {
    const data = prRepoState(project.id, state, present(shown[0], 'repository').path);
    ctl.summary = prSummaryText(data);
    ctl.touch('live');
    if (!body.querySelector('#pr-remote-slot select:focus')) ctl.paint('remote');
  }
  prPaintList(project, state, body);
}

/** The list is drawn again from what the filter, People and the search show now, unless a field in it has the focus (then it waits). */
export function prPaintList(project: Project, state: PrTabState, body: HTMLElement): void {
  const ctl = ctlOf(body);
  const list = pick(body, '#pr-list');
  const repo = prSelectedRepo(state);
  if (!ctl || !list || !repo) return;
  if (prShownRepos(state).length > 1) { prPaintMultiList(project, state, body, list); return; }
  const data = prRepoState(project.id, state, repo.path);
  // Never under the fingers: while a field in the list has the focus, the repaint waits.
  if (prTypingIn(list)) { data.listPending = true; return; }
  data.listPending = false;
  // Painting again keeps the place: the view scrolls, not the list.
  const scroller = body;
  const scrollTop = scroller.scrollTop;
  ctl.statusSnap = null;
  ctl.rowOverrides.clear();
  if (!data.open) {
    ctl.list = data.error && !data.loading ? { kind: 'error', repoPath: repo.path, data } : { kind: 'loading' };
    ctl.paint('list');
    return;
  }
  const view = prShownView(data, state);
  data.viewKey = prViewKey(view);
  ctl.list = { kind: 'single', repoPath: repo.path, data, view, now: new Date(), deps: listDeps() };
  ctl.paint('list');
  scroller.scrollTop = scrollTop;
  prSearchEnsure(project, state, repo.path, view);
}

/** The list of several repositories: one merged list, each row its own repository's. */
export function prPaintMultiList(project: Project, state: PrTabState, body: HTMLElement, list: HTMLElement): void {
  const ctl = ctlOf(body);
  if (!ctl) return;
  const entries = prMultiEntries(project, state);
  // The primary repository holds the "repaint waiting" flag, as the one repository does alone.
  const holder = prRepoState(project.id, state, present(prSelectedRepo(state), 'repository').path);
  if (prTypingIn(list)) { holder.listPending = true; return; }
  holder.listPending = false;
  const scroller = body;
  const scrollTop = scroller.scrollTop;
  const merged = prMergeRepoViews(entries, state);
  state.multiViewKey = prMultiViewKey(merged);
  ctl.statusSnap = null;
  ctl.rowOverrides.clear();
  ctl.list = { kind: 'multi', entries, merged, now: new Date(), deps: listDeps() };
  ctl.paint('list');
  scroller.scrollTop = scrollTop;
  for (const entry of entries) {
    const view = merged.views.get(entry.path);
    if (view) prSearchEnsure(project, state, entry.path, view);
  }
}

/**
 * "Load 10 more" over several repositories: the next page of those that hold
 * fewer than a page of what they have read and the list does not show yet
 * (repoPagePlan), so the others are not read past what is needed.
 */
export function prLoadMorePages(project: Project, state: PrTabState): string[] {
  const merged = prMergeRepoViews(prMultiEntries(project, state), state);
  const size = merged.narrowed ? PR_NARROWED_PAGE_SIZE : PR_PAGE_SIZE;
  const plan = repoPagePlan(merged.lists, merged.held, size);
  for (const path of plan) void prLoadPage(project, state, path, { more: true });
  return plan;
}

/** A row opens or closes: in place, what is under it with it (the tabs of the detail). */
export function prToggle(project: Project, state: PrTabState, repoPath: string, pr: Pr): void {
  const data = prRepoState(project.id, state, repoPath);
  const open = !data.expanded.has(pr.number);
  if (open) data.expanded.add(pr.number); else data.expanded.delete(pr.number);
  // The tab the search's words are in is chosen before the row draws what is under it.
  if (open) prOpenOnHits(data, state, pr);
  controllerOfProject.get(project.id)?.touch(`item:${itemKey(repoPath, pr.number)}`);
}

/**
 * Opened while the search is on: the tab where its words are, so they show
 * marked: Conversation for the description and the comments, Files changed
 * for the files. Not kept as the tab to open next time.
 */
export function prOpenOnHits(data: PrRepoData, state: PrTabState, pr: Pr): void {
  const search = prSearchOf(state);
  if (!search.terms.length) return;
  const where = prSearchMatch(pr, data.texts?.map.get(pr.number) || null, search).where;
  const d = prdState(data, pr);
  if (where.body || where.comments) d.tab = 'conversation';
  else if (where.files.length) d.tab = 'files';
}

/** Paint one row again (after its title changed, or started or stopped being edited): new nodes where it is. */
export function prRepaintItem(project: Project, state: PrTabState, repoPath: string, number: number): HTMLElement | null {
  const body = prActiveBody(project);
  const ctl = ctlOf(body);
  if (!body || !ctl || !prIsShown(state, repoPath)) return null;
  const data = prRepoState(project.id, state, repoPath);
  const selector = prItemSelectorFor(state, repoPath, number);
  const item = body.querySelector(selector);
  const pr = prFindPr(data, number) as Pr | null | undefined;
  if (!item || !pr) return null;
  const search = prSearchOf(state);
  const where = search.terms.length ? prSearchMatch(pr, data.texts?.map.get(number) || null, search).where : null;
  // Among several repositories, the row names its repository again.
  const multi = prShownRepos(state).length > 1;
  const repoOpts = multi ? { repoTag: prMultiEntries(project, state).find(entry => entry.path === repoPath)?.tag, repoIndex: prRepoIndex(state, repoPath) } : {};
  const key = itemKey(repoPath, number);
  ctl.rowOverrides.set(key, {
    pr, deps: listDeps(), expanded: data.expanded.has(number), repo: data.open?.repo || null, now: new Date(), titleEdit: prTitleEditOf(data, pr),
    search: search.terms.length ? search : null, where, ...repoOpts,
  });
  ctl.paint(`item:${key}`);
  return body.querySelector<HTMLElement>(selector);
}

export function prFocusTitle(item: HTMLElement | null): void {
  const input = item?.querySelector<HTMLInputElement>('.pr-title-input');
  if (!input || input.disabled) return;
  input.focus();
  input.select();
}

/** Save the title being edited: refused when empty, nothing when unchanged; GitHub's refusal stays beside the field. */
export async function prSaveTitle(project: Project, state: PrTabState, repoPath: string, pr: Pr): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  const key = `title:${pr.number}`;
  if (!data.titleEdit || data.titleEdit.number !== pr.number || data.titleEdit.busy) return;
  const text = String(data.drafts.get(key) ?? pr.title).trim();
  const fail = (error: string): void => {
    data.titleEdit = { number: pr.number, busy: false, error };
    prFocusTitle(prRepaintItem(project, state, repoPath, pr.number));
  };
  if (!text) { fail('A title cannot be empty.'); return; }
  if (text === pr.title) {
    data.titleEdit = null;
    data.drafts.delete(key);
    prRepaintItem(project, state, repoPath, pr.number);
    return;
  }
  if (!pr.id) { fail('Refresh the list, then try again.'); return; }
  data.titleEdit = { number: pr.number, busy: true, error: '' };
  prRepaintItem(project, state, repoPath, pr.number);
  const result = await prApi('editPullRequest', project.id, repoPath, prRemoteOpts(data, { kind: 'title', pullRequestId: pr.id, title: text }));
  if (state.repos.get(repoPath) !== data) return;
  if (!result?.ok) { fail(result?.error || 'GitHub did not take the title.'); return; }
  for (const item of [...(data.open?.items || []), ...(data.page?.items || [])]) if (item.number === pr.number) item.title = text;
  pr.title = text;
  const conversation = data.detail?.get(pr.number)?.conversation;
  if (conversation?.pr) conversation.pr.title = text;
  data.titleEdit = null;
  data.drafts.delete(key);
  prRepaintItem(project, state, repoPath, pr.number);
  void prLoad(project, state, repoPath, { quiet: true });
}

/** The repaint of one open row's detail (its files came), if it is still on screen and open. */
export function prRepaintDetail(project: Project, state: PrTabState, repoPath: string, pr: Pr): void {
  const body = prActiveBody(project);
  if (!body || !prIsShown(state, repoPath)) return;
  const data = prRepoState(project.id, state, repoPath);
  if (!data.expanded.has(pr.number)) return;
  const item = body.querySelector<HTMLElement>(prItemSelectorFor(state, repoPath, pr.number));
  if (item) prdRepaint(prdContext(project, state, repoPath, item, pr), pr);
}

// --- Filter menu ---

export function prCloseFilterMenu(): void {
  closeCheckMenu();
}

/**
 * A menu of checkboxes under `button` (the filter's, People's): `paint(menu)`
 * puts its contents in the element, a root of the caller's own. A second click
 * on the button, a click elsewhere or Escape closes it. Returns the menu, or
 * null when this click closed one.
 */
export function prOpenCheckMenu(button: HTMLElement, className: string, paint: (menu: HTMLElement) => void): HTMLElement | null {
  return openCheckMenu(button, className, null, paint);
}

export function prOpenFilterMenu(project: Project, state: PrTabState, body: HTMLElement, button: HTMLElement): void {
  openCheckMenu(button, '', <PrFilterMenu state={state} onSet={filter => prSetFilter(project, state, body, filter)} />);
}

/**
 * People: the authors of the pull requests the states filter shows, several
 * at once, the account's own first, each with how many it wrote. None chosen
 * is everyone.
 */
export function prOpenPeopleMenu(project: Project, state: PrTabState, body: HTMLElement, button: HTMLElement): void {
  // Several repositories: the authors of all of them.
  const datas = prShownRepos(state).map(repo => prRepoState(project.id, state, repo.path));
  openCheckMenu(button, 'pr-people-menu', <PrPeopleMenu state={state} datas={datas} onSet={people => prSetPeople(project, state, body, people)} />);
}

export function prSetPeople(project: Project, state: PrTabState, body: HTMLElement, people: string[]): void {
  state.people = people;
  ctlOf(body)?.touch('live');
  prPaintList(project, state, body);
}

/** Prompt: copy a prompt, in English, naming the pull requests shown right now (search.ts, prPromptText). */
export function prOpenPromptMenu(project: Project, state: PrTabState, button: HTMLElement): void {
  const repo = prSelectedRepo(state);
  if (!repo) return;
  const data = prRepoState(project.id, state, repo.path);
  // Several repositories: the pull requests shown, repository by repository, each prompt naming its own.
  const multi = prShownRepos(state).length > 1;
  const rows = multi ? prMergeRepoViews(prMultiEntries(project, state), state).rows : [];
  const shown = multi ? rows.map(row => row.pr) : (data.open ? prShownView(data, state).items : []);
  const promptText = (kind: PromptKind): string => (multi ? prMultiPromptText(kind, rows) : prPromptText(kind, shown, data.open?.repo as PromptRepo | undefined));
  const what: Record<PromptKind, string> = { numbers: 'the numbers', titles: 'the numbers and titles' };
  pageDeps.showContextMenu([
    { head: shown.length ? `${prPlural(shown.length, 'pull request')} shown` : 'No pull requests shown' },
    ...PR_PROMPTS.map(([kind, label]) => ({
      label,
      icon: PR_ICONS.prompt(13),
      disabled: !shown.length,
      onClick: () => {
        window.api?.writeClipboard?.(promptText(kind));
        prSetNotice(project, state, { kind: 'ok', text: `Copied a prompt with ${what[kind]} of ${prPlural(shown.length, 'pull request')}.` });
      },
    })),
  ], { anchor: button });
}

export function prSetFilter(project: Project, state: PrTabState, body: HTMLElement, filter: string[]): void {
  state.filter = filter;
  ctlOf(body)?.touch('live');
  const states = prPageStates(filter);
  for (const repo of prShownRepos(state)) {
    const data = prRepoState(project.id, state, repo.path);
    if (states.length && data.open && data.page.key !== states.join(',')) {
      data.page = prEmptyPage(states.join(','));
      void prLoadPage(project, state, repo.path);
    }
  }
  prPaintList(project, state, body);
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

export function prRemoteOpts(data: Pick<PrRepoData, 'remote'>, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return data.remote ? { remote: data.remote, ...extra } : { ...extra };
}

/** Read every open pull request again, or (`maxAge`) take a list the app has had for no longer; then the pages, as many as were read. */
export async function prLoad(project: Project, state: PrTabState, repoPath: string, { quiet = false, maxAge = 0 }: { quiet?: boolean; maxAge?: number } = {}): Promise<boolean> {
  const data = prRepoState(project.id, state, repoPath);
  const request = ++prSeq;
  data.request = request;
  data.loading = true;
  if (!quiet) prRepaint(project, state, repoPath);
  const result = await prApi<ListAnswer>('getPullRequests', project.id, repoPath, prRemoteOpts(data, maxAge ? { maxAge } : {}));
  if (state.repos.get(repoPath) !== data || data.request !== request) return false;
  data.loading = false;
  if (Array.isArray(result?.remotes)) data.remotes = result.remotes;
  if (!result?.ok) {
    data.error = result?.error || 'The pull requests could not be read.';
    data.errorCode = result?.code || null;
    if (!quiet || !data.open) data.open = null;
    prRepaint(project, state, repoPath);
    prShowWanted(project, state, repoPath, { error: data.error });
    return false;
  }
  if (!data.remote && result.remote) data.remote = result.remote;
  data.error = null;
  data.errorCode = null;
  data.open = { repo: result.repo, items: result.items || [], totalCount: result.totalCount || 0, truncated: !!result.truncated };
  data.loadedAt = Date.now();
  prRepaint(project, state, repoPath);
  prShowWanted(project, state, repoPath, true);
  const states = prPageStates(state.filter);
  if (states.length) {
    const key = states.join(',');
    const read = data.page.key === key ? data.page.items.length : 0;
    if (data.page.key !== key) data.page = prEmptyPage(key);
    void prLoadPage(project, state, repoPath, { refill: read });
  }
  return true;
}

/**
 * Closed and merged pull requests, a page at a time: the next page (`more`),
 * or the first again, as long as what was read before (`refill`).
 */
export async function prLoadPage(project: Project, state: PrTabState, repoPath: string, { more = false, refill = 0 }: { more?: boolean; refill?: number } = {}): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  const states = prPageStates(state.filter);
  if (!states.length) return;
  const key = states.join(',');
  if (data.page.key !== key) data.page = prEmptyPage(key);
  const page = data.page;
  if (more && (!page.hasNextPage || !page.endCursor)) return;
  const request = ++prSeq;
  page.request = request;
  page.loading = true;
  page.error = null;
  prRepaint(project, state, repoPath);
  const narrowed = (state.people || []).length > 0 || prSearchOf(state).terms.length > 0;
  const size = narrowed ? PR_NARROWED_PAGE_SIZE : PR_PAGE_SIZE;
  const first = refill ? Math.min(100, Math.max(size, refill)) : size;
  const opts = prRemoteOpts(data, { states, first });
  if (more) opts.after = page.endCursor;
  const result = await prApi<PageAnswer>('getPullRequestsPage', project.id, repoPath, opts);
  if (state.repos.get(repoPath) !== data || data.page !== page || page.request !== request) return;
  page.loading = false;
  if (!result?.ok) {
    page.error = result?.error || 'The pull requests could not be read.';
  } else {
    page.items = more ? [...page.items, ...(result.items || [])] : (result.items || []);
    page.totalCount = result.totalCount || 0;
    page.hasNextPage = !!result.hasNextPage;
    page.endCursor = result.endCursor || null;
    page.loaded = true;
  }
  prRepaint(project, state, repoPath);
}

export async function prLoadFiles(project: Project, state: PrTabState, repoPath: string, pr: Pr): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  const key = prFilesKey(pr);
  if (data.files.get(key)?.loading) return;
  const entry: FilesEntry = { loading: true };
  data.files.set(key, entry);
  const result = await prApi<FilesAnswer>('getPullRequestFiles', project.id, repoPath, prRemoteOpts(data, { number: pr.number }));
  if (state.repos.get(repoPath) !== data || data.files.get(key) !== entry) return;
  if (result?.ok) {
    data.files.set(key, { files: result.files || [], truncated: !!result.truncated });
  } else {
    data.files.set(key, { error: result?.error || 'The changed files could not be read.' });
  }
  prRepaintDetail(project, state, repoPath, pr);
}

/**
 * The search needs the texts of the pull requests it looks through: those
 * never read, or changed on GitHub since, PR_TEXTS_BATCH a request, at most
 * PR_TEXTS_PARALLEL requests at once; each answer asks for the next ones.
 */
export function prSearchEnsure(project: Project, state: PrTabState, repoPath: string, view: PrView | null | undefined): void {
  if (!view || !view.search?.terms.length) return;
  const data = prRepoState(project.id, state, repoPath);
  const texts = data.texts;
  const need = view.candidates
    .filter(pr => !texts.pending.has(pr.number) && !texts.failed.has(pr.number) && prTextsStale(texts.map.get(pr.number), pr))
    .map(pr => pr.number);
  while (texts.running < PR_TEXTS_PARALLEL && need.length) void prReadTexts(project, state, repoPath, need.splice(0, PR_TEXTS_BATCH));
}

export async function prReadTexts(project: Project, state: PrTabState, repoPath: string, numbers: number[]): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  const texts = data.texts;
  texts.running++;
  for (const n of numbers) texts.pending.add(n);
  const result = await prApi<TextsAnswer>('getPullRequestTexts', project.id, repoPath, prRemoteOpts(data, { numbers }));
  texts.running--;
  for (const n of numbers) texts.pending.delete(n);
  if (state.repos.get(repoPath) !== data) return;
  if (result?.ok) {
    const got = new Set<number>();
    for (const item of result.items || []) { texts.map.set(item.number, item); got.add(item.number); }
    const missing = numbers.filter(n => !got.has(n));
    for (const n of missing) texts.failed.add(n);
    if (missing.length) texts.error = 'GitHub did not give them.';
  } else {
    for (const n of numbers) texts.failed.add(n);
    texts.error = result?.error || 'GitHub could not be read.';
  }
  prAfterTexts(project, state, repoPath);
}

/** After texts came: the rows again if what shows changed, else only the search's line; then the next ones. */
export function prAfterTexts(project: Project, state: PrTabState, repoPath: string): void {
  const body = prActiveBody(project);
  const ctl = ctlOf(body);
  const list = body?.querySelector<HTMLElement>('#pr-list');
  if (!body || !ctl || !list || !prIsShown(state, repoPath)) return;
  if (prShownRepos(state).length > 1) { prAfterTextsMulti(project, state, body, list); return; }
  const data = prRepoState(project.id, state, repoPath);
  const view = prShownView(data, state);
  if (prViewKey(view) !== data.viewKey) { prPaintList(project, state, body); return; }
  const line = list.querySelector('#pr-search-status');
  if (line) {
    ctl.statusSnap = { view, parts: [{ texts: data.texts, candidates: view.candidates }] };
    ctl.paint('status');
  } else if (view.search.terms.length) {
    prPaintList(project, state, body);
    return;
  }
  prSearchEnsure(project, state, repoPath, view);
}

/** After texts came, with several repositories: the same as for one, over the merged list. */
export function prAfterTextsMulti(project: Project, state: PrTabState, body: HTMLElement, list: HTMLElement): void {
  const ctl = ctlOf(body);
  if (!ctl) return;
  const entries = prMultiEntries(project, state);
  const merged = prMergeRepoViews(entries, state);
  if (prMultiViewKey(merged) !== state.multiViewKey) { prPaintList(project, state, body); return; }
  const line = list.querySelector('#pr-search-status');
  if (line) {
    const read = entries.filter(entry => entry.data.open);
    ctl.statusSnap = { view: merged, parts: read.map(entry => ({ texts: entry.data.texts, candidates: present(merged.views.get(entry.path), 'view').candidates })) };
    ctl.paint('status');
  } else if (merged.search.terms.length) {
    prPaintList(project, state, body);
    return;
  }
  for (const entry of entries) {
    const view = merged.views.get(entry.path);
    if (view) prSearchEnsure(project, state, entry.path, view);
  }
}

/** What the open pull requests' tabs read is read again when they are painted. */
function prStaleDetails(data: PrRepoData): void {
  for (const d of data.detail.values()) {
    const parts: Record<'conversation' | 'commits' | 'checks' | 'viewed', { loadedAt?: number } | null> = d;
    for (const what of ['conversation', 'commits', 'checks', 'viewed'] as const) {
      const part = parts[what];
      if (part) part.loadedAt = 0;
    }
  }
}

export async function prRefresh(project: Project, state: PrTabState, repoPath: string, { notice = false, maxAge = 0 }: { notice?: boolean; maxAge?: number } = {}): Promise<void> {
  if (notice) {
    prSetNotice(project, state, { kind: 'busy', text: 'Reading pull requests…' });
    // The search tries again the pull requests it could not read.
    const texts = prRepoState(project.id, state, repoPath).texts;
    texts.failed.clear();
    texts.error = null;
    prStaleDetails(prRepoState(project.id, state, repoPath));
  }
  const ok = await prLoad(project, state, repoPath, { quiet: true, maxAge });
  if (notice && state.notice?.kind === 'busy') {
    const data = prRepoState(project.id, state, repoPath);
    prSetNotice(project, state, ok || !data.error ? null : { kind: 'error', text: data.error });
  }
}

/** Refresh: every repository shown is read again (the one alone as prRefresh does). */
export async function prRefreshShown(project: Project, state: PrTabState, { notice = false }: { notice?: boolean } = {}): Promise<void> {
  const shown = prShownRepos(state);
  if (shown.length === 1) return prRefresh(project, state, present(shown[0], 'repository').path, { notice });
  if (notice) {
    prSetNotice(project, state, { kind: 'busy', text: 'Reading pull requests…' });
    for (const repo of shown) {
      const data = prRepoState(project.id, state, repo.path);
      data.texts.failed.clear();
      data.texts.error = null;
      prStaleDetails(data);
    }
  }
  await Promise.all(shown.map(repo => prLoad(project, state, repo.path, { quiet: true })));
  if (notice && state.notice?.kind === 'busy') {
    const failed = shown.map(repo => prRepoState(project.id, state, repo.path)).find(data => data.error);
    prSetNotice(project, state, failed ? { kind: 'error', text: present(failed.error, 'error') } : null);
  }
}

/** Read the pull requests of every repository shown when they were never read, or long ago. */
export function prEnsureLoaded(project: Project, state: PrTabState): void {
  for (const repo of prShownRepos(state)) {
    if (repo.git === false) continue;
    const data = prRepoState(project.id, state, repo.path);
    if (data.loading) continue;
    const maxAge = prShowWanted(project, state, repo.path, false) ? 0 : PR_STALE_MS;
    if (!data.open) void prLoad(project, state, repo.path, { maxAge });
    else if (!maxAge || Date.now() - data.loadedAt > PR_STALE_MS) void prRefresh(project, state, repo.path, { maxAge });
  }
}

/** The pull request asked for from elsewhere (wanted-pr.ts), in the list there is; `wasRead` once that was read again, or could not be. True while one is asked for. */
function prShowWanted(project: Project, state: PrTabState, repoPath: string, wasRead: boolean | { error: string | null }): boolean {
  const body = prActiveBody(project);
  const data = prRepoState(project.id, state, repoPath);
  return showWantedPr(project.id, repoPath, wasRead, body && prIsShown(state, repoPath) ? {
    open: data.open,
    show: (number) => {
      data.expanded.add(number);
      const isListed = prShownView(data, state).items.some(pr => pr.number === number);
      if (!isListed) Object.assign(state, { search: '', people: [], filter: [...PR_DEFAULT_FILTER], notice: { kind: 'ok', text: `The search and the filters were cleared to show #${number}.` } });
      (isListed ? prPaintList : prPaint)(project, state, body);
      body.querySelector(prItemSelectorFor(state, repoPath, number))?.scrollIntoView({ block: 'start' });
    },
    say: (text) => { prSetNotice(project, state, { kind: 'error', text }); body.querySelector('.wt-notice')?.scrollIntoView({ block: 'center' }); },
  } : null);
}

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

// --- Actions ---

/** Run one action from its dialog: an error stays in the dialog, success closes it and reads the list again. */
export async function prRunAction(project: Project, state: PrTabState, repoPath: string, pr: Pr, params: Record<string, unknown>, handle: { close: () => void }): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  const result = await prApi<ChangeAnswer>('runPullRequestAction', project.id, repoPath, prRemoteOpts(data, { number: pr.number, ...params }));
  if (!result?.ok) throw new Error(result?.error || 'GitHub did not do it.');
  handle.close();
  state.dialogOpen = false;
  prSetNotice(project, state, { kind: 'ok', text: result.message || 'Done.' });
  // The files of a merged or closed pull request stay as they were.
  void prLoad(project, state, repoPath, { quiet: true });
}

export type ActionDialogOptions = {
  title: string; body: ReactNode; primaryLabel: string; primaryDanger?: boolean; focusSelector?: string;
  params: () => Record<string, unknown>;
};

/** A confirmation of one action over a pull request: a form dialog the tab draws beside its tree. */
export function prOpenActionDialog(project: Project, state: PrTabState, repoPath: string, pr: Pr, { title, body, primaryLabel, primaryDanger = false, focusSelector, params }: ActionDialogOptions): boolean {
  const ctl = controllerOfProject.get(project.id);
  if (!ctl) return false;
  let failed = false;
  state.dialogOpen = true;
  ctl.showDialog(
    <PrActionDialog
      title={title} primaryLabel={primaryLabel} primaryDanger={primaryDanger} focusSelector={focusSelector}
      onCancel={() => {
        state.dialogOpen = false;
        ctl.closeDialog();
        // A refused action may mean the list is behind GitHub (new commits, a merge elsewhere).
        if (failed) void prLoad(project, state, repoPath, { quiet: true });
      }}
      onSubmit={async () => {
        try {
          await prRunAction(project, state, repoPath, pr, params(), { close: () => ctl.closeDialog() });
        } catch (err) {
          failed = true;
          throw err;
        }
      }}
    >{body}</PrActionDialog>,
  );
  return true;
}

const isAction = (action: string): action is PrAction => Object.hasOwn(PR_ACTION_COPY, action);

export function prConfirmDialog(project: Project, state: PrTabState, repoPath: string, pr: Pr, action: string): boolean {
  if (!isAction(action)) return false;
  const copy = PR_ACTION_COPY[action];
  return prOpenActionDialog(project, state, repoPath, pr, {
    title: copy.title,
    body: <PrConfirmBody pr={pr} action={action} />,
    primaryLabel: copy.primary,
    primaryDanger: !!copy.danger,
    focusSelector: '.gg-dialog-cancel',
    params: () => ({ action }),
  });
}

export function prMergeDialog(project: Project, state: PrTabState, repoPath: string, pr: Pr): boolean {
  const data = prRepoState(project.id, state, repoPath);
  const repo = data.open?.repo;
  if (prMergeBlock(pr, repo)) return false;
  const method = createRef<HTMLSelectElement>();
  const deleteBox = createRef<HTMLInputElement>();
  return prOpenActionDialog(project, state, repoPath, pr, {
    title: `Merge pull request #${pr.number}`,
    body: <PrMergeBody pr={pr} repo={repo} methodRef={method} deleteRef={deleteBox} />,
    primaryLabel: 'Merge',
    focusSelector: '#pr-merge-method',
    params: () => mergeParams(method.current?.value, !!deleteBox.current?.checked, pr),
  });
}

/**
 * What the merge dialog asks gh for. Read once the dialog is busy, when
 * every field is disabled: so a fork's branch is told apart by the pull
 * request, not by its disabled checkbox.
 */
function mergeParams(method: string | undefined, deleteChecked: boolean, pr: Pr): Record<string, unknown> {
  const params: Record<string, unknown> = { action: 'merge', method, deleteBranch: !pr.crossRepository && deleteChecked };
  if (/^[0-9a-f]{40}$/.test(pr.headOid || '')) params.headOid = pr.headOid;
  return params;
}

/** mergeParams over the dialog's fields, found by their ids in `dialog`. */
export function prMergeParams(dialog: ParentNode, pr: Pr): Record<string, unknown> {
  const method = dialog.querySelector<HTMLSelectElement>('#pr-merge-method')?.value;
  const deleteBox = dialog.querySelector<HTMLInputElement>('#pr-merge-delete');
  return mergeParams(method, !!(deleteBox && deleteBox.checked), pr);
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
