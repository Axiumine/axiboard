// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tab.tsx, how the pull requests are read (no page drawn): the list and its pages, the files, the
// texts the search needs, Refresh, what is read again on show, and the repositories of a project.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  PR_STALE_MS, prEnsureLoaded, prLoad, prLoadFiles, prLoadMorePages, prLoadPage, prLoadRepositories, prReadTextDiff, prReadTexts,
  prRefresh, prRefreshShown, prRepoData, prRepoPaths, prRepoState, prSameSet, prSearchEnsure, prSetNotice, prSetRemote, prShownView,
  prTabState, prTextDiffQueue, prSavedRemote,
} from './tab';
import type { Pr, PrTabState, Project } from './tab';
import { pageDeps, pageHas } from './page-deps';
import { HEAD_OID, REPO_A, REPO_B, installApi, installSeams, listAnswer, pageAnswer, pr, settle } from '../../../../testing/pull-requests-tab-coverage-kit';
import type { Api, Seams } from '../../../../testing/pull-requests-tab-coverage-kit';
import { partly, unchecked } from '../../../../testing/stand-in';
import { callsOf } from '../../../../testing/must';

let n = 0;
let seams: Seams | null = null;

/** A project with its repositories already read, and its state. */
function setup(repos: string[] = [REPO_A], answers: Record<string, unknown> = {}): { project: Project; state: PrTabState; api: Api } {
  n += 1;
  const project: Project = { id: `tab-b-${n}`, root: repos.at(0) ?? '', folders: repos.map(path => ({ path })) };
  const api = installApi(answers);
  seams = installSeams(project, repos);
  const state = prTabState(project.id);
  state.repositories = repos.map(path => ({ path }));
  state.selectedRepo = repos.at(0) ?? null;
  state.selectedRepos = [...repos];
  return { project, state, api };
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  seams?.restore();
  seams = null;
  vi.restoreAllMocks();
  delete (unchecked<{ api?: unknown }>(window)).api;
});

describe('reading every open pull request', () => {
  test('the list comes with its repository and remotes; the first answer names the remote; the pages follow as the filter asks', async () => {
    const { project, state, api } = setup([REPO_A], {
      getPullRequests: () => Promise.resolve(listAnswer([pr(7)], { remote: 'upstream', totalCount: 9, truncated: true })),
      getPullRequestsPage: () => Promise.resolve(pageAnswer([pr(3, { state: 'CLOSED' })], { hasNextPage: true, endCursor: 'C1', totalCount: 4 })),
    });
    state.filter = ['open', 'closed'];
    const data = prRepoState(project.id, state, REPO_A);
    data.page = { ...data.page, key: 'CLOSED', items: [pr(1, { state: 'CLOSED' }), pr(2, { state: 'CLOSED' })] };
    expect(await prLoad(project, state, REPO_A)).toBe(true);
    expect(data.remote).toBe('upstream');
    expect(data.remotes).toEqual([{ name: 'origin', slug: 'acme/widgets' }]);
    expect(data.open).toMatchObject({ totalCount: 9, truncated: true });
    expect(data.loading).toBe(false);
    expect(data.loadedAt).toBeGreaterThan(0);
    await settle();
    expect(api.getPullRequestsPage).toHaveBeenCalledWith(project.id, REPO_A, { remote: 'upstream', states: ['CLOSED'], first: 10 });
    expect(data.page).toMatchObject({ key: 'CLOSED', loaded: true, hasNextPage: true, endCursor: 'C1', totalCount: 4 });
    expect(data.page.items.map(item => item.number)).toEqual([3]);
  });

  test('a list read again keeps the remote asked for, takes the pages as far as they were read, and starts over when the filter changed', async () => {
    const { project, state, api } = setup([REPO_A], {
      getPullRequests: () => Promise.resolve({ ok: true, repo: {}, remote: 'other' }),
      getPullRequestsPage: () => Promise.resolve({ ok: true }),
    });
    state.filter = ['merged'];
    const data = prRepoState(project.id, state, REPO_A);
    data.remote = 'origin';
    data.page = { ...data.page, key: 'MERGED', items: Array.from({ length: 30 }, (_, i) => pr(100 + i, { state: 'MERGED' })) };
    await prLoad(project, state, REPO_A);
    expect(data.remote).toBe('origin');
    expect(data.open).toMatchObject({ items: [], totalCount: 0, truncated: false });
    await settle();
    expect(api.getPullRequestsPage).toHaveBeenLastCalledWith(project.id, REPO_A, { remote: 'origin', states: ['MERGED'], first: 30 });
    expect(data.page).toMatchObject({ items: [], totalCount: 0, hasNextPage: false, endCursor: null, loaded: true });
    state.filter = ['closed'];
    await prLoad(project, state, REPO_A, { quiet: true });
    expect(data.page.key).toBe('CLOSED');
  });

  test('a refusal says why; a quiet one keeps what was read, a loud one does not; a newer request makes the answer void', async () => {
    const answers: unknown[] = [{ ok: false, error: 'gh is not signed in', code: 'gh-auth' }, { ok: false }, { ok: false }];
    const { project, state } = setup([REPO_A], { getPullRequests: () => Promise.resolve(answers.shift()) });
    const data = prRepoState(project.id, state, REPO_A);
    data.open = { repo: {}, items: [pr(7)], totalCount: 1, truncated: false };
    expect(await prLoad(project, state, REPO_A, { quiet: true })).toBe(false);
    expect(data).toMatchObject({ error: 'gh is not signed in', errorCode: 'gh-auth', loading: false });
    expect(data.open).toMatchObject({ items: [{ number: 7 }] });
    expect(await prLoad(project, state, REPO_A)).toBe(false);
    expect(data).toMatchObject({ error: 'The pull requests could not be read.', errorCode: null, open: null });
    data.open = { repo: {}, items: [pr(7)], totalCount: 1, truncated: false };
    expect(await prLoad(project, state, REPO_A, { quiet: true })).toBe(false);
    expect(data.open).not.toBeNull();
    const slow: { resolve(value: unknown): void }[] = [];
    window.api = partly<typeof window.api>({ getPullRequests: () => new Promise((resolve) => { slow.push({ resolve }); }) });
    const first = prLoad(project, state, REPO_A);
    const second = prLoad(project, state, REPO_A);
    slow.at(0)?.resolve(listAnswer([pr(1)]));
    slow.at(1)?.resolve(listAnswer([pr(2)]));
    expect([await first, await second]).toEqual([false, true]);
    expect(data.open).toMatchObject({ items: [{ number: 2 }] });
    const third = prLoad(project, state, REPO_B);
    state.repos.set(REPO_B, prRepoData());
    slow.at(2)?.resolve(listAnswer([pr(3)]));
    expect(await third).toBe(false);
  });
});

describe('closed and merged pull requests, a page at a time', () => {
  test('nothing is read when the filter has no closed or merged; Load more waits for a next page', async () => {
    const { project, state, api } = setup([REPO_A], { getPullRequestsPage: () => Promise.resolve(pageAnswer([pr(3)])) });
    await prLoadPage(project, state, REPO_A);
    expect(api.getPullRequestsPage).not.toHaveBeenCalled();
    state.filter = ['closed'];
    await prLoadPage(project, state, REPO_A, { more: true });
    expect(api.getPullRequestsPage).not.toHaveBeenCalled();
    const data = prRepoState(project.id, state, REPO_A);
    data.page = { ...prRepoData().page, key: 'CLOSED', hasNextPage: true, endCursor: null };
    await prLoadPage(project, state, REPO_A, { more: true });
    expect(api.getPullRequestsPage).not.toHaveBeenCalled();
  });

  test('the next page follows the cursor and adds its items; with People or a search a page is bigger', async () => {
    const { project, state, api } = setup([REPO_A], {
      getPullRequestsPage: (_p: string, _r: string, opts: { after?: string }) => Promise.resolve(opts.after
        ? pageAnswer([pr(2, { state: 'CLOSED' })], { hasNextPage: false })
        : pageAnswer([pr(3, { state: 'CLOSED' })], { hasNextPage: true, endCursor: 'C1' })),
    });
    state.filter = ['closed'];
    await prLoadPage(project, state, REPO_A);
    await prLoadPage(project, state, REPO_A, { more: true });
    const data = prRepoState(project.id, state, REPO_A);
    expect(data.page.items.map(item => item.number)).toEqual([3, 2]);
    expect(data.page).toMatchObject({ hasNextPage: false, endCursor: null, loading: false, error: null });
    expect(callsOf(api.getPullRequestsPage).map((call: unknown[]) => call.at(2))).toEqual([{ states: ['CLOSED'], first: 10 }, { states: ['CLOSED'], first: 10, after: 'C1' }]);
    state.people = ['dev-one'];
    await prLoadPage(project, state, REPO_A);
    expect(api.getPullRequestsPage).toHaveBeenLastCalledWith(project.id, REPO_A, { states: ['CLOSED'], first: 100 });
    state.people = [];
    state.search = 'widget';
    await prLoadPage(project, state, REPO_A, { refill: 500 });
    expect(api.getPullRequestsPage).toHaveBeenLastCalledWith(project.id, REPO_A, { states: ['CLOSED'], first: 100 });
    state.search = '';
    await prLoadPage(project, state, REPO_A, { refill: 4 });
    expect(api.getPullRequestsPage).toHaveBeenLastCalledWith(project.id, REPO_A, { states: ['CLOSED'], first: 10 });
  });

  test('a refused page keeps its error, an answer without a reason has a default one, and a page that is not the current one is dropped', async () => {
    const answers: unknown[] = [{ ok: false, error: 'rate limited' }, { ok: false }];
    const { project, state } = setup([REPO_A], { getPullRequestsPage: () => Promise.resolve(answers.shift()) });
    state.filter = ['merged'];
    await prLoadPage(project, state, REPO_A);
    const data = prRepoState(project.id, state, REPO_A);
    expect(data.page).toMatchObject({ error: 'rate limited', loaded: false, loading: false });
    await prLoadPage(project, state, REPO_A);
    expect(data.page.error).toBe('The pull requests could not be read.');
    const slow: ((value: unknown) => void)[] = [];
    window.api = partly<typeof window.api>({ getPullRequestsPage: () => new Promise((resolve) => { slow.push(resolve); }) });
    const stale = prLoadPage(project, state, REPO_A);
    state.filter = ['closed'];
    const current = prLoadPage(project, state, REPO_A);
    slow.at(0)?.(pageAnswer([pr(9)]));
    slow.at(1)?.(pageAnswer([pr(8, { state: 'CLOSED' })]));
    await Promise.all([stale, current]);
    expect(data.page.items.map(item => item.number)).toEqual([8]);
    const gone = prLoadPage(project, state, REPO_A);
    state.repos.set(REPO_A, prRepoData());
    slow.at(2)?.(pageAnswer([pr(1)]));
    await gone;
    expect(prRepoState(project.id, state, REPO_A).page.items).toEqual([]);
  });

  test('Load more over several repositories asks the next page of those that hold less than a page', async () => {
    const REPO_C = '/work/demo-c';
    const { project, state, api } = setup([REPO_A, REPO_B, REPO_C], { getPullRequestsPage: () => Promise.resolve(pageAnswer([])) });
    state.filter = ['closed'];
    const closed = (number: number, createdAt: string): Pr => pr(number, { state: 'CLOSED', createdAt });
    const seed = (path: string, items: Pr[], next: string | null): void => {
      const data = prRepoState(project.id, state, path);
      data.open = { repo: {}, items: [], totalCount: 0, truncated: false };
      data.page = { ...prRepoData().page, key: 'CLOSED', loaded: true, hasNextPage: !!next, endCursor: next, items };
    };
    const reseed = (): void => {
      seed(REPO_A, Array.from({ length: 12 }, (_, i) => closed(50 + i, `2025-12-${String(20 - i).padStart(2, '0')}T00:00:00Z`)), 'A1');
      seed(REPO_B, [closed(1, '2026-01-10T00:00:00Z')], 'B1');
      seed(REPO_C, [], null);
    };
    reseed();
    expect(prLoadMorePages(project, state)).toEqual([REPO_B]);
    await settle();
    expect(api.getPullRequestsPage).toHaveBeenCalledTimes(1);
    expect(api.getPullRequestsPage).toHaveBeenCalledWith(project.id, REPO_B, { states: ['CLOSED'], first: 10, after: 'B1' });
    reseed();
    state.people = ['dev-one'];
    expect(prLoadMorePages(project, state)).toEqual([REPO_A, REPO_B]);
    await settle();
    expect(api.getPullRequestsPage).toHaveBeenLastCalledWith(project.id, REPO_B, { states: ['CLOSED'], first: 100, after: 'B1' });
  });
});

describe('the files of a pull request', () => {
  test('the files come once; a read in progress is not asked twice; a refusal and a gone repository are handled', async () => {
    const answers: unknown[] = [{ ok: true, files: [{ path: 'a.ts' }], truncated: true }, { ok: true }, { ok: false, error: 'too big' }, { ok: false }];
    const { project, state, api } = setup([REPO_A], { getPullRequestFiles: () => Promise.resolve(answers.shift()) });
    const data = prRepoState(project.id, state, REPO_A);
    const one = pr(7);
    await prLoadFiles(project, state, REPO_A, one);
    expect(data.files.get(`7@${one.headOid}`)).toEqual({ files: [{ path: 'a.ts' }], truncated: true });
    await prLoadFiles(project, state, REPO_A, one);
    expect(data.files.get(`7@${one.headOid}`)).toEqual({ files: [], truncated: false });
    await prLoadFiles(project, state, REPO_A, one);
    expect(data.files.get(`7@${one.headOid}`)).toEqual({ error: 'too big' });
    await prLoadFiles(project, state, REPO_A, one);
    expect(data.files.get(`7@${one.headOid}`)).toEqual({ error: 'The changed files could not be read.' });
    data.files.set(`7@${one.headOid}`, { loading: true });
    const calls = callsOf(api.getPullRequestFiles).length;
    await prLoadFiles(project, state, REPO_A, one);
    expect(api.getPullRequestFiles).toHaveBeenCalledTimes(calls);
    data.files.clear();
    const slow: ((value: unknown) => void)[] = [];
    window.api = partly<typeof window.api>({ getPullRequestFiles: () => new Promise((resolve) => { slow.push(resolve); }) });
    const pending = prLoadFiles(project, state, REPO_A, one);
    data.files.set(`7@${one.headOid}`, { loading: true });
    slow.at(0)?.({ ok: true, files: [{ path: 'x' }] });
    await pending;
    expect(data.files.get(`7@${one.headOid}`)).toEqual({ loading: true });
    const gone = prLoadFiles(project, state, REPO_A, pr(8));
    state.repos.set(REPO_A, prRepoData());
    slow.at(1)?.({ ok: true, files: [] });
    await gone;
    expect(data.files.get(`8@${HEAD_OID}`)?.loading).toBe(true);
  });
});

describe('the texts the search looks through', () => {
  const searching = (state: PrTabState, text = 'widget'): void => { state.search = text; };

  test('the texts of those never read or changed since are asked in batches of 20, 2 requests at once', () => {
    const { project, state, api } = setup([REPO_A], { getPullRequestTexts: () => new Promise(() => undefined) });
    searching(state);
    const items = Array.from({ length: 50 }, (_, i) => pr(i + 1, { updatedAt: '2026-01-20T00:00:00Z', createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 100 - i)).toISOString() }));
    const data = prRepoState(project.id, state, REPO_A);
    data.open = { repo: {}, items, totalCount: 50, truncated: false };
    data.texts.map.set(1, { updatedAt: '2026-01-20T00:00:00Z', body: '', comments: [], files: [], truncated: false });
    data.texts.map.set(2, { updatedAt: '2026-01-01T00:00:00Z', body: '', comments: [], files: [], truncated: false });
    data.texts.pending.add(3);
    data.texts.failed.add(4);
    const view = prShownView(data, state);
    prSearchEnsure(project, state, REPO_A, null);
    prSearchEnsure(project, state, REPO_A, { ...view, search: { raw: '', terms: [] } });
    expect(api.getPullRequestTexts).not.toHaveBeenCalled();
    prSearchEnsure(project, state, REPO_A, view);
    expect(api.getPullRequestTexts).toHaveBeenCalledTimes(2);
    const first = unchecked<{ numbers: number[] }>(callsOf(api.getPullRequestTexts).at(0)?.at(2));
    const second = unchecked<{ numbers: number[] }>(callsOf(api.getPullRequestTexts).at(1)?.at(2));
    expect(first.numbers).toHaveLength(20);
    expect(first.numbers.slice(0, 3)).toEqual([2, 5, 6]);
    expect(second.numbers).toHaveLength(20);
    expect(data.texts.running).toBe(2);
    prSearchEnsure(project, state, REPO_A, view);
    expect(api.getPullRequestTexts).toHaveBeenCalledTimes(2);
  });

  test('an answer fills the texts; the pull requests it left out, and all of them after a refusal, are marked failed', async () => {
    const answers: unknown[] = [
      { ok: true, items: [{ number: 1, updatedAt: 'x', body: '', comments: [], files: [], truncated: false }] },
      { ok: true },
      { ok: false, error: 'GitHub said no' },
      { ok: false },
    ];
    const { project, state } = setup([REPO_A], { getPullRequestTexts: () => Promise.resolve(answers.shift()) });
    const data = prRepoState(project.id, state, REPO_A);
    await prReadTexts(project, state, REPO_A, [1, 2]);
    expect([...data.texts.map.keys()]).toEqual([1]);
    expect([...data.texts.failed]).toEqual([2]);
    expect(data.texts.error).toBe('GitHub did not give them.');
    expect(data.texts.running).toBe(0);
    expect(data.texts.pending.size).toBe(0);
    await prReadTexts(project, state, REPO_A, [3]);
    expect([...data.texts.failed]).toEqual([2, 3]);
    await prReadTexts(project, state, REPO_A, [4]);
    expect(data.texts.error).toBe('GitHub said no');
    await prReadTexts(project, state, REPO_A, [5]);
    expect(data.texts.error).toBe('GitHub could not be read.');
    expect([...data.texts.failed]).toEqual([2, 3, 4, 5]);
  });

  test('texts that come for a repository that was replaced are dropped', async () => {
    const slow: ((value: unknown) => void)[] = [];
    const { project, state } = setup([REPO_A]);
    window.api = partly<typeof window.api>({ getPullRequestTexts: () => new Promise((resolve) => { slow.push(resolve); }) });
    const data = prRepoState(project.id, state, REPO_A);
    const reading = prReadTexts(project, state, REPO_A, [1]);
    state.repos.set(REPO_A, prRepoData());
    slow.at(0)?.({ ok: true, items: [{ number: 1 }] });
    await reading;
    expect(data.texts.map.size).toBe(0);
    expect(data.texts.running).toBe(0);
  });
});

describe('Refresh and what is read on show', () => {
  const OPEN = { getPullRequests: () => Promise.resolve(listAnswer([pr(7)])) };

  test('refreshing one repository tells it is reading, forgets what the search could not read, and clears the notice when done', async () => {
    const { project, state } = setup([REPO_A], OPEN);
    const data = prRepoState(project.id, state, REPO_A);
    data.texts.failed.add(3);
    data.texts.error = 'old';
    data.detail.set(7, unchecked({ conversation: { loadedAt: 5 }, commits: null, checks: { loadedAt: 9 } }));
    const done = prRefresh(project, state, REPO_A, { notice: true });
    expect(state.notice).toEqual({ kind: 'busy', text: 'Reading pull requests…' });
    expect(data.texts.failed.size).toBe(0);
    await done;
    expect(state.notice).toBeNull();
    expect(data.texts.error).toBeNull();
    expect((unchecked<{ conversation: { loadedAt: number }; checks: { loadedAt: number } }>(data.detail.get(7))).conversation.loadedAt).toBe(0);
    expect((unchecked<{ checks: { loadedAt: number } }>(data.detail.get(7))).checks.loadedAt).toBe(0);
    await prRefresh(project, state, REPO_A);
    expect(state.notice).toBeNull();
  });

  test('a refusal shows its error, a request replaced by a newer one shows none, another notice put meanwhile is left alone', async () => {
    const { project, state } = setup([REPO_A], { getPullRequests: () => Promise.resolve({ ok: false, error: 'offline' }) });
    await prRefresh(project, state, REPO_A, { notice: true });
    expect(state.notice).toEqual({ kind: 'error', text: 'offline' });
    const slow: ((value: unknown) => void)[] = [];
    window.api = partly<typeof window.api>({ getPullRequests: () => new Promise((resolve) => { slow.push(resolve); }) });
    const data = prRepoState(project.id, state, REPO_A);
    data.error = null;
    const replaced = prRefresh(project, state, REPO_A, { notice: true });
    const newer = prLoad(project, state, REPO_A, { quiet: true });
    slow.at(0)?.(listAnswer([pr(1)]));
    slow.at(1)?.(listAnswer([pr(2)]));
    await Promise.all([replaced, newer]);
    expect(state.notice).toBeNull();
    const pending = prRefresh(project, state, REPO_A, { notice: true });
    prSetNotice(project, state, { kind: 'ok', text: 'mine' });
    slow.at(2)?.({ ok: false, error: 'late' });
    await pending;
    expect(state.notice).toEqual({ kind: 'ok', text: 'mine' });
  });

  test('refreshing the shown repositories reads each again; one alone is a plain refresh', async () => {
    const { project, state, api } = setup([REPO_A, REPO_B], OPEN);
    const data = prRepoState(project.id, state, REPO_B);
    data.texts.failed.add(2);
    data.texts.error = 'old';
    await prRefreshShown(project, state, { notice: true });
    expect(api.getPullRequests).toHaveBeenCalledTimes(2);
    expect(state.notice).toBeNull();
    expect(data.texts.failed.size).toBe(0);
    await prRefreshShown(project, state);
    expect(api.getPullRequests).toHaveBeenCalledTimes(4);
    state.selectedRepos = [REPO_A];
    await prRefreshShown(project, state, { notice: true });
    expect(api.getPullRequests).toHaveBeenCalledTimes(5);
  });

  test('a failure of several repositories names the first one that failed; a notice put meanwhile is left alone', async () => {
    const { project, state } = setup([REPO_A, REPO_B], {
      getPullRequests: (_p: string, repo: string) => Promise.resolve(repo === REPO_B ? { ok: false, error: 'B is down' } : listAnswer([pr(7)])),
    });
    await prRefreshShown(project, state, { notice: true });
    expect(state.notice).toEqual({ kind: 'error', text: 'B is down' });
    const slow: ((value: unknown) => void)[] = [];
    window.api = partly<typeof window.api>({ getPullRequests: () => new Promise((resolve) => { slow.push(resolve); }) });
    const pending = prRefreshShown(project, state, { notice: true });
    prSetNotice(project, state, { kind: 'ok', text: 'mine' });
    slow.forEach(release => release({ ok: false, error: 'late' }));
    await pending;
    expect(state.notice).toEqual({ kind: 'ok', text: 'mine' });
  });

  test('on show: never read ones are read, old ones refreshed, fresh ones and those reading left alone, a folder that is no repository skipped', async () => {
    const { project, state, api } = setup([REPO_A, REPO_B], OPEN);
    state.repositories = [{ path: REPO_A }, { path: REPO_B, git: false }];
    prEnsureLoaded(project, state);
    await settle();
    expect(api.getPullRequests).toHaveBeenCalledTimes(1);
    const data = prRepoState(project.id, state, REPO_A);
    prEnsureLoaded(project, state);
    await settle();
    expect(api.getPullRequests).toHaveBeenCalledTimes(1);
    data.loadedAt = Date.now() - PR_STALE_MS - 1000;
    prEnsureLoaded(project, state);
    await settle();
    expect(api.getPullRequests).toHaveBeenCalledTimes(2);
    data.loading = true;
    data.loadedAt = 0;
    prEnsureLoaded(project, state);
    expect(api.getPullRequests).toHaveBeenCalledTimes(2);
    state.selectedRepos = [REPO_B];
    state.selectedRepo = REPO_B;
    prEnsureLoaded(project, state);
    expect(api.getPullRequests).toHaveBeenCalledTimes(2);
  });

  test('another remote is read from the start; the remotes known stay and the choice is kept', async () => {
    const { project, state, api } = setup([REPO_A], OPEN);
    const old = prRepoState(project.id, state, REPO_A);
    old.remotes = [{ name: 'origin', slug: 'a/b' }, { name: 'fork', slug: 'c/d' }];
    prSetRemote(project, state, REPO_A, 'fork');
    const fresh = prRepoState(project.id, state, REPO_A);
    expect(fresh).not.toBe(old);
    expect(fresh.remotes).toEqual(old.remotes);
    expect(prSavedRemote(project.id, REPO_A)).toBe('fork');
    await settle();
    expect(api.getPullRequests).toHaveBeenCalledWith(project.id, REPO_A, { remote: 'fork' });
    state.repos.delete(REPO_B);
    prSetRemote(project, state, REPO_B, 'origin');
    expect(prRepoState(project.id, state, REPO_B).remotes).toEqual([]);
  });
});

describe('the repositories of a project', () => {
  test('without the Git Graph they are the root and the folders, each once; with it, its list', () => {
    const project: Project = { id: 'paths', root: '/r', folders: [{ path: '/r' }, { path: '/x' }, { path: '/x' }, { path: '' }] };
    pageHas.gitGraph = false;
    try {
      expect(prRepoPaths(project)).toEqual(['/r', '/x']);
      expect(prRepoPaths({ id: 'p' })).toEqual([]);
      expect(prRepoPaths({ id: 'p', root: '/only' })).toEqual(['/only']);
    } finally { pageHas.gitGraph = true; }
    vi.spyOn(pageDeps, 'gitGraphRepoList').mockReturnValue([{ path: '/g1' }, { path: '/g2' }]);
    expect(prRepoPaths(project)).toEqual(['/g1', '/g2']);
  });

  test('two lists are the same set whatever their order', () => {
    expect(prSameSet(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(prSameSet(['a', 'b'], ['a', 'c'])).toBe(false);
    expect(prSameSet(['a'], ['a', 'b'])).toBe(false);
    expect(prSameSet([], [])).toBe(true);
  });

  test('they are read from the Git Graph and sorted as it sorts them, or from the folders without it', async () => {
    const { project } = setup([REPO_A, REPO_B]);
    const sort = vi.spyOn(pageDeps, 'gitGraphSortRepositories').mockImplementation(list => [...list].reverse());
    const state: { repositories: { path: string }[] | null } = { repositories: null };
    await prLoadRepositories(project, state);
    expect(state.repositories?.map(repo => repo.path)).toEqual([REPO_B, REPO_A]);
    expect(sort).toHaveBeenCalledWith(expect.anything(), 'attachmentOrder');
    pageHas.gitGraph = false;
    try {
      await prLoadRepositories(project, state);
      expect(state.repositories?.map(repo => repo.path)).toEqual([REPO_A, REPO_B]);
    } finally { pageHas.gitGraph = true; }
    vi.spyOn(pageDeps, 'gitGraphLoadRepositories').mockResolvedValue(undefined);
    await prLoadRepositories(project, state);
    expect(state.repositories).toEqual([]);
  });
});

describe('the diffs GitHub gave no patch for', () => {
  test('three are read at once, the others wait their turn; a failure is an answer with its error', async () => {
    const releases: ((value: unknown) => void)[] = [];
    const read = (): Promise<unknown> => new Promise((resolve) => { releases.push(resolve); });
    const results = [1, 2, 3, 4].map(() => prReadTextDiff(unchecked(read)));
    await settle(1);
    expect(releases).toHaveLength(3);
    expect(prTextDiffQueue).toMatchObject({ running: 3 });
    expect(prTextDiffQueue.waiting).toHaveLength(1);
    releases.at(0)?.({ ok: true, patch: '@@' });
    await settle(1);
    expect(releases).toHaveLength(4);
    releases.slice(1).forEach((release, i) => release({ ok: true, patch: `p${i}` }));
    expect((await Promise.all(results)).map(result => result.patch)).toEqual(['@@', 'p0', 'p1', 'p2']);
    await settle(1);
    expect(prTextDiffQueue).toMatchObject({ running: 0, waiting: [] });
    expect(await prReadTextDiff(() => { throw new Error('read failed'); })).toEqual({ error: 'read failed' });
    expect(await prReadTextDiff(() => Promise.reject(new Error(''))).then(result => result.error)).toBe('Error');
  });
});
