// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of a project's pull requests, its filter, what may be done with one and what is said before: the desktop's
// words (views/git/pull-requests), on the phone and on the terminal. Pure: no screen, no call.
import { mergeRepoLists, repoPagePlan } from './repo-selection';
import type { MergeMethod, PullRequestAction, PageState, PullRequest, PullRequestRepo, OpenListing, PullRequestFile, FileDiffAnswer, PullRequestErrorCode as ErrorCode } from './remote/dto-review';

// --- The list and its filter ---

type PrFilterKey = 'open' | 'draft' | 'closed' | 'merged';

const PR_FILTERS: readonly { key: PrFilterKey; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'draft', label: 'Draft' },
  { key: 'closed', label: 'Closed' },
  { key: 'merged', label: 'Merged' },
];

/** What the list shows at first: every open pull request, drafts included. */
const DEFAULT_FILTER: readonly PrFilterKey[] = ['open', 'draft'];
const PAGE_SIZE = 10;

function prStatus(pr: Pick<PullRequest, 'state' | 'isDraft'>): PrFilterKey {
  if (pr.state === 'MERGED') return 'merged';
  if (pr.state === 'CLOSED') return 'closed';
  return pr.isDraft ? 'draft' : 'open';
}

function prVisible(pr: PullRequest, filter: readonly PrFilterKey[]): boolean {
  return filter.includes(prStatus(pr));
}

/** The states the filter asks the computer for, a page at a time. */
function pageStates(filter: readonly PrFilterKey[]): PageState[] {
  const states: PageState[] = [];
  if (filter.includes('closed')) states.push('CLOSED');
  if (filter.includes('merged')) states.push('MERGED');
  return states;
}

/** All open ones and the pages read so far, as the filter shows them: newest first. */
function mergeLists(open: readonly PullRequest[], pages: readonly PullRequest[], filter: readonly PrFilterKey[]): PullRequest[] {
  const byNumber = new Map<number, PullRequest>();
  for (const pr of [...open, ...pages]) if (!byNumber.has(pr.number)) byNumber.set(pr.number, pr);
  return [...byNumber.values()].filter((pr) => prVisible(pr, filter)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') || b.number - a.number);
}

/** One repository's side of the merged list: its open pull requests (all of them), the closed/merged pages read so far, whether GitHub has more pages. */
type RepoPullRequests = { key: string; open: readonly PullRequest[]; pages: readonly PullRequest[]; hasMore: boolean };
type RepoPullRequest = { key: string; pr: PullRequest };
type MergedPullRequests = {
  items: RepoPullRequest[];
  /** Per repository, the closed/merged pull requests read but not shown yet (they wait for a repository that has more pages). */
  held: Record<string, number>;
  /** How many closed/merged ones are shown. */
  pageShown: number;
};

const created = (pr: PullRequest) => new Date(pr.createdAt || 0).getTime();

/**
 * Several repositories' pull requests as one list, the desktop's prMergeRepoViews:
 * every open one of every repository, and the closed/merged pages merged newest
 * first (each repository keeps its own order, and the merge stops where a
 * repository with more pages runs out, so nothing is shown out of place). Then
 * newest first, ties by the repositories' order, then by number. Within one
 * repository an open one hides the same number in a page. For one repository
 * this is mergeLists.
 */
function mergeRepoPullRequests(repos: readonly RepoPullRequests[], filter: readonly PrFilterKey[]): MergedPullRequests {
  const order = new Map(repos.map((repo, index) => [repo.key, index]));
  const shown: RepoPullRequest[] = [];
  const lists = repos.map((repo) => {
    const seen = new Set<number>();
    for (const pr of repo.open) {
      if (seen.has(pr.number)) continue;
      seen.add(pr.number);
      if (prVisible(pr, filter)) shown.push({ key: repo.key, pr });
    }
    const items: PullRequest[] = [];
    for (const pr of repo.pages) {
      if (seen.has(pr.number)) continue;
      seen.add(pr.number);
      if (prVisible(pr, filter)) items.push(pr);
    }
    return { key: repo.key, items, hasMore: repo.hasMore };
  });
  const { merged, held } = mergeRepoLists(lists, (pr) => created(pr));
  for (const entry of merged) shown.push({ key: entry.key, pr: entry.item });
  shown.sort((a, b) => (b.pr.createdAt || '').localeCompare(a.pr.createdAt || '') || Number(order.get(a.key)) - Number(order.get(b.key)) || b.pr.number - a.pr.number);
  return { items: shown, held, pageShown: merged.length };
}

/** The repositories to read the next page of, for a "Load 10 more": those with more pages that hold fewer than a page not shown yet. */
function morePages(repos: readonly RepoPullRequests[], merged: Pick<MergedPullRequests, 'held'>, want = PAGE_SIZE): string[] {
  return repoPagePlan(
    repos.map((repo) => ({ key: repo.key, hasMore: repo.hasMore })),
    merged.held,
    want,
  );
}

function filterLabel(filter: readonly PrFilterKey[]): string {
  const chosen = PR_FILTERS.filter(({ key }) => filter.includes(key));
  if (chosen.length === PR_FILTERS.length) return 'All';
  return chosen.map(({ label }) => label).join(', ');
}

function isDefaultFilter(filter: readonly PrFilterKey[]): boolean {
  return filter.length === DEFAULT_FILTER.length && DEFAULT_FILTER.every((key) => filter.includes(key));
}

/** The filter with `key` turned on or off; the last choice left stays on. */
function toggleFilter(filter: readonly PrFilterKey[], key: PrFilterKey): PrFilterKey[] {
  const on = filter.includes(key);
  if (on && filter.length === 1) return [...filter];
  const next = on ? filter.filter((k) => k !== key) : [...filter, key];
  return PR_FILTERS.map(({ key: k }) => k).filter((k) => next.includes(k));
}

function wordList(words: readonly string[]): string {
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}` : words[0] || '';
}

/** The line of an empty list: of which states, by whom, matching what. */
function emptyText(filter: readonly PrFilterKey[], people: readonly string[] = [], search = ''): string {
  const states = wordList(PR_FILTERS.filter(({ key }) => filter.includes(key)).map(({ label }) => label.toLowerCase()));
  const by = people.length ? ` by ${wordList(people)}` : '';
  const matching = search ? ` matching “${search}”` : '';
  return `No ${states} pull requests${by}${matching}`;
}

/** "closed", "merged" or "closed and merged", for the pages' footer. */
function pagedWords(states: readonly PageState[]): string {
  return states.map((s) => s.toLowerCase()).join(' and ');
}

// --- What may be done ---

/** The author, and anyone who may write to the repository, may change a pull request. */
function canEdit(pr: PullRequest, repo: PullRequestRepo | null | undefined): boolean {
  return !!repo?.canWrite || pr.viewerDidAuthor;
}

/** Why Merge is off for this pull request, or null when it may be merged. */
function mergeBlock(pr: PullRequest, repo: PullRequestRepo | null | undefined): string | null {
  if (pr.state === 'OPEN' && pr.isDraft) return 'A draft cannot be merged. Mark it ready for review first.';
  if (pr.state !== 'OPEN') return 'Only an open pull request can be merged.';
  if (!repo?.canWrite) return 'Your GitHub account cannot merge in this repository.';
  if (!repo.mergeMethods.length) return 'The repository allows no merge method.';
  if (pr.mergeable === 'CONFLICTING') return `It has conflicts with ${pr.base}. Resolve them first.`;
  return null;
}

type ConfirmAction = Exclude<PullRequestAction, 'merge'>;

/** What each action other than Merge asks before it runs, as the desktop's dialogs. */
const ACTION_COPY: Record<ConfirmAction, { menu: string; title: string; confirm: string; text: string; destructive?: boolean }> = {
  draft: {
    menu: 'Convert to draft…',
    title: 'Convert to draft',
    confirm: 'Convert to draft',
    text: 'A draft cannot be merged, and reviewers are not asked to review it. You can mark it ready for review again at any time.',
  },
  ready: {
    menu: 'Ready for review…',
    title: 'Ready for review',
    confirm: 'Mark as ready',
    text: "Reviewers are asked to review it, and it can be merged when the repository's rules allow it.",
  },
  close: {
    menu: 'Close pull request…',
    title: 'Close pull request',
    confirm: 'Close pull request',
    text: 'It is closed without merging. Its branch stays, and the pull request can be reopened on GitHub.',
    destructive: true,
  },
  reopen: {
    menu: 'Reopen pull request…',
    title: 'Reopen pull request',
    confirm: 'Reopen pull request',
    text: 'It is open again, with its branch, its commits and its conversation as they were.',
  },
};

/** The "…" menu of an open pull request: Convert to draft or Ready for review, then Close; Reopen on a closed one. */
function menuActions(pr: PullRequest): ConfirmAction[] {
  if (pr.state === 'CLOSED') return ['reopen'];
  if (pr.state !== 'OPEN') return [];
  return [pr.isDraft ? 'ready' : 'draft', 'close'];
}

/** The row's "…": the actions above, with Change base on an open one (a desktop that has edit-pull-request). */
type RowMenuKey = ConfirmAction | 'base';
function rowMenu(pr: PullRequest, { canChangeBase }: { canChangeBase: boolean }): RowMenuKey[] {
  const actions: RowMenuKey[] = menuActions(pr);
  if (pr.state === 'OPEN' && canChangeBase) actions.splice(1, 0, 'base');
  return actions;
}

const METHOD_LABELS: Record<MergeMethod, string> = {
  merge: 'Create a merge commit',
  squash: 'Squash and merge',
  rebase: 'Rebase and merge',
};

/** What to know before merging: checks, review, whether GitHub knows it can be merged. */
function mergeWarnings(pr: PullRequest): string[] {
  const warnings: string[] = [];
  if (pr.checks === 'FAILURE' || pr.checks === 'ERROR') warnings.push('Its checks failed.');
  else if (pr.checks === 'PENDING' || pr.checks === 'EXPECTED') warnings.push('Its checks are still running.');
  if (pr.reviewDecision === 'CHANGES_REQUESTED') warnings.push('A reviewer asked for changes.');
  else if (pr.reviewDecision === 'REVIEW_REQUIRED') warnings.push('It has not been approved yet.');
  if (pr.mergeable === 'UNKNOWN') warnings.push('GitHub has not worked out yet whether it can be merged.');
  return warnings;
}

type Badge = { text: string; tone: 'draft' | 'bad' | 'good' | 'warn' };

const FAILED: Badge = { text: 'Checks failed', tone: 'bad' };
const RUNNING: Badge = { text: 'Checks running', tone: 'warn' };
const CHECK_BADGES: Partial<Record<string, Badge>> = { SUCCESS: { text: 'Checks passed', tone: 'good' }, FAILURE: FAILED, ERROR: FAILED, PENDING: RUNNING, EXPECTED: RUNNING };

/** A row's badges: draft, conflicts, the review and the checks. */
function badges(pr: PullRequest): Badge[] {
  const list: Badge[] = [];
  if (prStatus(pr) === 'draft') list.push({ text: 'Draft', tone: 'draft' });
  if (pr.state !== 'OPEN') return list;
  if (pr.mergeable === 'CONFLICTING') list.push({ text: 'Conflicts', tone: 'bad' });
  if (pr.reviewDecision === 'APPROVED') list.push({ text: 'Approved', tone: 'good' });
  else if (pr.reviewDecision === 'CHANGES_REQUESTED') list.push({ text: 'Changes requested', tone: 'warn' });
  const checks = CHECK_BADGES[pr.checks ?? ''];
  if (checks) list.push(checks);
  return list;
}

/** "opened …", "merged …" or "closed …", with `when` turning a date into words. */
function whenText(pr: PullRequest, when: (iso: string | null) => string): string {
  const status = prStatus(pr);
  if (status === 'merged') return `merged ${when(pr.mergedAt || pr.closedAt)}`;
  if (status === 'closed') return `closed ${when(pr.closedAt)}`;
  return `opened ${when(pr.createdAt)}`;
}

/** The title of the view when the pull requests cannot be read. */
function errorTitle(code: ErrorCode | undefined): string {
  switch (code) {
    case 'gh-missing':
      return 'The GitHub CLI is needed on the computer';
    case 'gh-auth':
      return 'Sign in to GitHub on the computer';
    case 'no-github-remote':
      return 'No GitHub remote';
    case 'not-found':
      return 'Repository not found on GitHub';
    default:
      return 'The pull requests could not be read';
  }
}

/** "3 open, 1 draft" */
function openText(open: number, drafts: number): string {
  if (!drafts) return `${open} open`;
  const plural = drafts === 1 ? '' : 's';
  return `${open} open, ${drafts} draft${plural}`;
}

/** "owner/repo · 3 open, 1 draft" */
function summaryText(listing: OpenListing | undefined): string {
  if (!listing?.ok) return '';
  const items = listing.items || [];
  const drafts = items.filter((pr) => pr.isDraft).length;
  return `${listing.repo?.nameWithOwner || ''} · ${openText(items.length - drafts, drafts)}`;
}

/** "3 repositories · 12 open, 2 drafts"; for one repository, summaryText. Nothing until one has answered. */
function summaryTextMany(listings: readonly (OpenListing | undefined)[]): string {
  if (listings.length === 1) return summaryText(listings[0]);
  const answered = listings.filter((listing): listing is OpenListing => !!listing?.ok);
  if (!answered.length) return '';
  const items = answered.flatMap((listing) => listing.items || []);
  const drafts = items.filter((pr) => pr.isDraft).length;
  const word = answered.length === 1 ? 'repository' : 'repositories';
  return `${answered.length} ${word} · ${openText(items.length - drafts, drafts)}`;
}

const LETTERS: Record<PullRequestFile['status'], string> = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R' };

function fileLetter(file: Pick<PullRequestFile, 'status'>): string {
  return LETTERS[file.status] || 'M';
}

const onlyRenamed = (file: PullRequestFile): boolean => file.status === 'renamed' && !file.insertions && !file.deletions;

/** Whether a file with no patch may have one the computer can make from its text, as on the desktop. */
const needsTextDiff = (file: PullRequestFile): boolean => !file.patch && !file.tooLarge && !onlyRenamed(file);

/** Why a file shows no diff; `read` is what the computer found when it looked at its text. */
function noPatchText(file: PullRequestFile, read?: FileDiffAnswer): string {
  if (file.tooLarge) return "This pull request's diffs are too large to show them all here.";
  if (onlyRenamed(file)) return 'Renamed, nothing else changed.';
  if (read?.binary) return 'A binary file.';
  if (read?.tooLarge) return 'This file is too large to show its diff here.';
  if (read?.ok) return 'Its text did not change.';
  return 'A binary file, or a diff GitHub does not show.';
}

/** The pull request's page on GitHub, for the browser button before Merge; null when gh gave no web address. */
function webUrl(pr: Pick<PullRequest, 'url'>): string | null {
  return typeof pr.url === 'string' && /^https?:\/\//i.test(pr.url) ? pr.url : null;
}

/**
 * An address the page may show inside the app (PullRequestWebPage, a window
 * of its own): https only and not too long, as on the desktop; null otherwise.
 * Other addresses still go to the browser.
 */
function inAppWebUrl(url: unknown): string | null {
  if (typeof url !== 'string' || url.length > 2048 || !/^https:\/\/[^/\s?#]+/i.test(url) || /\s/.test(url)) return null;
  return url;
}

export {
  type PrFilterKey,
  type PrFilterKey as PrStatus,
  PR_FILTERS,
  DEFAULT_FILTER,
  PAGE_SIZE,
  prStatus,
  prVisible,
  pageStates,
  mergeLists,
  type RepoPullRequests,
  type RepoPullRequest,
  type MergedPullRequests,
  mergeRepoPullRequests,
  morePages,
  filterLabel,
  isDefaultFilter,
  toggleFilter,
  emptyText,
  pagedWords,
  canEdit,
  mergeBlock,
  type ConfirmAction,
  ACTION_COPY,
  menuActions,
  type RowMenuKey,
  rowMenu,
  METHOD_LABELS,
  mergeWarnings,
  type Badge,
  badges,
  whenText,
  errorTitle,
  summaryText,
  summaryTextMany,
  fileLetter,
  needsTextDiff,
  noPatchText,
  webUrl,
  inAppWebUrl,
};
