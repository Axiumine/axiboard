// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pure parts of the Pull Requests list (project-pull-requests-view.js):
// status and filter helpers, the merged list, plurals, the empty text, relative
// times, Merge's block, the row menu's items, the web address. Typed functions
// with the same outputs as the legacy ones; not wired into the page yet.
import { textOr } from '../../../common/unknown-values';
import { relative, type Icons } from './commits-checks-helpers';

export type PrState = 'OPEN' | 'CLOSED' | 'MERGED' | (string & {});
export type PrStatus = 'open' | 'draft' | 'closed' | 'merged';
export type PrFilter = readonly string[];

export type PullRequest = {
  number: number;
  title?: string;
  url?: string;
  state?: PrState;
  isDraft?: boolean;
  createdAt?: string | null;
  closedAt?: string | null;
  mergedAt?: string | null;
  author?: string;
  head?: string;
  headOid?: string;
  base?: string;
  crossRepository?: boolean;
  additions?: number;
  deletions?: number;
  changedFiles?: number;
  mergeable?: string | null;
  reviewDecision?: string | null;
  checks?: string | null;
  viewerDidAuthor?: boolean;
  viewerCanUpdate?: boolean;
  viewerCanReopen?: boolean;
};

export type PrRepo = {
  canWrite?: boolean;
  mergeMethods?: readonly string[];
  nameWithOwner?: string;
  [key: string]: unknown;
};

/** The filter's choices, in the order the label lists them. */
export const PR_FILTERS: readonly (readonly [PrStatus, string])[] = [
  ['open', 'Open'],
  ['draft', 'Draft'],
  ['closed', 'Closed'],
  ['merged', 'Merged'],
];
export const PR_DEFAULT_FILTER: readonly string[] = ['open', 'draft'];
export const PR_PAGE_SIZE = 10;
/** With the search or People on, a page of closed and merged ones holds this many. */
export const PR_NARROWED_PAGE_SIZE = 100;
export const PR_STATE_LABELS: Readonly<Record<PrStatus, string>> = { open: 'Open', draft: 'Draft', closed: 'Closed', merged: 'Merged' };

/** prPlural */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** open | draft | closed | merged */
export function prStatus(pr: Pick<PullRequest, 'state' | 'isDraft'>): PrStatus {
  if (pr.state === 'MERGED') return 'merged';
  if (pr.state === 'CLOSED') return 'closed';
  return pr.isDraft ? 'draft' : 'open';
}

export function prVisible(pr: Pick<PullRequest, 'state' | 'isDraft'>, filter: PrFilter | null | undefined): boolean {
  return (filter || []).includes(prStatus(pr));
}

/** The states that come in pages, for the filter: closed and/or merged. */
export function prPageStates(filter: PrFilter | null | undefined): ('CLOSED' | 'MERGED')[] {
  const states: ('CLOSED' | 'MERGED')[] = [];
  if ((filter || []).includes('closed')) states.push('CLOSED');
  if ((filter || []).includes('merged')) states.push('MERGED');
  return states;
}

/** All open ones and the pages read so far, as the filter shows them: newest first. */
export function prMergeLists(openItems: readonly (PullRequest | null)[] | null | undefined, pageItems: readonly (PullRequest | null)[] | null | undefined, filter: PrFilter | null | undefined): PullRequest[] {
  const byNumber = new Map<number, PullRequest>();
  for (const pr of [...(openItems || []), ...(pageItems || [])]) {
    if (pr && !byNumber.has(pr.number)) byNumber.set(pr.number, pr);
  }
  return [...byNumber.values()].filter((pr) => prVisible(pr, filter)).sort((a, b) => textOr(b.createdAt).localeCompare(textOr(a.createdAt)) || b.number - a.number);
}

export function prFilterLabel(filter: PrFilter | null | undefined): string {
  const chosen = PR_FILTERS.filter(([key]) => (filter || []).includes(key));
  if (chosen.length === PR_FILTERS.length) return 'All';
  return chosen.map(([, label]) => label).join(', ');
}

export function prIsDefaultFilter(filter: PrFilter | null | undefined): boolean {
  const chosen = filter || [];
  return chosen.length === PR_DEFAULT_FILTER.length && PR_DEFAULT_FILTER.every((key) => chosen.includes(key));
}

/** The filter with `key` turned on or off; the last choice left stays on. */
export function prToggleFilter(filter: PrFilter, key: string): PrFilter {
  if (!PR_FILTERS.some(([k]) => k === key)) return filter;
  const on = filter.includes(key);
  if (on && filter.length === 1) return filter;
  const next = on ? filter.filter((k) => k !== key) : [...filter, key];
  return PR_FILTERS.map(([k]) => k).filter((k) => next.includes(k));
}

export function prWordList(words: readonly string[]): string {
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}` : words[0] || '';
}

export function prEmptyText(filter: PrFilter | null | undefined, { people = [], search = '' }: { people?: readonly string[] | null; search?: string | null } = {}): string {
  const states = prWordList(PR_FILTERS.filter(([key]) => (filter || []).includes(key)).map(([, label]) => label.toLowerCase()));
  const who = people || [];
  const by = who.length ? ` by ${prWordList(who)}` : '';
  const matching = textOr(search).trim() ? ` matching “${String(search).trim()}”` : '';
  return `No ${states} pull requests${by}${matching}`;
}

/** "closed", "merged" or "closed and merged", for the pages' footer. */
export function prPagedWords(states: readonly string[] | null | undefined): string {
  return (states || []).map((s) => s.toLowerCase()).join(' and ');
}

/** The author, and anyone who may write to the repository, may change a pull request. */
export function prCanEdit(pr: Pick<PullRequest, 'viewerDidAuthor'>, repo: PrRepo | null | undefined): boolean {
  return !!(repo && repo.canWrite) || !!pr.viewerDidAuthor;
}

/** Why Merge is off for this pull request, or null when it may be merged. */
export function prMergeBlock(pr: PullRequest, repo: PrRepo | null | undefined): string | null {
  if (pr.state === 'OPEN' && pr.isDraft) return 'A draft cannot be merged. Mark it ready for review first.';
  if (pr.state !== 'OPEN') return 'Only an open pull request can be merged.';
  if (!repo || !repo.canWrite) return 'Your GitHub account cannot merge in this repository.';
  if (!(repo.mergeMethods || []).length) return 'The repository allows no merge method.';
  if (pr.mergeable === 'CONFLICTING') return `It has conflicts with ${pr.base}. Resolve them first.`;
  return null;
}

/** The pull request's page on GitHub, or null when gh gave no web address. */
export function prWebUrl(pr: { url?: unknown } | null | undefined): string | null {
  return pr && typeof pr.url === 'string' && /^https?:\/\//i.test(pr.url) ? pr.url : null;
}

/** The title the page's panel and window carry. */
export function prWebTitle(pr: Pick<PullRequest, 'number' | 'title'>): string {
  return `#${pr.number} ${pr.title || ''}`.trim();
}

/** prRelative: "3 days ago", or "" for no or a bad date. */
export function prRelative(iso: string | null | undefined, now: Date = new Date()): string {
  return relative(iso, now);
}

export function prWhenText(pr: PullRequest, now?: Date): string {
  const status = prStatus(pr);
  if (status === 'merged') return `merged ${prRelative(pr.mergedAt || pr.closedAt, now)}`;
  if (status === 'closed') return `closed ${prRelative(pr.closedAt, now)}`;
  return `opened ${prRelative(pr.createdAt, now)}`;
}

function prSvg(paths: string): (size?: number) => string {
  return (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

/** Lucide's pull request glyphs, one per state, and the filter's (PR_ICONS). */
export const PR_ICONS: Readonly<Record<'open' | 'draft' | 'closed' | 'merged' | 'filter' | 'people' | 'prompt', (size?: number) => string>> = {
  open: prSvg('<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M6 9v12"/>'),
  draft: prSvg('<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M18 6V5"/><path d="M18 11v-1"/><path d="M6 9v12"/>'),
  closed: prSvg('<circle cx="6" cy="6" r="3"/><path d="M6 9v12"/><path d="m21 3-6 6"/><path d="m21 9-6-6"/><path d="M18 11.5V15"/><circle cx="18" cy="18" r="3"/>'),
  merged: prSvg('<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>'),
  filter: prSvg('<path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/>'),
  people: prSvg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
  prompt: prSvg('<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M8 11h8"/><path d="M8 15h5"/>'),
};

export type RowMenuActions = { reopen?: () => void; ready?: () => void; draft?: () => void; base?: () => void; close?: () => void };
export type RowMenuItem = { sep: true } | { label: string; icon: string; disabled: boolean; danger?: boolean; onClick: () => void };

/**
 * The row's "…" menu: Convert to draft or Ready for review, Change base, then
 * Close; a closed one has Reopen; a merged one has none. `icons` is PICONS
 * (the Change base item's branch glyph).
 */
export function prRowMenuItems(pr: PullRequest, repo: PrRepo | null | undefined, icons: Icons, actions: RowMenuActions = {}): RowMenuItem[] {
  const disabled = !prCanEdit(pr, repo);
  if (pr.state === 'CLOSED') {
    return [{ label: 'Reopen pull request…', icon: PR_ICONS.open(13), disabled: disabled && !pr.viewerCanReopen, onClick: () => actions.reopen?.() }];
  }
  if (pr.state !== 'OPEN') return [];
  const items: RowMenuItem[] = [];
  if (pr.isDraft) items.push({ label: 'Ready for review…', icon: PR_ICONS.open(13), disabled, onClick: () => actions.ready?.() });
  else items.push({ label: 'Convert to draft…', icon: PR_ICONS.draft(13), disabled, onClick: () => actions.draft?.() });
  items.push({ label: 'Change base…', icon: icons.branch?.(13) ?? '', disabled, onClick: () => actions.base?.() });
  items.push({ sep: true });
  items.push({ label: 'Close pull request…', icon: PR_ICONS.closed(13), danger: true, disabled, onClick: () => actions.close?.() });
  return items;
}

export type MultiEntry = {
  path: string;
  index: number;
  tag: RepoTag;
  data: RepoData;
};
export type RepoTag = { name?: string; color?: string; title?: string } | null | undefined;
export type Page = {
  key?: string;
  items: PullRequest[];
  totalCount: number;
  hasNextPage?: boolean;
  endCursor?: string | null;
  loaded?: boolean;
  loading?: boolean;
  error?: string | null;
};
export type RepoData = {
  open?: { repo?: PrRepo | null; items?: PullRequest[]; totalCount?: number; truncated?: boolean } | null;
  page: Page;
  error?: string | null;
  errorCode?: string | null;
  loading?: boolean;
  expanded: { has(n: number): boolean };
  drafts?: { get(k: string): string | undefined } | null;
  titleEdit?: { number: number; busy?: boolean; error?: string } | null;
  texts?: { failed: { has(n: number): boolean }; map?: { has(n: number): boolean; get?(n: number): unknown }; error?: string | null } | null;
};

/** prMultiSummaryText: "3 repositories · 12 open, 2 drafts", over what has been read so far. */
export function prMultiSummaryText(entries: readonly Pick<MultiEntry, 'data'>[]): string {
  const read = entries.filter((entry) => entry.data.open);
  if (!read.length) return entries.some((entry) => entry.data.loading) ? 'Reading pull requests…' : '';
  let drafts = 0;
  let open = 0;
  for (const entry of read) {
    const items = entry.data.open?.items || [];
    const count = items.filter((pr) => pr.isDraft).length;
    drafts += count;
    open += items.length - count;
  }
  const waiting = entries.some((entry) => entry.data.loading) ? ' · reading…' : '';
  const drafted = drafts ? `, ${plural(drafts, 'draft')}` : '';
  return `${entries.length} repositories · ${open} open${drafted}${waiting}`;
}

/** The tools of an address: before Merge, and on an issue's row. */
export interface LinkLive {
  copyUrl: () => void;
  openHere: () => void;
  openWindow: () => void;
  openBrowser: () => void;
}
