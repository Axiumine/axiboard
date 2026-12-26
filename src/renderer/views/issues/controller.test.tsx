// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's controller: the repositories, the shown one's query and page of issues, which page is open,
// against a canned window.api and a page-deps made of stand-ins.
// Run: npx vitest run src/renderer/views/issues/controller.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { deferred } from '../../../../testing/test-dom';
import { IssuesController, ISSUES_STALE_MS } from './controller';
import { issuesTabState, resetIssuesTabState } from './model';
import type { Issue, IssuesAnswer } from './model';
import { pageDeps } from './page-deps';
import type { IssuesRepository } from './page-deps';
import { wantedIssues } from './wanted-issue';

const untouched = { ...pageDeps };
const project = { id: 'p1' };
const PATH = '/code/widgets';

const issue = (number: number): Issue => ({
  id: `I_${number}`, number, title: `Issue ${number}`, url: `https://github.com/acme/widgets/issues/${number}`, state: 'OPEN', stateReason: null,
  createdAt: null, closedAt: null, updatedAt: null, pinned: false, author: 'ann', authorAvatar: null, comments: 0, labels: [], assignees: [], milestone: null,
});

const page = (items: Issue[], extra: Partial<IssuesAnswer> = {}): IssuesAnswer => ({
  ok: true, nameWithOwner: 'acme/widgets', repoId: 'R_1', items, totalCount: items.length, openCount: items.length, closedCount: 2, hasNextPage: false, endCursor: null, ...extra,
});

const api = { getIssues: vi.fn(), getIssue: vi.fn(), getIssueTemplates: vi.fn(), getProjectPlan: vi.fn() };
const deps = { loadRepositories: vi.fn(), repoPaths: vi.fn(), savedRemote: vi.fn(), saveRemote: vi.fn() };
let repositories: IssuesRepository[];

beforeEach(() => {
  resetIssuesTabState();
  vi.resetAllMocks();
  repositories = [{ path: PATH }];
  Object.assign(window, { api: api });
  api.getIssues.mockResolvedValue(page([issue(1)]));
  api.getIssue.mockResolvedValue({ ok: true });
  api.getIssueTemplates.mockResolvedValue({ ok: true, templates: [] });
  api.getProjectPlan.mockResolvedValue({ links: [] });
  deps.repoPaths.mockImplementation(() => repositories.map(repo => repo.path));
  deps.loadRepositories.mockImplementation((_project: unknown, holder: { repositories: unknown }) => { holder.repositories = repositories; return Promise.resolve(); });
  deps.savedRemote.mockReturnValue(null);
  Object.assign(pageDeps, deps);
});

afterEach(() => { Object.assign(pageDeps, untouched); });

const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

/** A controller whose repositories are already read. */
function shown(extra: Partial<IssuesRepository> = {}): IssuesController {
  repositories = [{ path: PATH, ...extra }];
  const ctl = new IssuesController(project);
  ctl.state.repositories = repositories;
  return ctl;
}

const lastQuery = (): Record<string, unknown> => api.getIssues.mock.lastCall?.[2] as Record<string, unknown>;

describe('open', () => {
  test('reads the repositories, then the shown one\'s list, and is ready', async () => {
    const ctl = new IssuesController(project);
    expect(ctl.ready).toBe(false);
    await ctl.open();
    expect(deps.loadRepositories).toHaveBeenCalledWith(project, ctl.state);
    expect(ctl.ready).toBe(true);
    expect(api.getIssues).toHaveBeenCalledWith('p1', PATH, { query: 'is:open', maxAge: 60_000 });
    expect(ctl.repoData(PATH).items.map(item => item.number)).toEqual([1]);
  });

  test('reads the sessions filed under issues, and an unreadable plan holds none', async () => {
    const link = { file: 'issues', itemText: 'acme/widgets#1', sessionId: 's1', kind: 'start', at: '2026-01-01' };
    api.getProjectPlan.mockResolvedValue({ links: [link] });
    const ctl = new IssuesController(project);
    await ctl.open();
    await flush();
    expect(ctl.state.links).toEqual([link]);
    api.getProjectPlan.mockResolvedValue({});
    await ctl.open();
    await flush();
    expect(ctl.state.links).toEqual([]);
    api.getProjectPlan.mockResolvedValue(null);
    await ctl.open();
    await flush();
    expect(ctl.state.links).toEqual([]);
    api.getProjectPlan.mockRejectedValue(new Error('Broke'));
    await ctl.open();
    await flush();
    expect(ctl.state.links).toEqual([]);
  });

  test('reads the repositories only when the folders are not the ones it knows', async () => {
    const ctl = new IssuesController(project);
    await ctl.open();
    await ctl.open();
    expect(deps.loadRepositories).toHaveBeenCalledTimes(1);
    repositories = [{ path: PATH }, { path: '/code/gadgets' }];
    await ctl.open();
    expect(deps.loadRepositories).toHaveBeenCalledTimes(2);
    repositories = [{ path: PATH }, { path: '/code/other' }];
    await ctl.open();
    expect(deps.loadRepositories).toHaveBeenCalledTimes(3);
  });

  test('draws again once the repositories are in', async () => {
    const ctl = new IssuesController(project);
    const versions: number[] = [];
    ctl.subscribe(() => versions.push(ctl.getVersion()));
    await ctl.open();
    expect(versions.length).toBeGreaterThan(1);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
  });
});

describe('selectedRepo', () => {
  test('is none before the repositories are read', () => {
    expect(new IssuesController(project).selectedRepo()).toBeNull();
  });

  test('is the one chosen, else the first', () => {
    const ctl = new IssuesController(project);
    ctl.state.repositories = [{ path: '/a' }, { path: '/b' }];
    expect(ctl.selectedRepo()?.path).toBe('/a');
    ctl.state.selectedRepo = '/b';
    expect(ctl.selectedRepo()?.path).toBe('/b');
    ctl.state.selectedRepo = '/gone';
    expect(ctl.selectedRepo()?.path).toBe('/a');
    ctl.state.repositories = [];
    expect(ctl.selectedRepo()).toBeNull();
  });
});

describe('repoData and detailOf', () => {
  test('a repository\'s data starts with the remote saved for it, and is made once', () => {
    deps.savedRemote.mockReturnValue('upstream');
    const ctl = new IssuesController(project);
    const data = ctl.repoData(PATH);
    expect(deps.savedRemote).toHaveBeenCalledWith('p1', PATH);
    expect(data.remote).toBe('upstream');
    expect(ctl.repoData(PATH)).toBe(data);
    expect(deps.savedRemote).toHaveBeenCalledTimes(1);
  });

  test('an issue\'s page is made when first asked for, and kept', () => {
    const ctl = new IssuesController(project);
    const detail = ctl.detailOf(PATH, 4);
    expect(detail.head).toBeNull();
    expect(ctl.detailOf(PATH, 4)).toBe(detail);
    expect(ctl.detailOf(PATH, 5)).not.toBe(detail);
    expect(ctl.repoData(PATH).details.get(4)).toBe(detail);
  });

  test('the state is the project\'s own', () => {
    expect(new IssuesController(project).state).toBe(issuesTabState('p1'));
  });
});

describe('subscribe', () => {
  test('listeners hear every bump until they leave', () => {
    const ctl = new IssuesController(project);
    const heard = vi.fn();
    const leave = ctl.subscribe(heard);
    const before = ctl.getVersion();
    ctl.bump();
    ctl.bump();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(ctl.getVersion()).toBe(before + 2);
    leave();
    ctl.bump();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('a listener that leaves while it is told does not stop the others hearing', () => {
    const ctl = new IssuesController(project);
    const second = vi.fn();
    const leave = ctl.subscribe(() => leave());
    ctl.subscribe(second);
    ctl.bump();
    ctl.bump();
    expect(second).toHaveBeenCalledTimes(2);
  });
});

describe('loadShown', () => {
  test('reads nothing without a repository, or for a folder that is not a git repository', async () => {
    await new IssuesController(project).loadShown();
    await shown({ git: false }).loadShown();
    expect(api.getIssues).not.toHaveBeenCalled();
  });

  test('reads the list of a repository that was not read', async () => {
    const ctl = shown({ git: true });
    await ctl.loadShown();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
  });

  test('does not read a list that is fresh, or one that is being read', async () => {
    const ctl = shown();
    const data = ctl.repoData(PATH);
    data.loadedAt = Date.now();
    await ctl.loadShown();
    data.loadedAt = 0;
    data.loading = true;
    await ctl.loadShown();
    expect(api.getIssues).not.toHaveBeenCalled();
  });

  test('reads again a list that is stale, and one that ended in an error even when it is fresh', async () => {
    const ctl = shown();
    const data = ctl.repoData(PATH);
    data.loadedAt = Date.now() - ISSUES_STALE_MS - 1;
    await ctl.loadShown();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
    data.loadedAt = Date.now();
    data.error = 'Broke';
    await ctl.loadShown();
    expect(api.getIssues).toHaveBeenCalledTimes(2);
  });
});

describe('load', () => {
  test('asks for the query, and for the remote only when one was chosen', async () => {
    const ctl = shown();
    ctl.repoData(PATH).query = 'is:closed';
    await ctl.load(PATH);
    expect(lastQuery()).toEqual({ query: 'is:closed' });
    ctl.repoData(PATH).remote = 'origin';
    await ctl.load(PATH);
    expect(lastQuery()).toEqual({ remote: 'origin', query: 'is:closed' });
  });

  test('applies the page: the issues, the counts, the repository, and when it was read', async () => {
    api.getIssues.mockResolvedValue(page([issue(1), issue(2)], { remotes: [{ name: 'origin', slug: 'acme/widgets' }], hasNextPage: true, endCursor: 'c2', totalCount: 9, openCount: 7, closedCount: 2 }));
    const ctl = shown();
    const data = ctl.repoData(PATH);
    const before = Date.now();
    const loading = ctl.load(PATH);
    expect(data.loading).toBe(true);
    await loading;
    expect(data).toMatchObject({
      loading: false, error: null, nameWithOwner: 'acme/widgets', repoId: 'R_1', totalCount: 9, openCount: 7, closedCount: 2, hasNextPage: true, endCursor: 'c2',
      remotes: [{ name: 'origin', slug: 'acme/widgets' }],
    });
    expect(data.items.map(item => item.number)).toEqual([1, 2]);
    expect(data.loadedAt).toBeGreaterThanOrEqual(before);
  });

  test('an answer that leaves things out leaves the counts at nothing and keeps the repository and the remotes it had', async () => {
    api.getIssues.mockResolvedValue({ ok: true });
    const ctl = shown();
    const data = ctl.repoData(PATH);
    Object.assign(data, { repoId: 'R_old', remotes: [{ name: 'a', slug: 'a/a' }], items: [issue(5)], totalCount: 4 });
    await ctl.load(PATH);
    expect(data).toMatchObject({
      items: [], repoId: 'R_old', remotes: [{ name: 'a', slug: 'a/a' }], nameWithOwner: '', totalCount: 0, openCount: 0, closedCount: 0, hasNextPage: false, endCursor: null, error: null,
    });
  });

  test('more asks for what follows the cursor, and adds the issues it did not have', async () => {
    const ctl = shown();
    api.getIssues.mockResolvedValueOnce(page([issue(1), issue(2)], { hasNextPage: true, endCursor: 'c2' }));
    await ctl.load(PATH);
    api.getIssues.mockResolvedValueOnce(page([issue(2), issue(3)]));
    await ctl.load(PATH, { more: true });
    expect(lastQuery()).toEqual({ query: 'is:open', after: 'c2' });
    expect(ctl.repoData(PATH).items.map(item => item.number)).toEqual([1, 2, 3]);
  });

  test('a page that is not more takes the place of the issues', async () => {
    const ctl = shown();
    api.getIssues.mockResolvedValueOnce(page([issue(1), issue(2)]));
    await ctl.load(PATH);
    api.getIssues.mockResolvedValueOnce(page([issue(3)]));
    await ctl.load(PATH);
    expect(ctl.repoData(PATH).items.map(item => item.number)).toEqual([3]);
  });

  test('an error is kept, in main\'s words or in ours, with the issues that were there and the remotes it names', async () => {
    const ctl = shown();
    const data = ctl.repoData(PATH);
    data.items = [issue(1)];
    api.getIssues.mockResolvedValueOnce({ error: 'No network', remotes: [{ name: 'origin', slug: 'acme/widgets' }] });
    await ctl.load(PATH);
    expect(data).toMatchObject({ loading: false, error: 'No network', remotes: [{ name: 'origin', slug: 'acme/widgets' }] });
    expect(data.items).toHaveLength(1);
    api.getIssues.mockResolvedValueOnce({ ok: false });
    await ctl.load(PATH);
    expect(data.error).toBe('Could not read the issues.');
    expect(data.remotes).toHaveLength(1);
  });

  test('a read that a newer one overtook is dropped', async () => {
    const ctl = shown();
    const older = deferred<IssuesAnswer>();
    api.getIssues.mockReturnValueOnce(older.promise);
    const first = ctl.load(PATH);
    api.getIssues.mockResolvedValueOnce(page([issue(2)]));
    await ctl.load(PATH);
    older.resolve(page([issue(1)]));
    await first;
    expect(ctl.repoData(PATH).items.map(item => item.number)).toEqual([2]);
  });

  test('a read of a repository that was replaced meanwhile is dropped', async () => {
    const ctl = shown();
    const late = deferred<IssuesAnswer>();
    api.getIssues.mockReturnValueOnce(late.promise);
    const first = ctl.load(PATH);
    const old = ctl.repoData(PATH);
    ctl.state.repos.set(PATH, ctl.repoData('/elsewhere'));
    late.resolve(page([issue(1)]));
    await first;
    expect(old.loading).toBe(true);
    expect(old.items).toEqual([]);
    expect(ctl.repoData(PATH).items).toEqual([]);
  });
});

describe('pickRepo', () => {
  test('shows the repository and reads its list', async () => {
    const ctl = new IssuesController(project);
    ctl.state.repositories = [{ path: '/a' }, { path: '/b' }];
    const heard = vi.fn();
    ctl.subscribe(heard);
    ctl.pickRepo('/b');
    expect(ctl.state.selectedRepo).toBe('/b');
    expect(heard).toHaveBeenCalled();
    await flush();
    expect(api.getIssues).toHaveBeenCalledWith('p1', '/b', { query: 'is:open', maxAge: 60_000 });
  });
});

describe('setQuery', () => {
  test('the same query of a list that was read is not read again', async () => {
    const ctl = shown();
    await ctl.load(PATH);
    api.getIssues.mockClear();
    ctl.setQuery(PATH, 'is:open');
    await flush();
    expect(api.getIssues).not.toHaveBeenCalled();
  });

  test('the same query of a list that was not read is read', async () => {
    const ctl = shown();
    ctl.setQuery(PATH, 'is:open');
    await flush();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
  });

  test('another query clears what was read, which is of the other one, and reads', async () => {
    const ctl = shown();
    await ctl.load(PATH);
    const data = ctl.repoData(PATH);
    const next = deferred<IssuesAnswer>();
    api.getIssues.mockReturnValueOnce(next.promise);
    ctl.setQuery(PATH, 'is:closed label:bug');
    expect(data.query).toBe('is:closed label:bug');
    expect(data.items).toEqual([]);
    expect(data.loadedAt).toBe(0);
    expect(lastQuery()).toEqual({ query: 'is:closed label:bug' });
    next.resolve(page([issue(8)]));
    await flush();
    expect(data.items.map(item => item.number)).toEqual([8]);
  });

  test('resetQuery goes back to the open issues', async () => {
    const ctl = shown();
    ctl.repoData(PATH).query = 'is:closed';
    ctl.resetQuery(PATH);
    expect(ctl.repoData(PATH).query).toBe('is:open');
    await flush();
    expect(lastQuery()).toEqual({ query: 'is:open' });
  });
});

describe('setRemote', () => {
  test('saves the remote and reads the repository again, from nothing, for the same query', async () => {
    const ctl = shown();
    await ctl.load(PATH);
    const old = ctl.repoData(PATH);
    old.query = 'is:closed';
    ctl.setRemote(PATH, 'upstream');
    expect(deps.saveRemote).toHaveBeenCalledWith('p1', PATH, 'upstream');
    const fresh = ctl.repoData(PATH);
    expect(fresh).not.toBe(old);
    expect(fresh).toMatchObject({ remote: 'upstream', query: 'is:closed', items: [], loadedAt: 0 });
    expect(lastQuery()).toEqual({ remote: 'upstream', query: 'is:closed' });
    await flush();
    expect(ctl.repoData(PATH).items.map(item => item.number)).toEqual([1]);
  });
});

describe('refresh, notice and go', () => {
  test('refresh reads the list again, or the issue that is open', async () => {
    const ctl = shown();
    ctl.refresh(PATH);
    await flush();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
    expect(api.getIssue).not.toHaveBeenCalled();
    ctl.repoData(PATH).page = { kind: 'issue', number: 3 };
    ctl.refresh(PATH);
    await flush();
    expect(api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 3 });
    expect(api.getIssues).toHaveBeenCalledTimes(1);
  });

  test('notice puts a line over the view, or takes it off, and draws', () => {
    const ctl = shown();
    const heard = vi.fn();
    ctl.subscribe(heard);
    ctl.notice(PATH, { kind: 'ok', text: 'Done' });
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'ok', text: 'Done' });
    ctl.notice(PATH, null);
    expect(ctl.repoData(PATH).notice).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('go to an issue opens its page and reads it, and clears the line over the view', async () => {
    const ctl = shown();
    ctl.notice(PATH, { kind: 'error', text: 'Old' });
    ctl.go(PATH, { kind: 'issue', number: 6 });
    expect(ctl.repoData(PATH)).toMatchObject({ page: { kind: 'issue', number: 6 }, notice: null });
    await flush();
    expect(api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 6 });
    expect(api.getIssues).not.toHaveBeenCalled();
  });

  test('go to the new issue opens its page and reads the templates', async () => {
    const ctl = shown();
    ctl.go(PATH, { kind: 'new' });
    expect(ctl.repoData(PATH).page).toEqual({ kind: 'new' });
    await flush();
    expect(api.getIssueTemplates).toHaveBeenCalledTimes(1);
    expect(ctl.repoData(PATH).draft).not.toBeNull();
  });

  test('go to the list shows it, and reads it only when it is not fresh', async () => {
    const ctl = shown();
    ctl.repoData(PATH).page = { kind: 'issue', number: 6 };
    ctl.go(PATH, { kind: 'list' });
    expect(ctl.repoData(PATH).page).toEqual({ kind: 'list' });
    await flush();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
    ctl.go(PATH, { kind: 'list' });
    await flush();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
  });
});

describe('the issue asked for from elsewhere, before the view was open', () => {
  const read = (state: 'OPEN' | 'CLOSED') => ({ ok: true, issue: { number: 7, state } });
  const onGone = vi.fn();

  test.each(['OPEN', 'CLOSED'] as const)('is shown in place of the list, once (%s)', async (state) => {
    api.getIssue.mockResolvedValue(read(state));
    wantedIssues.want('p1', PATH, { number: 7, onGone });
    const ctl = new IssuesController(project);
    await ctl.open();
    await flush();
    expect(ctl.repoData(PATH).page).toEqual({ kind: 'issue', number: 7 });
    expect(api.getIssue).toHaveBeenCalledTimes(1);
    expect(api.getIssues).toHaveBeenCalledTimes(1);
    expect(onGone).toHaveBeenCalledTimes(state === 'OPEN' ? 0 : 1);
    expect(ctl.repoData(PATH).notice).toEqual(state === 'OPEN' ? null : { kind: 'error', text: '#7 is no longer open.' });
    ctl.repoData(PATH).page = { kind: 'list' };
    await ctl.open();
    expect(ctl.repoData(PATH).page).toEqual({ kind: 'list' });
  });

  test('is not spoken of on another page, and waits while there is no repository', async () => {
    wantedIssues.want('p1', PATH, { number: 7, onGone });
    repositories = [];
    await new IssuesController(project).open();
    expect(api.getIssue).not.toHaveBeenCalled();
    const ctl = shown();
    for (const view of [{ kind: 'list' }, { kind: 'issue', number: 8 }] as const) {
      const answer = deferred<ReturnType<typeof read>>();
      api.getIssue.mockReturnValue(answer.promise);
      wantedIssues.want('p1', PATH, { number: 7, onGone });
      await ctl.open();
      expect(ctl.repoData(PATH).page).toEqual({ kind: 'issue', number: 7 });
      ctl.repoData(PATH).page = view;
      answer.resolve(read('CLOSED'));
      await flush();
      expect(ctl.repoData(PATH).notice).toBeNull();
    }
    expect(onGone).toHaveBeenCalledTimes(2);
  });
});

test('the remote main read from is named by what is written after, whatever is chosen meanwhile; one that was chosen stays', async () => {
  api.getIssues.mockResolvedValue(page([issue(1)], { remote: 'upstream' }));
  const ctl = shown();
  await ctl.load(PATH);
  expect(ctl.repoData(PATH).remote).toBe('upstream');
  api.getIssues.mockResolvedValue(page([issue(1)], { remote: 'origin' }));
  await ctl.load(PATH);
  expect(ctl.repoData(PATH).remote).toBe('upstream');
});
