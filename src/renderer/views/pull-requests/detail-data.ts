// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading what an open pull request's tabs show, painting it again, and the
// changes made to it. detail.tsx gives them out.
import { flushSync } from 'react-dom';
import { PR_CHECKS_POLL_MS, PR_DETAIL_STALE_MS, prFindPr, prTypingIn, prdShape, prdState, prdStopPoll, type AnyEntry, type DetailCtx, type DetailData, type DetailPr, type DetailState, type LoadKind, type TabState } from './detail-model';
import { prApi, type Answer, type DetailAnswer } from './pr-api';
import { host } from './tab-host';
import { prDetails, prFilesKey, prIsShown, prItemSelectorFor, prRemoteOpts, prRepoState, prSelectedRepo, prShownRepos, type Pr, type Project } from './tab-model';
import { prPaintList } from './tab-paint';
import { prLoad, prLoadFiles } from './tab-reading';

const repoData = (project: Project, state: TabState, repoPath: string): DetailData => prRepoState(project.id, state, repoPath);

/** The context of the open pull request whose row is `item`. */
export function prdContext(project: Project, state: TabState, repoPath: string, { item, pr }: { item: HTMLElement; pr: DetailPr }): DetailCtx {
  const data = repoData(project, state, repoPath);
  const d = prdState(data, pr);
  return { project, state, repoPath, item, pr, data, d, detail: item.querySelector<HTMLElement>('.pr-detail') };
}

/** What <PrDetail> of one pull request listens to: the paint counter, and the pull request a refresh painted it with. */
type Store = { listeners: Set<() => void>; pr: Pr | null; seen: Pr | null };

const stores = new WeakMap<DetailState, Store>();

export function storeOf(d: DetailState): Store {
  let store = stores.get(d);
  if (!store) {
    store = { listeners: new Set(), pr: null, seen: null };
    stores.set(d, store);
  }
  return store;
}

/** > 0 while a component's layout effect runs: React paints what it changed when the effect is done, flushing here would be too early. */
let inEffect = 0;

export function inLayoutEffect(fn: () => void): void {
  inEffect++;
  try {
    fn();
  } finally {
    inEffect--;
  }
}

/** Paint the detail of `d` again: a new paint, before returning (the callers read the page right after). */
function bump(d: DetailState): void {
  d.paint += 1;
  const store = storeOf(d);
  if (!store.listeners.size) return;
  const notify = (): void => {
    for (const listener of [...store.listeners]) listener();
  };
  if (inEffect) notify();
  else flushSync(notify);
}

/** The `.pr-detail` of a pull request where it is on the page now, if it is. */
function detailElement(ctx: DetailCtx): HTMLElement | null {
  const item = host()
    .activeBody(ctx.project)
    ?.querySelector(prItemSelectorFor(ctx.state, ctx.repoPath, ctx.pr.number));
  return item?.querySelector<HTMLElement>('.pr-detail') ?? null;
}

/**
 * Paint the open pull request again (the tabs and the tab shown), unless the
 * focus is in one of its fields: the repaint then waits (prFlushPending).
 */
export function prdRepaint(ctx: DetailCtx, pr: DetailPr = ctx.pr): void {
  const { d } = ctx;
  if (prTypingIn(ctx.detail ?? detailElement(ctx))) {
    d.pending = true;
    return;
  }
  d.pending = false;
  prdStopPoll(d);
  storeOf(d).pr = pr;
  bump(d);
  prdAfterPaint({ ...ctx, pr });
}

/** Read what the tab shown needs. */
function ensureShown(ctx: DetailCtx): void {
  const { project, state, repoPath, pr, data, d } = ctx;
  if (d.tab === 'files') {
    if (!data.files.get(prFilesKey(pr))) void prLoadFiles(project, state, repoPath, pr);
    prdEnsure(ctx, 'viewed');
  } else if (d.tab === 'commits') prdEnsure(ctx, 'commits');
  else if (d.tab === 'checks') prdEnsure(ctx, 'checks');
  else prdEnsure(ctx, 'conversation');
}

/** While something runs, the checks are read again every 15 seconds, as long as this tab is shown. */
function watchChecks(ctx: DetailCtx): void {
  const { project, pr, data, d } = ctx;
  if (d.tab !== 'checks' || !d.checks?.list?.some((c) => c.bucket === 'pending')) return;
  d.pollTimer = setTimeout(() => {
    d.pollTimer = null;
    if (d.tab === 'checks' && data.expanded.has(pr.number) && host().activeBody(project)) void prdLoad(ctx, 'checks', { quiet: true });
  }, PR_CHECKS_POLL_MS);
}

/**
 * What the legacy paint did once the tabs were drawn: read what the tab shown
 * and the counts need (in that order: a read that paints again reads the
 * conversation before the tab's own answer is asked for), and watch the
 * checks while something runs. A read is asked once: what is loading or fresh
 * is left alone, so this is safe to call again.
 */
export function prdAfterPaint(ctx: DetailCtx): void {
  const { d } = ctx;
  prdStopPoll(d);
  ensureShown(ctx);
  // The counts of Conversation and Commits come with the conversation: it is read whichever tab is shown.
  if (d.tab !== 'conversation' && !d.conversation) void prdLoad(ctx, 'conversation');
  watchChecks(ctx);
}

/** Paint the pull request again where it is now on the page, if it is still open there. */
export function prdRefresh(ctx: DetailCtx): void {
  const { project, state, repoPath, data, pr } = ctx;
  if (state.repos.get(repoPath) !== data || !prIsShown(state, repoPath) || !data.expanded.has(pr.number)) return;
  const body = host().activeBody(project);
  const item = body?.querySelector<HTMLElement>(prItemSelectorFor(state, repoPath, pr.number));
  if (item) prdRepaint({ ...ctx, item, detail: item.querySelector<HTMLElement>('.pr-detail') }, prFindPr(data, pr.number) || pr);
}

/** Paint the open pull requests of a repository that waited for the focus to leave a field. */
function flushRows(project: Project, state: TabState, repoPath: string, body: HTMLElement): void {
  const data = repoData(project, state, repoPath);
  for (const [number, d] of prDetails(data) || []) {
    if (!d.pending) continue;
    const item = body.querySelector<HTMLElement>(prItemSelectorFor(state, repoPath, number));
    const pr = prFindPr(data, number);
    if (!item || !pr || prTypingIn(item.querySelector('.pr-detail'))) continue;
    // The row's <PrDetail> (the tab renders it) paints again.
    prdRepaint(prdContext(project, state, repoPath, { item, pr }), pr);
  }
}

/** After the focus left a field: paint what waited for it. */
export function prFlushPending(project: Project, state: TabState): void {
  const body = host().activeBody(project);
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
  for (const shown of prShownRepos(state)) flushRows(project, state, shown.path, body);
}

export const PR_LOADERS: Record<LoadKind, string> = {
  conversation: 'getPullRequestConversation',
  commits: 'getPullRequestCommits',
  checks: 'getPullRequestChecks',
  viewed: 'getPullRequestViewed',
};

const slots = (d: DetailState): Record<LoadKind, AnyEntry | null> => d;

/** What main answered about a tab: kept, or why it could not be read. */
function loadAnswered(ctx: DetailCtx, what: LoadKind, keep: AnyEntry | null, result: DetailAnswer): void {
  const d = slots(ctx.d);
  const failed = result.error || 'GitHub could not be read.';
  if (result.ok) d[what] = { ...prdShape(what, result), loadedAt: Date.now() };
  else if (keep) {
    d[what] = { ...keep, loading: false, loadedAt: Date.now() };
    host().setNotice(ctx.project, ctx.state, { kind: 'error', text: failed });
  } else d[what] = { error: failed, loadedAt: Date.now() };
}

/** What stays on screen while a tab is read again quietly. */
const keptWhile = (previous: AnyEntry | null, quiet: boolean): AnyEntry | null => (quiet && previous && !previous.error ? previous : null);

/**
 * Read one tab's data. Quietly, what was there stays on screen while it is
 * read again, and stays if the reading fails (the failure goes to the notice).
 */
export async function prdLoad(ctx: DetailCtx, what: LoadKind, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
  const d = slots(ctx.d);
  const previous = d[what];
  if (previous?.loading) return;
  const keep = keptWhile(previous, quiet);
  const entry: AnyEntry = { ...(keep || {}), loading: true };
  d[what] = entry;
  if (!keep) prdRefresh(ctx);
  const result = await api(PR_LOADERS[what], ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { number: ctx.pr.number }));
  if (d[what] !== entry || ctx.state.repos.get(ctx.repoPath) !== ctx.data) return;
  loadAnswered(ctx, what, keep, result);
  prdRefresh(ctx);
}

/** A tab's data: read when never read, read again quietly when older than a minute. */
export function prdEnsure(ctx: DetailCtx, what: LoadKind): void {
  const entry = slots(ctx.d)[what];
  if (!entry) {
    void prdLoad(ctx, what);
    return;
  }
  if (!entry.loading && Date.now() - (entry.loadedAt || 0) > PR_DETAIL_STALE_MS) void prdLoad(ctx, what, { quiet: true });
}

/** After a change: the list again (titles, badges, counts) and the tabs it touched. */
export function prdAfterChange(ctx: DetailCtx, { tabs = ['conversation'], list = true, notice = '' }: { tabs?: LoadKind[]; list?: boolean; notice?: string } = {}): void {
  if (notice) host().setNotice(ctx.project, ctx.state, { kind: 'ok', text: notice });
  for (const what of tabs) if (slots(ctx.d)[what]) void prdLoad(ctx, what, { quiet: true });
  if (list) void prLoad(ctx.project, ctx.state, ctx.repoPath, { quiet: true });
}

/** What GitHub said of a change it made, if anything. */
export const said = ({ message }: DetailAnswer): string => message || '';

/** One change through pull-request-edits.js: { ok, message } or { error }. */
export function prdEdit(ctx: DetailCtx, params: Record<string, unknown>): Promise<DetailAnswer> {
  return api('editPullRequest', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, params));
}

export function api<A extends Answer = DetailAnswer>(name: string, ...args: unknown[]): Promise<A> {
  return prApi<A>(name, ...args);
}
