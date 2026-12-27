// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Pull Requests view reads from GitHub (through main): the lists, the
// pages of closed and merged ones, the changed files and the texts the search
// looks through; and reading them again. tab.tsx gives them out.
import { present } from '../../../common/present';
import { repoPagePlan } from '../../../../shared/src/repo-selection';
import { PR_DEFAULT_FILTER, PR_NARROWED_PAGE_SIZE, PR_PAGE_SIZE, prPageStates } from './list-helpers';
import { prApi, type FilesAnswer, type ListAnswer, type PageAnswer, type TextsAnswer } from './pr-api';
import { prTextsStale } from './search';
import { host } from './tab-host';
import {
  PR_STALE_MS,
  PR_TEXTS_BATCH,
  PR_TEXTS_PARALLEL,
  prEmptyPage,
  prFilesKey,
  prIsShown,
  prItemSelectorFor,
  prMultiViewKey,
  prPeopleOf,
  prRemoteOpts,
  prRepoState,
  prSearchOf,
  prShownRepos,
  prViewKey,
  type FilesEntry,
  type Pr,
  type PrPage,
  type PrRepoData,
  type PrTabState,
  type PrTextsState,
  type PrView,
  type Project,
} from './tab-model';
import { prMergeRepoViews, prMultiEntries, prShownView } from './tab-views';
import { showWantedPr } from './wanted-pr';

// One sequence for every request this view makes, so an answer that arrives
// after a newer request (or after the remote or the filter changed) is dropped.
let prSeq = 0;

/** A repository of a project's tab: what a read is for. */
type At = { project: Project; state: PrTabState; repoPath: string };

/** The list could not be read: why, and what was there stays when it was read quietly. */
function listFailed({ project, state, repoPath }: At, data: PrRepoData, result: ListAnswer, quiet: boolean): void {
  data.error = result.error || 'The pull requests could not be read.';
  data.errorCode = result.code || null;
  if (!quiet || !data.open) data.open = null;
  host().repaint(project, state, repoPath);
  prShowWanted(project, state, repoPath, { error: data.error });
}

/** After the open list: the closed and merged pages, as many as were read. */
function readPages({ project, state, repoPath }: At, data: PrRepoData): void {
  const states = prPageStates(state.filter);
  if (!states.length) return;
  const key = states.join(',');
  const read = data.page.key === key ? data.page.items.length : 0;
  if (data.page.key !== key) data.page = prEmptyPage(key);
  void prLoadPage(project, state, repoPath, { refill: read });
}

function listRead(at: At, data: PrRepoData, result: ListAnswer & { ok: true }): void {
  const { project, state, repoPath } = at;
  if (!data.remote && result.remote) data.remote = result.remote;
  data.error = null;
  data.errorCode = null;
  data.open = { repo: result.repo, items: result.items || [], totalCount: result.totalCount || 0, truncated: !!result.truncated };
  data.loadedAt = Date.now();
  host().repaint(project, state, repoPath);
  prShowWanted(project, state, repoPath, true);
  readPages(at, data);
}

/** Read every open pull request again, or (`maxAge`) take a list the app has had for no longer; then the pages, as many as were read. */
export async function prLoad(project: Project, state: PrTabState, repoPath: string, { quiet = false, maxAge = 0 }: { quiet?: boolean; maxAge?: number } = {}): Promise<boolean> {
  const data = prRepoState(project.id, state, repoPath);
  const request = ++prSeq;
  data.request = request;
  data.loading = true;
  if (!quiet) host().repaint(project, state, repoPath);
  const result = await prApi<ListAnswer>('getPullRequests', project.id, repoPath, prRemoteOpts(data, maxAge ? { maxAge } : {}));
  if (state.repos.get(repoPath) !== data || data.request !== request) return false;
  data.loading = false;
  if (Array.isArray(result.remotes)) data.remotes = result.remotes;
  if (!result.ok) {
    listFailed({ project, state, repoPath }, data, result, quiet);
    return false;
  }
  listRead({ project, state, repoPath }, data, result);
  return true;
}

/** The page of `states` to read into, or null when there is no next one to read. */
function pageToRead(data: PrRepoData, states: readonly string[], more: boolean): PrPage | null {
  const key = states.join(',');
  if (data.page.key !== key) data.page = prEmptyPage(key);
  const page = data.page;
  return more && (!page.hasNextPage || !page.endCursor) ? null : page;
}

/** What a page is asked with: the first is as long as what was read before (`refill`). */
function pageOpts(state: PrTabState, data: PrRepoData, states: readonly string[], refill: number): Record<string, unknown> {
  const narrowed = prPeopleOf(state).length > 0 || prSearchOf(state).terms.length > 0;
  const size = narrowed ? PR_NARROWED_PAGE_SIZE : PR_PAGE_SIZE;
  const first = refill ? Math.min(100, Math.max(size, refill)) : size;
  return prRemoteOpts(data, { states, first });
}

function pageAnswered(page: PrPage, result: PageAnswer, more: boolean): void {
  page.loading = false;
  if (!result.ok) {
    page.error = result.error || 'The pull requests could not be read.';
    return;
  }
  page.items = more ? [...page.items, ...(result.items || [])] : result.items || [];
  page.totalCount = result.totalCount || 0;
  page.hasNextPage = !!result.hasNextPage;
  page.endCursor = result.endCursor || null;
  page.loaded = true;
}

/**
 * Closed and merged pull requests, a page at a time: the next page (`more`),
 * or the first again, as long as what was read before (`refill`).
 */
export async function prLoadPage(project: Project, state: PrTabState, repoPath: string, { more = false, refill = 0 }: { more?: boolean; refill?: number } = {}): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  const states = prPageStates(state.filter);
  if (!states.length) return;
  const page = pageToRead(data, states, more);
  if (!page) return;
  const request = ++prSeq;
  page.request = request;
  page.loading = true;
  page.error = null;
  host().repaint(project, state, repoPath);
  const opts = pageOpts(state, data, states, refill);
  if (more) opts.after = page.endCursor;
  const result = await prApi<PageAnswer>('getPullRequestsPage', project.id, repoPath, opts);
  if (state.repos.get(repoPath) !== data || data.page !== page || page.request !== request) return;
  pageAnswered(page, result, more);
  host().repaint(project, state, repoPath);
}

export async function prLoadFiles(project: Project, state: PrTabState, repoPath: string, pr: Pr): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  const key = prFilesKey(pr);
  if (data.files.get(key)?.loading) return;
  const entry: FilesEntry = { loading: true };
  data.files.set(key, entry);
  const result = await prApi<FilesAnswer>('getPullRequestFiles', project.id, repoPath, prRemoteOpts(data, { number: pr.number }));
  if (state.repos.get(repoPath) !== data || data.files.get(key) !== entry) return;
  if (result.ok) {
    data.files.set(key, { files: result.files || [], truncated: !!result.truncated });
  } else {
    data.files.set(key, { error: result.error || 'The changed files could not be read.' });
  }
  host().repaintDetail(project, state, repoPath, pr);
}

/**
 * The search needs the texts of the pull requests it looks through: those
 * never read, or changed on GitHub since, PR_TEXTS_BATCH a request, at most
 * PR_TEXTS_PARALLEL requests at once; each answer asks for the next ones.
 */
export function prSearchEnsure(project: Project, state: PrTabState, repoPath: string, view: PrView | null | undefined): void {
  if (!view || !view.search.terms.length) return;
  const data = prRepoState(project.id, state, repoPath);
  const texts = data.texts;
  const need = view.candidates.filter((pr) => !texts.pending.has(pr.number) && !texts.failed.has(pr.number) && prTextsStale(texts.map.get(pr.number), pr)).map((pr) => pr.number);
  while (texts.running < PR_TEXTS_PARALLEL && need.length) void prReadTexts(project, state, repoPath, need.splice(0, PR_TEXTS_BATCH));
}

/** The texts that came are kept; those GitHub did not give are not asked again until a retry. */
function noteTexts(texts: PrTextsState, numbers: readonly number[], result: TextsAnswer): void {
  if (!result.ok) {
    for (const n of numbers) texts.failed.add(n);
    texts.error = result.error || 'GitHub could not be read.';
    return;
  }
  const got = new Set<number>();
  for (const item of result.items || []) {
    texts.map.set(item.number, item);
    got.add(item.number);
  }
  const missing = numbers.filter((n) => !got.has(n));
  for (const n of missing) texts.failed.add(n);
  if (missing.length) texts.error = 'GitHub did not give them.';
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
  noteTexts(texts, numbers, result);
  prAfterTexts(project, state, repoPath);
}

/** After texts came: the rows again if what shows changed, else only the search's line; then the next ones. */
export function prAfterTexts(project: Project, state: PrTabState, repoPath: string): void {
  const body = host().activeBody(project);
  const ctl = host().controller(body);
  const list = body?.querySelector<HTMLElement>('#pr-list');
  if (!body || !ctl || !list || !prIsShown(state, repoPath)) return;
  if (prShownRepos(state).length > 1) {
    prAfterTextsMulti(project, state, body, list);
    return;
  }
  const data = prRepoState(project.id, state, repoPath);
  const view = prShownView(data, state);
  if (prViewKey(view) !== data.viewKey) {
    host().paintList(project, state, body);
    return;
  }
  const line = list.querySelector('#pr-search-status');
  if (line) {
    ctl.statusSnap = { view, parts: [{ texts: data.texts, candidates: view.candidates }] };
    ctl.paint('status');
  } else if (view.search.terms.length) {
    host().paintList(project, state, body);
    return;
  }
  prSearchEnsure(project, state, repoPath, view);
}

/** After texts came, with several repositories: the same as for one, over the merged list. */
export function prAfterTextsMulti(project: Project, state: PrTabState, body: HTMLElement, list: HTMLElement): void {
  const ctl = host().controller(body);
  if (!ctl) return;
  const entries = prMultiEntries(project, state);
  const merged = prMergeRepoViews(entries, state);
  if (prMultiViewKey(merged) !== state.multiViewKey) {
    host().paintList(project, state, body);
    return;
  }
  const line = list.querySelector('#pr-search-status');
  if (line) {
    const read = entries.filter((entry) => entry.data.open);
    ctl.statusSnap = { view: merged, parts: read.map((entry) => ({ texts: entry.data.texts, candidates: present(merged.views.get(entry.path), 'view').candidates })) };
    ctl.paint('status');
  } else if (merged.search.terms.length) {
    host().paintList(project, state, body);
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
    host().setNotice(project, state, { kind: 'busy', text: 'Reading pull requests…' });
    // The search tries again the pull requests it could not read.
    const texts = prRepoState(project.id, state, repoPath).texts;
    texts.failed.clear();
    texts.error = null;
    prStaleDetails(prRepoState(project.id, state, repoPath));
  }
  const ok = await prLoad(project, state, repoPath, { quiet: true, maxAge });
  if (notice && state.notice?.kind === 'busy') {
    const data = prRepoState(project.id, state, repoPath);
    host().setNotice(project, state, ok || !data.error ? null : { kind: 'error', text: data.error });
  }
}

/** Refresh: every repository shown is read again (the one alone as prRefresh does). */
export async function prRefreshShown(project: Project, state: PrTabState, { notice = false }: { notice?: boolean } = {}): Promise<void> {
  const shown = prShownRepos(state);
  if (shown.length === 1) return prRefresh(project, state, present(shown[0], 'repository').path, { notice });
  if (notice) {
    host().setNotice(project, state, { kind: 'busy', text: 'Reading pull requests…' });
    for (const repo of shown) {
      const data = prRepoState(project.id, state, repo.path);
      data.texts.failed.clear();
      data.texts.error = null;
      prStaleDetails(data);
    }
  }
  await Promise.all(shown.map((repo) => prLoad(project, state, repo.path, { quiet: true })));
  if (notice && state.notice?.kind === 'busy') {
    const failed = shown.map((repo) => prRepoState(project.id, state, repo.path)).find((data) => data.error);
    host().setNotice(project, state, failed ? { kind: 'error', text: present(failed.error, 'error') } : null);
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
  const body = host().activeBody(project);
  const data = prRepoState(project.id, state, repoPath);
  return showWantedPr(
    project.id,
    repoPath,
    wasRead,
    body && prIsShown(state, repoPath)
      ? {
          open: data.open,
          show: (number) => {
            data.expanded.add(number);
            const isListed = prShownView(data, state).items.some((pr) => pr.number === number);
            if (!isListed) Object.assign(state, { search: '', people: [], filter: [...PR_DEFAULT_FILTER], notice: { kind: 'ok', text: `The search and the filters were cleared to show #${number}.` } });
            (isListed ? host().paintList : host().paint)(project, state, body);
            body.querySelector(prItemSelectorFor(state, repoPath, number))?.scrollIntoView({ block: 'start' });
          },
          say: (text) => {
            host().setNotice(project, state, { kind: 'error', text });
            body.querySelector('.wt-notice')?.scrollIntoView({ block: 'center' });
          },
        }
      : null,
  );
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
