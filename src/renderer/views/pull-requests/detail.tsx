// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An open pull request in the Pull Requests view,
// as GitHub's page of it: four tabs (Conversation, Commits, Checks, Files
// changed), the conversation with its sidebar (reviewers, assignees, labels),
// the editors of every message, reviews, the commits and their files, the
// checks with their logs and re-runs. tab.ts draws the list and its rows; this
// module draws what is under an open row (<PrDetail>) and the dialogs of
// Change base, Hide and Review changes.
//
// <PrDetail> is a live React tree: the components of conversation.tsx,
// commits-checks.tsx, files.tsx and pr-editor.tsx, given their handlers
// through PrdLive and the Commits, Checks and Files `live` props. The legacy
// view painted the whole detail again at every change (new nodes: typed text
// reset, <details> closed): here a repaint bumps the paint counter kept in the
// pull request's detail state (prdState) and the tree under <PrDetail> is
// keyed by it, so it is new at each paint and nothing else is.
//
// Page globals (PICONS, showContextMenu, gitDiffLines, openActionsRun) are read
// at call time. Every read and every change goes through window.api
// (pull-request-detail.js and pull-request-edits.js in the main process,
// through gh). Each tab reads its data when it is first shown and keeps it per
// pull request; a change reads again what it touched. GitHub's HTML passes
// through prSafeHtml (markdown.ts), and is set in one place per component
// (dangerouslySetInnerHTML), as the legacy view set it with innerHTML.
//
// While the focus is in a field of an open pull request (a comment being
// written, the title), the view does not paint that pull request again: the
// repaint waits until the focus leaves (prFlushPending), and the drafts of
// every editor live in the repository's state, so a repaint puts them back.
import { useLayoutEffect, useSyncExternalStore } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { gitDiffLines } from '../git-workspace/workspace';
import { pageDeps } from './page-deps';
import { pageHas } from './page-has';
import { FormDialog } from '../../ui/FormDialog';
import { Checks, Commits } from './commits-checks';
import type { Check, ChecksSummary, Commit, Icons, JobLog } from './commits-checks-helpers';
import { PrDepsProvider, PrdConversation, PrdLiveProvider, PrdTabs, prdEditorKey } from './conversation';
import type { PrConversation, PrDeps, PrdLive, PrHead, PrMessage, PrThread, PrTimelineItem } from './conversation';
import { PrFiles } from './files';
import { prEscape, prLinkClick, prQuoteText, prSafeHtml } from './markdown';
import type { PrEditorPreviewResult, PrEditorProps } from './pr-editor';
import { PrChangeBaseBody, PrDeleteBody, PrReviewBody, openPrOverlay } from './detail-dialogs';
import type { BranchesResult, PrOverlayHandle, ReviewForm } from './detail-dialogs';
import { PaintStamp } from './paint-stamp';
import { prMarkInHtml } from './search';
import { closeOpenSidePicker, openPrSidePicker } from './side-picker';
import type { PickItem } from './side-picker';
import type { Answer, FilesEntry, PrFile, PrRepoData, PrTabState, Pr, Project } from './tab';
import {
  prActiveBody, prApi, prAttr, prConfirmDialog, prFileView, prFilesKey, prIsShown, prItemSelectorFor, prLoad, prLoadFiles, prPaintList, prReadTextDiff,
  prRelative, prRemoteOpts, prRepaint, prRepoState, prSearchOf, prSelectedRepo, prSetNotice, prShownRepos,
} from './tab';

// --- What the view keeps and is given ---

type ApiResult = Answer & { message?: string };

/** A pull request as the list has it. */
export type DetailPr = Pr;

/** The conversation's head (the pull request as the conversation reads it). */
type Head = PrHead & { title?: string; headOid?: string; mine?: boolean; pendingReviewId?: string | null };

type Loaded = { loading?: boolean; error?: string; loadedAt?: number };
export type ConversationEntry = Loaded & Omit<PrConversation, 'pr'> & { pr?: Head; items?: PrTimelineItem[]; threads?: PrThread[]; endCursor?: string | null };
export type CommitsEntryD = Loaded & { list?: Commit[]; totalCount?: number; truncated?: boolean };
export type ChecksEntryD = Loaded & { list?: Check[]; summary?: ChecksSummary; rollup?: string | null; headOid?: string };
export type ViewedEntry = Loaded & { map?: Record<string, string> };

type LoadKind = 'conversation' | 'commits' | 'checks' | 'viewed';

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

type DetailData = PrRepoData;
type TabState = PrTabState;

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

type MenuItem = Record<string, unknown>;

export const PR_DETAIL_TABS: [string, string][] = [['conversation', 'Conversation'], ['commits', 'Commits'], ['checks', 'Checks'], ['files', 'Files changed']];
export const PR_DETAIL_TAB_KEY = 'pullRequests.detailTab';
export const PR_DETAIL_STALE_MS = 60_000;
export const PR_CHECKS_POLL_MS = 15_000;
export const PR_REACTIONS: [string, string][] = [
  ['THUMBS_UP', '👍'], ['THUMBS_DOWN', '👎'], ['LAUGH', '😄'], ['HOORAY', '🎉'],
  ['CONFUSED', '😕'], ['HEART', '❤️'], ['ROCKET', '🚀'], ['EYES', '👀'],
];
export const PR_HIDE_REASONS: [string, string][] = [['OUTDATED', 'Outdated'], ['RESOLVED', 'Resolved'], ['DUPLICATE', 'Duplicate'], ['OFF_TOPIC', 'Off-topic'], ['SPAM', 'Spam'], ['ABUSE', 'Abuse']];
// --- What lives outside this folder (page-deps.ts), at call time ---

type IconSet = Record<string, ((size?: number) => string) | undefined>;

/** The page's icons (PICONS). */
function icons(): IconSet {
  return (pageDeps.PICONS() as IconSet | undefined) ?? {};
}

function icon(name: string, size: number): string {
  return icons()[name]?.(size) ?? '';
}

function showMenu(items: MenuItem[], opts: { anchor: Element | null }): void {
  pageDeps.showContextMenu(items, opts);
}

/** What the components take from the page: the icons, GitHub's HTML made safe, the diff lines, the relative time. */
export function prdDeps(): PrDeps {
  return {
    icons: icons(),
    safeHtml: (html, fallback) => prSafeHtml(html, fallback),
    diffLinesHtml: pageHas.gitDiffLines ? (text, filename) => gitDiffLines(text, { filename }) : undefined,
    relative: (iso, now) => prRelative(iso, now),
  };
}

async function api(name: string, ...args: unknown[]): Promise<ApiResult> {
  return (await prApi(name, ...args)) as ApiResult;
}

const repoData = (project: Project, state: TabState, repoPath: string): DetailData => prRepoState(project.id, state, repoPath);

// --- State ---

export function prDetailTab(): string {
  let stored: string | null = null;
  try { stored = localStorage.getItem(PR_DETAIL_TAB_KEY); } catch { /* no storage */ }
  return PR_DETAIL_TABS.some(([key]) => key === stored) ? (stored as string) : 'conversation';
}

export function setPrDetailTab(tab: string): void {
  try { localStorage.setItem(PR_DETAIL_TAB_KEY, tab); } catch { /* no storage */ }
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
      commits: null,      // { list, totalCount, truncated } …
      checks: null,       // { list, summary, rollup } …
      viewed: null,       // { map } …
      openCommits: new Set(),
      commitFiles: new Map(),  // oid → { loading } | { files, truncated } | { error }
      commitOpen: new Map(),   // oid → Set of file paths shown open
      commitFolders: new Map(),
      logs: new Map(),         // job id → { loading } | { text, truncated } | { error }
      openLogs: new Set(),
      openThreads: new Set(),  // resolved threads shown open
      shownHidden: new Set(),  // hidden comments shown anyway
      editors: new Set(),      // keys of the editors open (the description, a comment, a thread's reply)
      busy: new Set(),         // what is being changed right now (a reaction, a resolve…)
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
  const active = document.activeElement as HTMLInputElement | null;
  if (!active || !el.contains(active)) return false;
  return active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && /^(text|search|)$/i.test(active.type || ''));
}

// --- Small pieces ---

/**
 * An avatar as markup, for the menus the page fills with HTML (the People
 * filter of tab.ts). The detail itself draws <PrdAvatar>.
 */
export function prdAvatarHtml(login: string | null | undefined, url: string | null | undefined, size = 20): string {
  const safe = typeof url === 'string' && /^https:\/\//i.test(url) ? url : null;
  if (safe) {
    const sized = `${safe}${safe.includes('?') ? '&' : '?'}s=${size * 2}`;
    return `<img class="pr-avatar" src="${prAttr(sized)}" width="${size}" height="${size}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
  }
  return `<span class="pr-avatar pr-avatar--none" style="width:${size}px;height:${size}px" aria-hidden="true">${prEscape(String(login || '?').slice(0, 1).toUpperCase())}</span>`;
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
  const hex = /^[0-9a-f]{6}$/i.test(color || '') ? (color as string) : '8a8aa0';
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const mix = light < 0.55 ? 0.5 : 0.1;
  const text = [r, g, b].map(v => Math.round(v + (255 - v) * mix));
  return `--label-bg:rgba(${r},${g},${b},0.18);--label-border:rgba(${r},${g},${b},0.45);--label-text:rgb(${text.join(',')})`;
}

// --- Reading and painting again ---

export function prdContext(project: Project, state: TabState, repoPath: string, item: HTMLElement, pr: DetailPr): DetailCtx {
  const data = repoData(project, state, repoPath);
  const d = prdState(data, pr);
  return { project, state, repoPath, item, pr, data, d, detail: item.querySelector<HTMLElement>('.pr-detail') };
}

/** What <PrDetail> of one pull request listens to: the paint counter, and the pull request a refresh painted it with. */
type Store = { listeners: Set<() => void>; pr: Pr | null; seen: Pr | null };
const stores = new WeakMap<DetailState, Store>();

function storeOf(d: DetailState): Store {
  let store = stores.get(d);
  if (!store) { store = { listeners: new Set(), pr: null, seen: null }; stores.set(d, store); }
  return store;
}

/** > 0 while a component's layout effect runs: React paints what it changed when the effect is done, flushing here would be too early. */
let inEffect = 0;

function inLayoutEffect(fn: () => void): void {
  inEffect++;
  try { fn(); } finally { inEffect--; }
}

/** Paint the detail of `d` again: a new paint, before returning (the callers read the page right after). */
function bump(d: DetailState): void {
  d.paint += 1;
  const store = storeOf(d);
  if (!store.listeners.size) return;
  const notify = (): void => { for (const listener of [...store.listeners]) listener(); };
  if (inEffect) notify();
  else flushSync(notify);
}

/** The `.pr-detail` of a pull request where it is on the page now, if it is. */
function detailElement(ctx: DetailCtx): HTMLElement | null {
  const item = prActiveBody(ctx.project)?.querySelector(prItemSelectorFor(ctx.state, ctx.repoPath, ctx.pr.number));
  return item?.querySelector<HTMLElement>('.pr-detail') ?? null;
}

/**
 * Paint the open pull request again (the tabs and the tab shown), unless the
 * focus is in one of its fields: the repaint then waits (prFlushPending).
 */
export function prdRepaint(ctx: DetailCtx, pr: DetailPr = ctx.pr): void {
  const { d } = ctx;
  if (prTypingIn(ctx.detail ?? detailElement(ctx))) { d.pending = true; return; }
  d.pending = false;
  prdStopPoll(d);
  storeOf(d).pr = pr;
  bump(d);
  prdAfterPaint({ ...ctx, pr });
}

/**
 * What the legacy paint did once the tabs were drawn: read what the tab shown
 * and the counts need (in that order: a read that paints again reads the
 * conversation before the tab's own answer is asked for), and watch the
 * checks while something runs. A read is asked once: what is loading or fresh
 * is left alone, so this is safe to call again.
 */
export function prdAfterPaint(ctx: DetailCtx): void {
  const { project, state, repoPath, pr, data, d } = ctx;
  prdStopPoll(d);
  if (d.tab === 'files') {
    if (!data.files.get(prFilesKey(pr))) void prLoadFiles(project, state, repoPath, pr);
    prdEnsure(ctx, 'viewed');
  } else if (d.tab === 'commits') prdEnsure(ctx, 'commits');
  else if (d.tab === 'checks') prdEnsure(ctx, 'checks');
  else prdEnsure(ctx, 'conversation');
  // The counts of Conversation and Commits come with the conversation: it is read whichever tab is shown.
  if (d.tab !== 'conversation' && !d.conversation) void prdLoad(ctx, 'conversation');
  // While something runs, the checks are read again every 15 seconds, as long as this tab is shown.
  if (d.tab === 'checks' && d.checks?.list?.some(c => c.bucket === 'pending')) {
    d.pollTimer = setTimeout(() => {
      d.pollTimer = null;
      if (d.tab === 'checks' && data.expanded.has(pr.number) && prActiveBody(project)) void prdLoad(ctx, 'checks', { quiet: true });
    }, PR_CHECKS_POLL_MS);
  }
}

/** Paint the pull request again where it is now on the page, if it is still open there. */
export function prdRefresh(ctx: DetailCtx): void {
  const { project, state, repoPath, data, pr } = ctx;
  if (state.repos.get(repoPath) !== data || !prIsShown(state, repoPath) || !data.expanded.has(pr.number)) return;
  const body = prActiveBody(project);
  const item = body?.querySelector<HTMLElement>(prItemSelectorFor(state, repoPath, pr.number));
  if (item) prdRepaint({ ...ctx, item, detail: item.querySelector<HTMLElement>('.pr-detail') }, prFindPr(data, pr.number) || pr);
}

/** After the focus left a field: paint what waited for it. */
export function prFlushPending(project: Project, state: TabState): void {
  const body = prActiveBody(project);
  const repo = prSelectedRepo(state);
  if (!body || !repo) return;
  const list = body.querySelector('#pr-list');
  // The repaint of the list waits on the primary repository's data, whatever else is shown.
  const primary = repoData(project, state, repo.path);
  if (primary.listPending && !prTypingIn(list)) {
    primary.listPending = false;
    prPaintList(project, state, body);
    return;
  }
  for (const shown of prShownRepos(state)) {
    const data = repoData(project, state, shown.path);
    for (const [number, d] of data.detail || []) {
      if (!d.pending) continue;
      const item = body.querySelector<HTMLElement>(prItemSelectorFor(state, shown.path, number));
      const pr = prFindPr(data, number);
      if (!item || !pr || prTypingIn(item.querySelector('.pr-detail'))) continue;
      // The row's <PrDetail> (the tab renders it) paints again.
      prdRepaint(prdContext(project, state, shown.path, item, pr), pr);
    }
  }
}

export const PR_LOADERS: Record<LoadKind, string> = {
  conversation: 'getPullRequestConversation',
  commits: 'getPullRequestCommits',
  checks: 'getPullRequestChecks',
  viewed: 'getPullRequestViewed',
};

type AnyEntry = ConversationEntry | CommitsEntryD | ChecksEntryD | ViewedEntry;

export function prdShape(what: LoadKind, result: ApiResult): AnyEntry {
  const r = result as ApiResult & {
    pr?: Head; timeline?: { items?: PrTimelineItem[]; hasNextPage?: boolean; endCursor?: string | null }; threads?: PrThread[];
    commits?: Commit[]; totalCount?: number; truncated?: boolean; checks?: Check[]; summary?: ChecksSummary; rollup?: string | null;
    headOid?: string; viewed?: Record<string, string>;
  };
  if (what === 'conversation') {
    return { pr: r.pr, items: r.timeline?.items || [], threads: r.threads || [], hasNextPage: !!r.timeline?.hasNextPage, endCursor: r.timeline?.endCursor || null };
  }
  if (what === 'commits') return { list: r.commits || [], totalCount: r.totalCount || 0, truncated: !!r.truncated };
  if (what === 'checks') return { list: r.checks || [], summary: r.summary || {}, rollup: r.rollup || null, headOid: r.headOid || '' };
  return { map: r.viewed || {} };
}

const slots = (d: DetailState): Record<LoadKind, AnyEntry | null> => d as unknown as Record<LoadKind, AnyEntry | null>;

/**
 * Read one tab's data. Quietly, what was there stays on screen while it is
 * read again, and stays if the reading fails (the failure goes to the notice).
 */
export async function prdLoad(ctx: DetailCtx, what: LoadKind, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
  const d = slots(ctx.d);
  const previous = d[what];
  if (previous?.loading) return;
  const keep = quiet && previous && !previous.error ? previous : null;
  const entry: AnyEntry = { ...(keep || {}), loading: true };
  d[what] = entry;
  if (!keep) prdRefresh(ctx);
  const result = await api(PR_LOADERS[what], ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { number: ctx.pr.number }));
  if (d[what] !== entry || ctx.state.repos.get(ctx.repoPath) !== ctx.data) return;
  if (result?.ok) d[what] = { ...prdShape(what, result), loadedAt: Date.now() };
  else if (keep) {
    d[what] = { ...keep, loading: false, loadedAt: Date.now() };
    prSetNotice(ctx.project, ctx.state, { kind: 'error', text: result?.error || 'GitHub could not be read.' });
  } else d[what] = { error: result?.error || 'GitHub could not be read.', loadedAt: Date.now() };
  prdRefresh(ctx);
}

/** A tab's data: read when never read, read again quietly when older than a minute. */
export function prdEnsure(ctx: DetailCtx, what: LoadKind): void {
  const entry = slots(ctx.d)[what];
  if (!entry) { void prdLoad(ctx, what); return; }
  if (!entry.loading && Date.now() - (entry.loadedAt || 0) > PR_DETAIL_STALE_MS) void prdLoad(ctx, what, { quiet: true });
}

/** After a change: the list again (titles, badges, counts) and the tabs it touched. */
export function prdAfterChange(ctx: DetailCtx, { tabs = ['conversation'], list = true, notice = '' }: { tabs?: LoadKind[]; list?: boolean; notice?: string } = {}): void {
  if (notice) prSetNotice(ctx.project, ctx.state, { kind: 'ok', text: notice });
  for (const what of tabs) if (slots(ctx.d)[what]) void prdLoad(ctx, what, { quiet: true });
  if (list) prLoad(ctx.project, ctx.state, ctx.repoPath, { quiet: true });
}

/** One change through pull-request-edits.js: { ok, message } or { error }. */
export function prdEdit(ctx: DetailCtx, params: Record<string, unknown>): Promise<ApiResult> {
  return api('editPullRequest', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, params));
}

// --- Conversation: the handlers ---

/** Focus an editor once painted (after a repaint opened it). */
export function prdFocusEditor(ctx: DetailCtx, key: string): void {
  const body = prActiveBody(ctx.project);
  const item = body?.querySelector(prItemSelectorFor(ctx.state, ctx.repoPath, ctx.pr.number));
  const input = item ? [...item.querySelectorAll<HTMLElement>('.pr-editor')].find(e => e.dataset.editor === key)?.querySelector('textarea') : null;
  if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
}

export function prdCloseEditor(ctx: DetailCtx, key: string): void {
  ctx.d.editors.delete(key);
  ctx.data.drafts.delete(key);
}

const blurActive = (): void => { (document.activeElement as HTMLElement | null)?.blur?.(); };

/**
 * What an editor of the conversation is given besides its markup: the drafts
 * (a repaint puts the text back), the preview through GitHub, what its buttons
 * do. `key` names it: `composer:<number>`, `reply:<thread>`, or the edit of
 * `message` (the description, a comment, a review, a review comment).
 */
export function prdEditorProps(ctx: DetailCtx, key: string, message?: PrMessage): Partial<PrEditorProps> {
  const { d, data, pr } = ctx;
  const head = (d.conversation?.pr ?? {}) as Head;
  const preview = (text: string): Promise<PrEditorPreviewResult> => api('renderPullRequestMarkdown', ctx.project.id, ctx.repoPath, prRemoteOpts(data, { text })) as Promise<PrEditorPreviewResult>;
  const onCancel = (): void => { prdCloseEditor(ctx, key); blurActive(); prdRefresh(ctx); };
  if (key.startsWith('composer:')) {
    return {
      drafts: data.drafts, preview,
      onAction: async (act, text, ui) => {
        if (act === 'comment') {
          if (!text.trim()) { ui.setError('Write a comment first.'); return; }
          const result = await prdEdit(ctx, { kind: 'comment', pullRequestId: head.id, body: text });
          if (!result?.ok) { ui.setError(result?.error || 'GitHub did not take the comment.'); return; }
          data.drafts.delete(key);
          ui.clear();
          blurActive();
          prdAfterChange(ctx, { tabs: ['conversation'] });
          return;
        }
        // Close or reopen, with the comment first when there is one.
        const action = act === 'close' ? 'close' : 'reopen';
        if (!text.trim() && action === 'close') { prConfirmDialog(ctx.project, ctx.state, ctx.repoPath, pr, 'close'); return; }
        if (text.trim()) {
          const comment = await prdEdit(ctx, { kind: 'comment', pullRequestId: head.id, body: text });
          if (!comment?.ok) { ui.setError(comment?.error || 'GitHub did not take the comment.'); return; }
          data.drafts.delete(key);
        }
        const result = await api('runPullRequestAction', ctx.project.id, ctx.repoPath, prRemoteOpts(data, { number: pr.number, action }));
        if (!result?.ok) { ui.setError(result?.error || 'GitHub did not do it.'); return; }
        blurActive();
        prdAfterChange(ctx, { tabs: ['conversation'], notice: result.message });
      },
    };
  }
  if (key.startsWith('reply:')) {
    const threadId = key.slice('reply:'.length);
    return {
      drafts: data.drafts, preview, onCancel, focus: false,
      onAction: async (_act, text, ui) => {
        if (!text.trim()) { ui.setError('Write a reply first.'); return; }
        const result = await prdEdit(ctx, { kind: 'thread-reply', threadId, body: text });
        if (!result?.ok) { ui.setError(result?.error || 'GitHub did not take the reply.'); return; }
        prdCloseEditor(ctx, key);
        blurActive();
        prdAfterChange(ctx, { tabs: ['conversation'] });
      },
    };
  }
  // An edit of the description, a comment, a review or a review comment.
  if (!message) return {};
  return {
    drafts: data.drafts, preview, onCancel,
    onAction: async (_act, text, ui) => {
      const params = message.kind === 'description'
        ? { kind: 'body', pullRequestId: head.id, body: text }
        : { kind: 'comment-edit', type: prdCommentType(message), id: message.id, body: text };
      const result = await prdEdit(ctx, params);
      if (!result?.ok) { ui.setError(result?.error || 'GitHub did not take the change.'); return; }
      prdCloseEditor(ctx, key);
      blurActive();
      prdAfterChange(ctx, { tabs: ['conversation'], list: false });
    },
  };
}

export function prdCommentType(message: PrMessage): string {
  if (message.kind === 'review') return 'review';
  if (message.kind === 'review-comment') return 'review-comment';
  return 'issue';
}

/** The "…" of a message: Copy link, Quote reply, Edit, Hide or Unhide, Delete, Open on GitHub. */
export function prdMessageMenuItems(ctx: DetailCtx, message: PrMessage): MenuItem[] {
  const { d, data, pr } = ctx;
  const items: MenuItem[] = [];
  const url = message.kind === 'description' ? ((d.conversation?.pr as Head | undefined)?.url || pr.url) : message.url;
  if (url) {
    items.push({ label: 'Copy link', icon: icon('link', 13), onClick: () => window.api?.writeClipboard?.(url) });
  }
  items.push({
    label: 'Quote reply', icon: icon('messages', 13),
    onClick: () => {
      const thread = message.kind === 'review-comment' ? (d.conversation?.threads || []).find(t => t.comments.some(c => c.id === message.id)) : null;
      const key = thread && thread.can.reply ? `reply:${thread.id}` : `composer:${pr.number}`;
      const before = data.drafts.get(key) || '';
      data.drafts.set(key, `${before}${before && !before.endsWith('\n') ? '\n\n' : ''}${prQuoteText(message.body)}`);
      if (thread) d.editors.add(key);
      prdRefresh(ctx);
      prdFocusEditor(ctx, key);
    },
  });
  if (message.can?.update) {
    items.push({
      label: message.kind === 'description' ? 'Edit description' : 'Edit', icon: icon('pencil', 13),
      onClick: () => {
        const key = prdEditorKey(message);
        d.editors.add(key);
        if (!data.drafts.has(key)) data.drafts.set(key, message.body || '');
        prdRefresh(ctx);
        prdFocusEditor(ctx, key);
      },
    });
  }
  if (message.can?.minimize && message.id && message.kind !== 'description' && message.kind !== 'review') {
    if (message.minimized) items.push({ label: 'Unhide', icon: icon('messages', 13), onClick: () => prdSimpleChange(ctx, { kind: 'comment-unhide', id: message.id }) });
    else {
      items.push({
        label: 'Hide', icon: icon('messages', 13),
        submenu: PR_HIDE_REASONS.map(([reason, label]) => ({ label, onClick: () => prdSimpleChange(ctx, { kind: 'comment-hide', id: message.id, reason }) })),
      });
    }
  }
  if (url) items.push({ label: 'Open on GitHub', icon: icon('globe', 13), onClick: () => window.api?.openExternal?.(url) });
  if (message.can?.delete && message.id && (message.kind === 'comment' || message.kind === 'review-comment')) {
    items.push({ sep: true });
    items.push({ label: 'Delete…', icon: icon('trash', 13), danger: true, onClick: () => prdDeleteDialog(ctx, message) });
  }
  return items;
}

/** A change from a button (resolve, update branch, unhide): an error goes to the notice. True once GitHub did it. */
export async function prdSimpleChange(ctx: DetailCtx, params: Record<string, unknown>, { tabs = ['conversation'], list = false }: { tabs?: LoadKind[]; list?: boolean } = {}): Promise<boolean> {
  const result = await prdEdit(ctx, params);
  if (!result?.ok) {
    prSetNotice(ctx.project, ctx.state, { kind: 'error', text: result?.error || 'GitHub did not do it.' });
    return false;
  }
  prdAfterChange(ctx, { tabs, list, notice: result.message || '' });
  return true;
}

/** A reaction on or off, shown at once and taken back if GitHub refuses. */
export async function prdToggleReaction(ctx: DetailCtx, message: PrMessage, content: string): Promise<void> {
  const key = `react:${message.id}:${content}`;
  if (ctx.d.busy.has(key) || !message.can?.react) return;
  ctx.d.busy.add(key);
  const reactions = message.reactions || (message.reactions = []);
  const existing = reactions.find(r => r.content === content);
  const mine = !!existing?.mine;
  const before = reactions.map(r => ({ ...r }));
  if (existing && mine) {
    existing.mine = false;
    existing.count -= 1;
    if (existing.count <= 0) reactions.splice(reactions.indexOf(existing), 1);
  } else if (existing) {
    existing.mine = true;
    existing.count += 1;
  } else reactions.push({ content, count: 1, mine: true });
  prdRefresh(ctx);
  const result = await prdEdit(ctx, { kind: mine ? 'unreact' : 'react', subjectId: message.id, content });
  ctx.d.busy.delete(key);
  if (!result?.ok) {
    message.reactions = before;
    prSetNotice(ctx.project, ctx.state, { kind: 'error', text: result?.error || 'GitHub did not take the reaction.' });
    prdRefresh(ctx);
  }
}

export async function prdLoadMoreTimeline(ctx: DetailCtx): Promise<void> {
  const conv = ctx.d.conversation;
  if (!conv || conv.loadingMore || !conv.hasNextPage) return;
  conv.loadingMore = true;
  prdRefresh(ctx);
  const result = await api('getPullRequestConversation', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { number: ctx.pr.number, after: conv.endCursor }));
  if (ctx.d.conversation !== conv) return;
  conv.loadingMore = false;
  if (result?.ok) {
    const timeline = result.timeline as { items?: PrTimelineItem[]; hasNextPage?: boolean; endCursor?: string | null } | undefined;
    conv.items = [...(conv.items || []), ...(timeline?.items || [])];
    conv.hasNextPage = !!timeline?.hasNextPage;
    conv.endCursor = timeline?.endCursor || null;
  } else prSetNotice(ctx.project, ctx.state, { kind: 'error', text: result?.error || 'GitHub could not be read.' });
  prdRefresh(ctx);
}

// --- Dialogs ---

export function prdDeleteDialog(ctx: DetailCtx, message: PrMessage): PrOverlayHandle {
  return openPrOverlay(close => (
    <FormDialog
      title="Delete comment"
      primaryLabel="Delete"
      primaryDanger
      focusSelector=".gg-dialog-cancel"
      onCancel={close}
      onSubmit={async () => {
        const result = await prdEdit(ctx, { kind: 'comment-delete', type: prdCommentType(message), id: message.id });
        if (!result?.ok) throw new Error(result?.error || 'GitHub did not delete it.');
        close();
        prdAfterChange(ctx, { tabs: ['conversation'], notice: result.message });
      }}
    >
      <PrDeleteBody author={message.author} />
    </FormDialog>
  ));
}

export function prdReviewDialog(ctx: DetailCtx): PrOverlayHandle {
  const head = ctx.d.conversation?.pr;
  const pr = ctx.pr;
  const mine = head ? head.mine : !!pr.viewerDidAuthor;
  const form: ReviewForm = { body: '', event: 'COMMENT' };
  return openPrOverlay(close => (
    <FormDialog
      title={`Review #${pr.number}`}
      primaryLabel="Submit review"
      focusSelector="#pr-review-body"
      onCancel={close}
      onSubmit={async () => {
        const pullRequestId = head?.id || pr.id;
        if (!pullRequestId) throw new Error('Read the conversation first: open the Conversation tab.');
        const params: Record<string, unknown> = { kind: 'review', pullRequestId, event: form.event };
        if (form.body.trim()) params.body = form.body;
        if (head?.pendingReviewId) params.pendingReviewId = head.pendingReviewId;
        const result = await prdEdit(ctx, params);
        if (!result?.ok) throw new Error(result?.error || 'GitHub did not take the review.');
        close();
        prdAfterChange(ctx, { tabs: ['conversation'], notice: result.message });
      }}
    >
      <PrReviewBody mine={!!mine} form={form} />
    </FormDialog>
  ));
}

/** Change base…: the repository's branches, searched as one types, the current base and the head left out. */
export function prChangeBaseDialog(project: Project, state: TabState, repoPath: string, pr: DetailPr): void {
  const data = repoData(project, state, repoPath);
  let chosen: string | null = null;
  state.dialogOpen = true;
  openPrOverlay(close => (
    <FormDialog
      title="Change base branch"
      className="pr-dialog"
      primaryLabel="Change base"
      focusSelector="#pr-base-search"
      onCancel={() => { close(); state.dialogOpen = false; }}
      onSubmit={async () => {
        if (!chosen) throw new Error('Choose a branch.');
        const result = await api('editPullRequest', project.id, repoPath, prRemoteOpts(data, { kind: 'base', pullRequestId: pr.id, base: chosen }));
        if (!result?.ok) throw new Error(result?.error || 'GitHub did not change the base.');
        close();
        state.dialogOpen = false;
        prSetNotice(project, state, { kind: 'ok', text: result.message as string });
        // New files and commits: what was read for the old base is dropped.
        for (const key of [...data.files.keys()]) if (key.startsWith(`${pr.number}@`)) data.files.delete(key);
        data.detail?.delete(pr.number);
        prLoad(project, state, repoPath, { quiet: true });
      }}
    >
      <PrChangeBaseBody
        pr={pr}
        choices={prBaseChoices}
        read={async query => await api('getPullRequestBranches', project.id, repoPath, prRemoteOpts(data, { query })) as BranchesResult}
        onChoose={(name) => { chosen = name; }}
      />
    </FormDialog>
  ));
}

/** The branches Change base offers: the default first, never the head or the current base. */
export function prBaseChoices(result: { branches?: string[]; defaultBranch?: string }, pr: { head?: string; base?: string }): string[] {
  const names = (result.branches || []).filter(name => name !== pr.head && name !== pr.base);
  const def = result.defaultBranch;
  if (def && names.includes(def)) return [def, ...names.filter(n => n !== def)];
  return names;
}

// --- Sidebar pickers ---

/**
 * The popover of a sidebar section: a filter and a checkbox per label or
 * person, from the repository's own (gh). Closing it saves what changed, as
 * GitHub's sidebar does.
 */
export function prdOpenSidePicker(ctx: DetailCtx, side: string, button: HTMLElement): void {
  // A click on a gear while the popover is open closes it.
  if (closeOpenSidePicker()) return;
  const head = ctx.d.conversation?.pr;
  if (!head) return;
  const kind = side === 'labels' ? 'labels' : 'users';
  const labels = (head.labels || []) as PickItem[];
  const assignees = (head.assignees || []) as PickItem[];
  const reviewers = (head.reviewers || []) as PickItem[];
  const current = new Map<string, PickItem>(side === 'labels'
    ? labels.map(l => [l.id as string, l])
    : side === 'assignees' ? assignees.map(a => [a.id as string, a]) : reviewers.filter(r => r.kind !== 'team').map(r => [r.login as string, r]));
  openPrSidePicker({
    side, anchor: button, current, author: head.author,
    read: async (query) => await api('getPullRequestCandidates', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { kind, query: query || null })) as Answer & { items?: PickItem[] },
    onClose: async (chosen) => {
      const add = [...chosen].filter(k => !current.has(k));
      const remove = [...current.keys()].filter(k => !chosen.has(k));
      if (!add.length && !remove.length) return;
      let params: Record<string, unknown>;
      if (side === 'reviewers') {
        params = { kind: 'reviewers', pullRequestId: head?.id, users: [...chosen], teams: reviewers.filter(r => r.kind === 'team' && r.state === 'REQUESTED').map(r => r.login) };
      } else params = { kind: side, pullRequestId: head?.id, add, remove };
      const result = await prdEdit(ctx, params);
      if (!result?.ok) { prSetNotice(ctx.project, ctx.state, { kind: 'error', text: result?.error || 'GitHub did not take the change.' }); return; }
      prdAfterChange(ctx, { tabs: ['conversation'], list: side === 'reviewers', notice: result.message });
    },
  });
}

// --- Commits ---

export async function prdLoadCommitFiles(ctx: DetailCtx, oid: string): Promise<void> {
  const { d } = ctx;
  if (d.commitFiles.get(oid)?.loading) return;
  const entry: FilesEntry = { loading: true };
  d.commitFiles.set(oid, entry);
  const result = await api('getPullRequestCommitFiles', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { sha: oid }));
  if (d.commitFiles.get(oid) !== entry) return;
  d.commitFiles.set(oid, result?.ok ? { files: (result.files as PrFile[] | undefined) || [], truncated: !!result.truncated } : { error: result?.error || 'The commit\'s files could not be read.' });
  prdRefresh(ctx);
}

// --- Checks ---

export function prdStopPoll(d: Pick<DetailState, 'pollTimer'>): void {
  if (d.pollTimer) { clearTimeout(d.pollTimer); d.pollTimer = null; }
}

export async function prdLoadLog(ctx: DetailCtx, jobId: number): Promise<void> {
  const { d } = ctx;
  const entry: JobLog = { loading: true };
  d.logs.set(jobId, entry);
  const result = await api('getPullRequestJobLog', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { jobId }));
  if (d.logs.get(jobId) !== entry) return;
  d.logs.set(jobId, result?.ok ? { text: (result.text as string | undefined) || '', truncated: !!result.truncated } : { error: result?.error || 'The log could not be read.' });
  prdRefresh(ctx);
}

/** A re-run through GitHub. True once it was taken (the button then stays disabled until the checks are painted again). */
export async function prdRerun(ctx: DetailCtx, params: Record<string, unknown>): Promise<boolean> {
  const result = await prdEdit(ctx, params);
  if (!result?.ok) {
    prSetNotice(ctx.project, ctx.state, { kind: 'error', text: result?.error || 'GitHub did not start it again.' });
    return false;
  }
  prSetNotice(ctx.project, ctx.state, { kind: 'ok', text: result.message as string });
  // GitHub takes a moment to queue the jobs again.
  setTimeout(() => { void prdLoad(ctx, 'checks', { quiet: true }); }, 3000);
  return true;
}

// --- Viewed files (Files changed) ---

/** Mark a file viewed or not: shown at once, taken back if GitHub refuses. A viewed file's diff closes. */
export async function prdToggleViewed(ctx: DetailCtx, file: Pick<PrFile, 'path'>, viewed: boolean, openPaths?: Set<string> | null): Promise<void> {
  const { d, pr } = ctx;
  const map = d.viewed?.map || {};
  if (!d.viewed?.map) d.viewed = { map, loadedAt: Date.now() };
  const before = map[file.path];
  if (viewed) { map[file.path] = 'VIEWED'; openPaths?.delete(file.path); } else delete map[file.path];
  prdRefresh(ctx);
  const result = await prdEdit(ctx, { kind: viewed ? 'viewed' : 'unviewed', pullRequestId: pr.id, path: file.path });
  if (!result?.ok) {
    if (before) map[file.path] = before; else delete map[file.path];
    prSetNotice(ctx.project, ctx.state, { kind: 'error', text: result?.error || 'GitHub did not take it.' });
    prdRefresh(ctx);
  }
}

// --- The tree ---

export type PrDetailProps = { project: Project; state: TabState; repoPath: string; pr: DetailPr; /** What the row was painted as: a new one is a new paint of what is under it too. */ stamp?: string | number };

/**
 * What is under an open row: the four tabs and the tab shown. A new paint (the
 * counter in the pull request's detail state, or the row's) draws it again over
 * the same nodes; what keeps a state of its own starts over (<Fresh>).
 */
export function PrDetail({ project, state, repoPath, pr, stamp = 0 }: PrDetailProps): ReactElement {
  const data = repoData(project, state, repoPath);
  const d = prdState(data, pr);
  const store = storeOf(d);
  // A pull request given again (the list was read) replaces the one a refresh chose.
  if (store.seen !== pr) { store.seen = pr; store.pr = null; }
  const subscribe = (listener: () => void): (() => void) => {
    store.listeners.add(listener);
    return () => { store.listeners.delete(listener); };
  };
  const paint = useSyncExternalStore(subscribe, () => d.paint, () => d.paint);
  return <PrDetailBody stamp={`${stamp}.${paint}`} project={project} state={state} repoPath={repoPath} pr={store.pr ?? pr} />;
}

function PrDetailBody({ project, state, repoPath, pr, stamp = 0 }: PrDetailProps): ReactElement {
  const data = repoData(project, state, repoPath);
  const d = prdState(data, pr);
  const ctx: DetailCtx = { project, state, repoPath, pr, data, d };

  // Once the tabs are drawn: read what this tab needs, watch the checks.
  useLayoutEffect(() => {
    inLayoutEffect(() => prdAfterPaint(ctx));
    return () => prdStopPoll(d);
    // Once per paint.
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps

  // The list's search: its words marked in the description and every comment, in their HTML before it goes in the page.
  const deps = prdDeps();
  const search = prSearchOf(state) as Parameters<typeof prMarkInHtml>[1];
  const shownDeps = d.tab === 'conversation' && d.conversation?.pr && search?.terms.length
    ? { ...deps, safeHtml: (html: string | null | undefined, fallback: string | null | undefined) => prMarkInHtml(deps.safeHtml(html, fallback), search) }
    : deps;

  const repaint = (): void => prdRepaint(ctx);
  const live: PrdLive = {
    tab: (key) => {
      if (d.tab === key) return;
      d.tab = key;
      setPrDetailTab(d.tab);
      prdRepaint(ctx);
    },
    review: () => { prdReviewDialog(ctx); },
    retry: () => { void prdLoad(ctx, 'conversation'); },
    more: (message, anchor) => showMenu(prdMessageMenuItems(ctx, message), { anchor }),
    showHidden: (id) => { d.shownHidden.add(id); prdRefresh(ctx); },
    reactAdd: (message, anchor) => {
      showMenu(PR_REACTIONS.map(([content, emoji]) => {
        const mine = (message.reactions || []).some(r => r.content === content && r.mine);
        const name = content.charAt(0) + content.slice(1).toLowerCase().replace(/_/g, ' ');
        return { label: name, icon: `<span class="pr-menu-emoji">${emoji}</span>`, hint: mine ? 'yours' : '', onClick: () => prdToggleReaction(ctx, message, content) };
      }), { anchor });
    },
    react: (message, content) => { void prdToggleReaction(ctx, message, content); },
    threadToggle: (thread) => {
      if (d.openThreads.has(thread.id)) d.openThreads.delete(thread.id); else d.openThreads.add(thread.id);
      prdRefresh(ctx);
    },
    threadReply: (thread) => {
      d.editors.add(`reply:${thread.id}`);
      prdRefresh(ctx);
      prdFocusEditor(ctx, `reply:${thread.id}`);
    },
    change: (params, opts) => prdSimpleChange(ctx, params, opts?.tabs ? { tabs: opts.tabs as LoadKind[] } : {}),
    timelineMore: () => { void prdLoadMoreTimeline(ctx); },
    sideEdit: (side, anchor) => prdOpenSidePicker(ctx, side, anchor),
    editor: ({ key, message }) => prdEditorProps(ctx, key, message),
  };

  let content: ReactNode;
  if (d.tab === 'files') content = <FilesTab ctx={ctx} repaint={repaint} />;
  else if (d.tab === 'commits') content = <CommitsTab ctx={ctx} />;
  else if (d.tab === 'checks') content = <ChecksTab ctx={ctx} />;
  else content = <PrdConversation conv={d.conversation} pr={pr} d={d} drafts={data.drafts} />;

  return (
    <PaintStamp stamp={stamp}>
      <PrDepsProvider deps={shownDeps}>
        <PrdLiveProvider live={live}>
          <PrdTabs pr={pr} d={d} />
          <div className="pr-tab-body" role="tabpanel" onClick={d.tab === 'conversation' ? prLinkClick : undefined}>{content}</div>
        </PrdLiveProvider>
      </PrDepsProvider>
    </PaintStamp>
  );
}

/** The Files changed tab: the pull request's files, read once per head commit, with their Viewed boxes. */
function FilesTab({ ctx, repaint }: { ctx: DetailCtx; repaint: () => void }): ReactElement {
  const { project, state, repoPath, pr, data, d } = ctx;
  const key = prFilesKey(pr);
  const entry = data.files.get(key);
  if (!entry) return <PrFiles entry={{ loading: true }} />;
  if (!data.openFiles.has(key)) data.openFiles.set(key, new Set());
  if (!data.closedFolders.has(key)) data.closedFolders.set(key, new Set());
  const openPaths = data.openFiles.get(key) as Set<string>;
  const viewed = pr.id && d.viewed && !d.viewed.error && d.viewed.map ? d.viewed.map : null;
  return (
    <PrFiles
      entry={entry}
      open={openPaths}
      view={prFileView()}
      closedFolders={data.closedFolders.get(key) as Set<string>}
      viewed={viewed}
      search={prSearchOf(state)}
      live={{
        repaint,
        retry: () => { data.files.delete(key); repaint(); },
        onView: () => prRepaint(project, state, repoPath),
        onViewed: viewed ? (file, on) => { void prdToggleViewed(ctx, file, on, openPaths); } : undefined,
        loadDiff: file => prReadTextDiff(() => prApi('getPullRequestFileDiff', project.id, repoPath,
          prRemoteOpts(data, { number: pr.number, path: file.path, oldPath: file.oldPath || null, status: file.status }))),
      }}
    />
  );
}

function CommitsTab({ ctx }: { ctx: DetailCtx }): ReactElement {
  const { project, state, repoPath, data, d } = ctx;
  return (
    <Commits
      entry={d.commits}
      openCommits={d.openCommits}
      now={new Date()}
      icons={icons() as Icons}
      live={{
        retry: () => { void prdLoad(ctx, 'commits'); },
        toggle: (commit) => {
          if (d.openCommits.has(commit.oid)) d.openCommits.delete(commit.oid);
          else { d.openCommits.add(commit.oid); if (!d.commitFiles.has(commit.oid)) void prdLoadCommitFiles(ctx, commit.oid); }
          prdRefresh(ctx);
        },
        copySha: (commit) => { window.api?.writeClipboard?.(commit.oid); },
        web: (commit) => { window.api?.openExternal?.(commit.url); },
        files: (commit) => {
          if (!d.commitOpen.has(commit.oid)) d.commitOpen.set(commit.oid, new Set());
          if (!d.commitFolders.has(commit.oid)) d.commitFolders.set(commit.oid, new Set());
          return (
            <PrFiles
              entry={d.commitFiles.get(commit.oid) || { loading: true }}
              open={d.commitOpen.get(commit.oid) as Set<string>}
              view={prFileView()}
              closedFolders={d.commitFolders.get(commit.oid) as Set<string>}
              live={{
                repaint: () => prdRefresh(ctx),
                retry: () => { d.commitFiles.delete(commit.oid); void prdLoadCommitFiles(ctx, commit.oid); },
                onView: () => prRepaint(project, state, repoPath),
                loadDiff: file => prReadTextDiff(() => prApi('getPullRequestFileDiff', project.id, repoPath,
                  prRemoteOpts(data, { sha: commit.oid, path: file.path, oldPath: file.oldPath || null, status: file.status }))),
              }}
            />
          );
        },
      }}
    />
  );
}

function ChecksTab({ ctx }: { ctx: DetailCtx }): ReactElement {
  const { project, repoPath, d } = ctx;
  return (
    <Checks
      entry={d.checks}
      openLogs={d.openLogs}
      logs={d.logs}
      canOpenActions={pageHas.openActionsRun}
      icons={icons() as Icons}
      live={{
        retry: () => { void prdLoad(ctx, 'checks'); },
        details: (url) => { window.api?.openExternal?.(url); },
        // A GitHub Actions job opens in the Actions view, on its run's page (project-actions-view.js).
        actions: (runId, jobId) => {
          pageDeps.openActionsRun(project, { repoPath, runId: Number(runId), jobId: Number(jobId) || null });
        },
        log: (jobId) => {
          const job = Number(jobId);
          if (d.openLogs.has(job)) d.openLogs.delete(job);
          else { d.openLogs.add(job); if (!d.logs.has(job) || d.logs.get(job)?.error) void prdLoadLog(ctx, job); }
          prdRefresh(ctx);
        },
        rerun: params => prdRerun(ctx, params),
        // A log opens at its end, where a failure says why.
        scrollLog: (jobId, pre) => {
          const job = Number(jobId);
          if (d.logsScrolled?.has(job)) return;
          pre.scrollTop = pre.scrollHeight;
          (d.logsScrolled || (d.logsScrolled = new Set())).add(job);
        },
      }}
    />
  );
}
