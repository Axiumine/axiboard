// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an open pull request keeps (its tab, each tab's data, what is open in
// them) and the small reads of it. detail.tsx gives them out.
import { isInput } from '../../ui/event-target';
import type { Check, ChecksSummary, Commit, JobLog } from './commits-checks-helpers';
import type { PrConversation, PrdTab, PrHead, PrMessage, PrThread, PrTimelineItem } from './conversation';
import type { DetailAnswer } from './pr-api';
import type { FilesEntry, Pr, PrRepoData, PrTabState, Project } from './tab-model';

/** A pull request as the list has it. */
export type DetailPr = Pr;

/** The conversation's head (the pull request as the conversation reads it). */
export type Head = PrHead & { title?: string; headOid?: string; mine?: boolean; pendingReviewId?: string | null };

export type Loaded = { loading?: boolean; error?: string; loadedAt?: number };

export type ConversationEntry = Loaded & Omit<PrConversation, 'pr'> & { pr?: Head; items?: PrTimelineItem[]; threads?: PrThread[]; endCursor?: string | null };

export type CommitsEntryD = Loaded & { list?: Commit[]; totalCount?: number; truncated?: boolean };

export type ChecksEntryD = Loaded & { list?: Check[]; summary?: ChecksSummary; rollup?: string | null; headOid?: string };

export type ViewedEntry = Loaded & { map?: Record<string, string> };

export type LoadKind = PrdTab;

/** What one open pull request keeps (prdState). */
export type DetailState = {
  tab: string;
  conversation: ConversationEntry | null;
  commits: CommitsEntryD | null;
  checks: ChecksEntryD | null;
  viewed: ViewedEntry | null;
  openCommits: Set<string>;
  commitFiles: Map<string, FilesEntry>;
  commitOpen: Map<string, Set<string>>;
  commitFolders: Map<string, Set<string>>;
  logs: Map<number, JobLog>;
  openLogs: Set<number>;
  openThreads: Set<string>;
  shownHidden: Set<string>;
  editors: Set<string>;
  busy: Set<string>;
  pending: boolean;
  pollTimer: ReturnType<typeof setTimeout> | null;
  logsScrolled?: Set<number>;
  /** How many times the detail was painted: the tree under <PrDetail> is keyed by it. */
  paint: number;
};

export type DetailData = PrRepoData;

export type TabState = PrTabState;

export type DetailCtx = {
  project: Project;
  state: TabState;
  repoPath: string;
  /** The row's element, when the context was made from the page (prdContext). */
  item?: HTMLElement | null;
  pr: DetailPr;
  data: DetailData;
  d: DetailState;
  /** The row's `.pr-detail`, when the context was made from the page. */
  detail?: HTMLElement | null;
};

export type MenuItem = Record<string, unknown>;

export const PR_DETAIL_TABS: [string, string][] = [
  ['conversation', 'Conversation'],
  ['commits', 'Commits'],
  ['checks', 'Checks'],
  ['files', 'Files changed'],
];

export const PR_DETAIL_TAB_KEY = 'pullRequests.detailTab';

export const PR_DETAIL_STALE_MS = 60_000;

export const PR_CHECKS_POLL_MS = 15_000;

export const PR_REACTIONS: [string, string][] = [
  ['THUMBS_UP', '👍'],
  ['THUMBS_DOWN', '👎'],
  ['LAUGH', '😄'],
  ['HOORAY', '🎉'],
  ['CONFUSED', '😕'],
  ['HEART', '❤️'],
  ['ROCKET', '🚀'],
  ['EYES', '👀'],
];

export const PR_HIDE_REASONS: [string, string][] = [
  ['OUTDATED', 'Outdated'],
  ['RESOLVED', 'Resolved'],
  ['DUPLICATE', 'Duplicate'],
  ['OFF_TOPIC', 'Off-topic'],
  ['SPAM', 'Spam'],
  ['ABUSE', 'Abuse'],
];

export function prDetailTab(): string {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(PR_DETAIL_TAB_KEY);
  } catch {
    /* no storage */
  }
  return stored !== null && PR_DETAIL_TABS.some(([key]) => key === stored) ? stored : 'conversation';
}

export function setPrDetailTab(tab: string): void {
  try {
    localStorage.setItem(PR_DETAIL_TAB_KEY, tab);
  } catch {
    /* no storage */
  }
}

/** What one open pull request keeps: the tab shown, each tab's data, what is open in it, the editors open. */
export function prdState(data: { detail?: Map<number, DetailState>; drafts?: Map<string, string> }, pr: { number: number }): DetailState {
  if (!data.detail) data.detail = new Map();
  if (!data.drafts) data.drafts = new Map();
  let d = data.detail.get(pr.number);
  if (!d) {
    d = {
      tab: prDetailTab(),
      conversation: null, // { loading } | { pr, items, threads, hasNextPage, endCursor, loadedAt } | { error }
      commits: null, // { list, totalCount, truncated } …
      checks: null, // { list, summary, rollup } …
      viewed: null, // { map } …
      openCommits: new Set(),
      commitFiles: new Map(), // oid → { loading } | { files, truncated } | { error }
      commitOpen: new Map(), // oid → Set of file paths shown open
      commitFolders: new Map(),
      logs: new Map(), // job id → { loading } | { text, truncated } | { error }
      openLogs: new Set(),
      openThreads: new Set(), // resolved threads shown open
      shownHidden: new Set(), // hidden comments shown anyway
      editors: new Set(), // keys of the editors open (the description, a comment, a thread's reply)
      busy: new Set(), // what is being changed right now (a reaction, a resolve…)
      pending: false,
      pollTimer: null,
      paint: 0,
    };
    data.detail.set(pr.number, d);
  }
  return d;
}

/** The pull request as the list has it now, by number (the list may have been read again). */
export function prFindPr(data: { open?: { items?: Pr[] } | null; page?: { items?: Pr[] } | null }, number: number): Pr | null {
  for (const pr of [...(data.open?.items || []), ...(data.page?.items || [])]) if (pr.number === number) return pr;
  return null;
}

/** True while the focus is in a text field inside `el`: the moment not to paint it again. */
export function prTypingIn(el: Element | null | undefined): boolean {
  if (!el || typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active || !el.contains(active)) return false;
  return active.tagName === 'TEXTAREA' || (isInput(active) && /^(text|search|)$/i.test(active.type || ''));
}

/** "3m 12s", "45s", "1h 2m": how long a check ran. */
export function prdDuration(start: string | null | undefined, end: string | null | undefined): string {
  const a = Date.parse(start || '');
  const b = Date.parse(end || '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '';
  const s = Math.round((b - a) / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** A label's colours on the dark page: its own hue, lightened when it is dark. */
export function prdLabelStyle(color: string | null | undefined): string {
  const hex = color && /^[0-9a-f]{6}$/i.test(color) ? color : '8a8aa0';
  const channel = (at: number): number => parseInt(hex.slice(at, at + 2), 16);
  const r = channel(0);
  const g = channel(2);
  const b = channel(4);
  const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const mix = light < 0.55 ? 0.5 : 0.1;
  const text = [r, g, b].map((v) => Math.round(v + (255 - v) * mix));
  return `--label-bg:rgba(${r},${g},${b},0.18);--label-border:rgba(${r},${g},${b},0.45);--label-text:rgb(${text.join(',')})`;
}

export function prdStopPoll(d: Pick<DetailState, 'pollTimer'>): void {
  if (d.pollTimer) {
    clearTimeout(d.pollTimer);
    d.pollTimer = null;
  }
}

export type AnyEntry = ConversationEntry | CommitsEntryD | ChecksEntryD | ViewedEntry;

/** The conversation as main gave it, as the tab keeps it. */
function conversationShape({ pr, timeline, threads }: DetailAnswer): ConversationEntry {
  return { ...(pr ? { pr } : {}), items: timeline?.items || [], threads: threads || [], hasNextPage: !!timeline?.hasNextPage, endCursor: timeline?.endCursor || null };
}

/** The checks as main gave them. */
function checksShape({ checks, summary, rollup, headOid }: DetailAnswer): ChecksEntryD {
  return { list: checks || [], summary: summary || {}, rollup: rollup || null, headOid: headOid || '' };
}

export function prdShape(what: LoadKind, result: DetailAnswer): AnyEntry {
  if (what === 'conversation') return conversationShape(result);
  if (what === 'commits') return { list: result.commits || [], totalCount: result.totalCount || 0, truncated: !!result.truncated };
  if (what === 'checks') return checksShape(result);
  return { map: result.viewed || {} };
}

export function prdCommentType(message: PrMessage): string {
  if (message.kind === 'review') return 'review';
  if (message.kind === 'review-comment') return 'review-comment';
  return 'issue';
}

/** The branches Change base offers: the default first, never the head or the current base. */
export function prBaseChoices(result: { branches?: string[]; defaultBranch?: string }, pr: { head?: string; base?: string }): string[] {
  const names = (result.branches || []).filter((name) => name !== pr.head && name !== pr.base);
  const def = result.defaultBranch;
  if (def && names.includes(def)) return [def, ...names.filter((n) => n !== def)];
  return names;
}

/** The set `key` has in `sets`, made when it has none. */
export function setIn(sets: Map<string, Set<string>>, key: string): Set<string> {
  const kept = sets.get(key) ?? new Set<string>();
  sets.set(key, kept);
  return kept;
}
