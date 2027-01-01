// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests view's types, the state it keeps per project and repository,
// and the small reads of that state. tab.tsx gives them out.
import { reasonOf } from '../../../common/unknown-values';
import type { RepoTabRepo } from '../../ui/RepoTabs';
import { gitRepoTabLabel, gitShownRepos } from '../worktrees/repo-tabs';
import { relative, type Icons } from './commits-checks-helpers';
import type { prdState } from './detail';
import { PR_DEFAULT_FILTER, plural, type PullRequest } from './list-helpers';
import type { Answer } from './pr-api';
import { prSavedRemote } from './saved-remote';
import { prParseSearch, prSearchWhereText, type PrTexts, type Search, type SearchWhere } from './search';
import type { MergeRepo } from './tab-parts';
import { pageDeps } from './page-deps';
import { pageHas } from './page-has';
import { buildGitChangeTree, gitTreeRows } from '../git-workspace/workspace';

/** A pull request as getPullRequests and getPullRequestsPage give it. */
export type Pr = PullRequest & { id?: string; title?: string; updatedAt?: string | null; authorAvatar?: string | null; viewerCanUpdate?: boolean; viewerCanClose?: boolean; [key: string]: unknown };

export type Repository = RepoTabRepo & { git?: boolean };

export type Project = { id: string; name?: string; root?: string; folders?: { path: string }[]; [key: string]: unknown };

export type Remote = { name: string; slug: string };

export type Notice = { kind: string; text: string | undefined } | null;

export type PrPage = {
  key: string;
  items: Pr[];
  endCursor: string | null;
  hasNextPage: boolean;
  totalCount: number;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  request: number;
};

/** A changed file as getPullRequestFiles gives it, with the diff read for it when GitHub gave no patch. */
export type PrFile = {
  path: string;
  oldPath?: string | null;
  status?: string;
  insertions?: number;
  deletions?: number;
  patch?: string;
  tooLarge?: boolean;
  textDiff?: TextDiff | null;
  textDiffRead?: Promise<void>;
  index?: number;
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
  items: Pr[];
  candidates: Pr[];
  search: Search;
  where: Map<number, SearchWhere> | null;
  read: number;
  unread: number;
  people: string[];
  narrowed: boolean;
};

export type PrEntry = { repo: Repository; path: string; index: number; data: PrRepoData; tag: { name: string; color: string; title: string } };

export type PrMergedRow = { entry: PrEntry; order: number; pr: Pr; where: SearchWhere | null };

export type PrMerged = {
  rows: PrMergedRow[];
  items: Pr[];
  views: Map<string, PrView | null>;
  lists: { key: string; items: Pr[]; hasMore: boolean }[];
  held: Record<string, number>;
  hasMore: boolean;
  search: Search;
  people: string[];
  narrowed: boolean;
  read: number;
  unread: number;
};

const projectPullRequestsTabState = new Map<string, PrTabState>();

// How a pull request's files are laid out, 'tree' or 'list': one choice for
// every project, kept as the Changes tab keeps its own. Tree at first.
export const PR_FILE_VIEW_KEY = 'pullRequests.fileView';

// Showing the view again, or the window getting the focus back, reads the list
// again once it is older than this.
export const PR_STALE_MS = 60_000;

// Pull requests whose texts one request reads, and how many requests at once.
export { PR_TEXTS_BATCH, PR_TEXTS_PARALLEL } from '../../../../shared/src/pulls-search-model';

// Diffs of files GitHub gave no patch for (prReadTextDiff) read at once, the others waiting.
export const PR_TEXT_DIFFS_PARALLEL = 3;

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
    remote, // the remote asked for; null lets main choose
    remotes: [], // the repository's GitHub remotes, for the Remote combo
    open: null, // { repo, items, totalCount, truncated } once read
    error: null,
    errorCode: null,
    loading: false,
    loadedAt: 0,
    request: 0,
    page: prEmptyPage(),
    expanded: new Set(), // pull request numbers shown open
    files: new Map(), // `${number}@${headOid}` → { loading } | { files, truncated } | { error }
    openFiles: new Map(), // the same key → Set of file paths whose diff is shown; none at first
    closedFolders: new Map(), // the same key → Set of tree folders closed
    detail: new Map(), // number → what an open pull request's tabs hold (detail.ts)
    drafts: new Map(), // editor key → its text, kept while it is open
    titleEdit: null, // { number, busy, error } while a title is edited in place
    listPending: false, // a repaint waiting for the focus to leave a field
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

export const prPlural = (n: number, word: string): string => plural(n, word);

let prSearchCache: { raw: string | null; parsed: Search } = { raw: null, parsed: { raw: '', terms: [] } };

/** The search box's text, parsed once per text. */
export function prSearchOf(state: Partial<Pick<PrTabState, 'search'>> | null | undefined): Search {
  const raw = state?.search || '';
  if (prSearchCache.raw !== raw) prSearchCache = { raw, parsed: prParseSearch(raw) };
  return prSearchCache.parsed;
}

/** What makes the rows what they are (not the status line): the list is painted again only when it changes. */
export function prViewKey(view: PrView): string {
  return view.items.map((pr) => `${pr.number}:${view.where ? prSearchWhereText(view.where.get(pr.number)) : ''}`).join(',');
}

export function prFileView(): 'tree' | 'list' {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(PR_FILE_VIEW_KEY);
  } catch {
    /* none */
  }
  return stored === 'list' ? 'list' : 'tree';
}

export function setPrFileView(view: string | undefined): void {
  try {
    localStorage.setItem(PR_FILE_VIEW_KEY, view === 'list' ? 'list' : 'tree');
  } catch {
    /* storage refused */
  }
}

export type PrFileRow = { kind: 'folder'; depth: number; name: string; key: string; count: number; collapsed: boolean } | { kind: 'file'; depth: number; file: PrFile & { index: number } };

/** The states a view asks for: the default ones when its state has none. */
export const prFilterOf = (state: Partial<Pick<PrTabState, 'filter'>>): string[] => state.filter || [...PR_DEFAULT_FILTER];

export const prPeopleOf = (state: Partial<Pick<PrTabState, 'people'>>): string[] => state.people || [];

export function prFilesKey(pr: Pick<Pr, 'number' | 'headOid'>): string {
  return `${pr.number}@${pr.headOid || ''}`;
}

export function prRelative(iso: string | null | undefined, now: Date = new Date()): string {
  return relative(iso, now);
}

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
  const git = shown.filter((repo) => repo.git !== false);
  return git.length ? git : shown.slice(0, 1);
}

export function prIsShown(state: PrTabState, repoPath: string): boolean {
  return prShownRepos(state).some((repo) => repo.path === repoPath);
}

export function prRepoIndex(state: PrTabState, repoPath: string): number {
  return (state.repositories || []).findIndex((repo) => repo.path === repoPath);
}

/** Which row: a number is a repository's own, so with several repositories shown the row's repository goes with it. */
export function prItemSelector(index: number | null | undefined, number: number): string {
  return index == null ? `.pr-item[data-pr="${number}"]` : `.pr-item[data-repo="${index}"][data-pr="${number}"]`;
}

export function prItemSelectorFor(state: PrTabState, repoPath: string, number: number): string {
  return prItemSelector(prShownRepos(state).length > 1 ? prRepoIndex(state, repoPath) : null, number);
}

/** What makes the merged rows what they are: the list is painted again only when it changes. */
export function prMultiViewKey(merged: PrMerged): string {
  const searching = merged.search.terms.length > 0;
  return merged.rows.map((row) => `${row.entry.path}#${row.pr.number}:${searching && row.where ? prSearchWhereText(row.where) : ''}`).join(',');
}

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

export function prReadTextDiff(read: () => (TextDiff & Answer) | Promise<TextDiff & Answer>): Promise<TextDiff & Answer> {
  return new Promise((resolve) => {
    const start = (): void => {
      prTextDiffQueue.running++;
      Promise.resolve()
        .then(read)
        .then(
          (value) => resolve(value),
          (err: unknown) => resolve({ error: reasonOf(err) }),
        )
        .finally(() => {
          prTextDiffQueue.running--;
          prTextDiffQueue.waiting.shift()?.();
        });
    };
    if (prTextDiffQueue.running < PR_TEXT_DIFFS_PARALLEL) start();
    else prTextDiffQueue.waiting.push(start);
  });
}

export function prSelectedRepo(state: PrTabState): Repository | null {
  const repos = state.repositories || [];
  return repos.find((r) => r.path === state.selectedRepo) ?? repos.at(0) ?? null;
}

/** The repository's name and how many pull requests are open, drafts apart. What main gave may lack a field. */
function openSummary({ items, repo }: Partial<NonNullable<PrRepoData['open']>>): string {
  const all = items || [];
  const drafts = all.filter((pr) => pr.isDraft).length;
  const more = drafts ? `, ${plural(drafts, 'draft')}` : '';
  return `${repo?.nameWithOwner || ''} · ${all.length - drafts} open${more}`;
}

/** What the search read of a pull request, if anything; a repository may have kept no texts. */
export const prTextOf = ({ texts }: Partial<Pick<PrRepoData, 'texts'>>, number: number): PrTexts | null => texts?.map.get(number) || null;

/** The closed and merged pull requests read; a repository not read yet may have no page either. */
export const prPageItems = ({ page }: Partial<Pick<PrRepoData, 'page'>>): Pr[] | undefined => page?.items;

/** What the open pull requests' tabs keep, if the repository kept any. */
export const prDetails = ({ detail }: Partial<Pick<PrRepoData, 'detail'>>): PrRepoData['detail'] | undefined => detail;

export function prSummaryText(data: PrRepoData): string {
  if (data.open) return openSummary(data.open);
  if (data.loading) return 'Reading pull requests…';
  return '';
}

export function prRemoteOpts(data: Pick<PrRepoData, 'remote'>, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return data.remote ? { remote: data.remote, ...extra } : { ...extra };
}

/** PICONS of projects-view.js, read now. */
export function picons(): Icons {
  // The page gives them; a test's page may not.
  const page: { PICONS(): Icons | undefined } = pageDeps;
  return page.PICONS() ?? {};
}

/** escapeHtml leaves quotes alone; attribute values need them escaped too. */
export function prAttr(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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
  if (view !== 'tree' || !pageHas.changeTree) return indexed.map((file) => ({ kind: 'file', depth: 0, file }));
  return gitTreeRows(buildGitChangeTree(indexed), closedFolders, '').map((row): PrFileRow => (row.kind === 'folder' ? { kind: 'folder', depth: row.depth, name: row.name, key: row.key, count: row.count, collapsed: row.collapsed } : { kind: 'file', depth: row.depth, file: row.change }));
}
