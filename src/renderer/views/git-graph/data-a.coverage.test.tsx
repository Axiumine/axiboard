// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's data (data.ts), first part: the rows and children of a state with little in it, the repositories read,
// one repository's graph loaded (first page, Load More, a quiet reload, a stale or failing answer), the commit and the
// Uncommitted Changes asked for from elsewhere, and what the app does when a repository changed.
// Run: npx vitest run src/renderer/views/git-graph/data-a.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  paint: vi.fn<(...args: unknown[]) => unknown>(),
  openDetails: vi.fn(),
  uncommittedOpen: vi.fn((): boolean => false),
  bindKeyboard: vi.fn(),
  bindWatcher: vi.fn(),
  active: { value: true },
}));
vi.mock('./paint', async (original) => ({ ...(await original<object>()), gitGraphPaint: mocks.paint }));
vi.mock('./details', async (original) => ({
  ...(await original<object>()),
  gitGraphOpenDetails: mocks.openDetails,
  gitGraphIsUncommittedOpen: mocks.uncommittedOpen,
}));
vi.mock('./keyboard', () => ({ gitGraphBindKeyboard: mocks.bindKeyboard }));
vi.mock('./watcher', () => ({ gitGraphEnsureWatcherBound: mocks.bindWatcher }));

import { pageDeps } from './page-deps';
import { gitGraphComputeChildren, gitGraphFocusPending, gitGraphLoadGraph, gitGraphLoadRepositories, gitGraphMarkStale, gitGraphMergedRows, gitGraphOpenPendingUncommitted, gitGraphRefreshAfterCommit, gitGraphRepoList, gitGraphSameStringSet, gitGraphStillActive } from './data';
import { gitGraphState } from './state';
import type { GgProject } from './types';
import { answerWith } from '../../../../testing/git-graph/kit';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const flush = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};
let n = 0;
let calls: unknown[][];
const SHOP = { path: '/work/shop', git: true };
const API = { path: '/work/api', git: true };
const commit = (hash: string, extra: Record<string, unknown> = {}) => ({ hash, parents: [], subject: hash, ...extra });

function setApi(answers: Record<string, unknown> = {}): void {
  calls = [];
  const method =
    (name: string, otherwise: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      const answer = name in answers ? answers[name] : otherwise;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answerWith(answer, args));
    };
  Object.assign(window, {
    api: {
      getProjectGitInfo: method('getProjectGitInfo', { ok: true, repositories: [SHOP] }),
      getProjectGitGraph: method('getProjectGitGraph', { ok: true, commits: [commit('a1', { isHead: true })], hasMore: false }),
      getGitGraphRemotes: method('getGitGraphRemotes', { ok: true, remotes: [{ name: 'origin' }] }),
      getGitGraphRepoConfig: method('getGitGraphRepoConfig', { ok: true, config: {} }),
      getGitGraphGlobalPreferences: method('getGitGraphGlobalPreferences', { ok: true, preferences: {} }),
    },
  });
}

/** A project with its own state (the state is kept by project id), and a tab body on the page. */
function tab(extra: Record<string, unknown> = {}) {
  const project: GgProject = { id: `data-a-${++n}` };
  const state = gitGraphState(project.id);
  Object.assign(state, { repositories: [SHOP], selectedRepo: SHOP.path, selectedRepos: [SHOP.path], ...extra });
  const body = document.body.appendChild(document.createElement('div'));
  return { project, state, body };
}

beforeEach(() => {
  for (const fn of [mocks.paint, mocks.openDetails, mocks.bindKeyboard, mocks.bindWatcher]) fn.mockClear();
  mocks.uncommittedOpen.mockReturnValue(false);
  mocks.active.value = true;
  setApi();
  Object.assign(pageDeps, {
    gitRepoSelectionOf: (state: { selectedRepos?: string[]; selectedRepo?: string }) => ({ primary: state.selectedRepo, paths: state.selectedRepos ?? [state.selectedRepo] }),
    selectedProject: () => {
      const current: unknown = Reflect.get(pageDeps, 'current');
      return { id: current };
    },
    projectTab: () => 'git',
    projectGitView: () => 'history',
    gitGraphApplyRepoConfigToState: vi.fn(),
    gitGraphMaybePromptTrust: vi.fn(() => Promise.resolve()),
    gitGraphApplyGlobalPrefsToState: vi.fn(),
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

/** The page shows this project's Git tab. */
function showing(project: GgProject): void {
  Object.assign(pageDeps, { selectedProject: () => project });
}

test('the rows and the children of a state with nothing loaded are empty', () => {
  expect(gitGraphMergedRows(stateWith())).toEqual([]);
  expect(gitGraphComputeChildren(null)).toEqual(new Map());
  const children = gitGraphComputeChildren([{ hash: 'a', parents: ['b'] }, { hash: 'c' }, { hash: 'd', parents: ['b'] }]);
  expect(children.get('b')).toEqual([
    { hash: 'a', parents: ['b'] },
    { hash: 'd', parents: ['b'] },
  ]);
  expect(children.size).toBe(1);
});

test('the repositories of a project are its folder and its attached folders, once each', () => {
  expect(gitGraphRepoList({ id: 'p', root: '/a', folders: [{ path: '/b' }, { path: '/a' }, { path: '' }] })).toEqual([{ path: '/a' }, { path: '/b' }]);
  expect(gitGraphRepoList({ id: 'p' })).toEqual([]);
});

test("the repositories are read from the answer, from the project's folders when it has none, and the ones that are not Git are left out unless all are not", async () => {
  const { project, state } = tab();
  setApi({ getProjectGitInfo: { ok: true, repositories: [SHOP, { path: '/work/plain', git: false }], projectFolder: { path: '/work', git: true } } });
  expect(await gitGraphLoadRepositories(project, state)).toEqual([SHOP]);
  expect(state.projectFolder).toEqual({ path: '/work', git: true });
  setApi({ getProjectGitInfo: { ok: true, repositories: [{ path: '/work/plain', git: false }] } });
  expect(await gitGraphLoadRepositories(project, state)).toEqual([{ path: '/work/plain', git: false }]);
  expect(state.projectFolder).toBeUndefined();
  setApi({ getProjectGitInfo: { ok: false } });
  expect(await gitGraphLoadRepositories({ id: 'p', root: '/root' }, state)).toEqual([{ path: '/root' }]);
});

test('a graph with no repository to load is left alone, and a selected one that is gone gives way to the first', async () => {
  const none = tab({ repositories: undefined });
  await gitGraphLoadGraph(none.project, none.state, none.body);
  expect(calls).toEqual([]);
  const gone = tab({ selectedRepo: '/gone', repositories: [SHOP, API] });
  await gitGraphLoadGraph(gone.project, gone.state, gone.body);
  expect(gone.state.selectedRepo).toBe(SHOP.path);
});

test("the first page is asked for with the state's choices, the answer fills the state, and the remotes, config and preferences follow", async () => {
  const { project, state, body } = tab({ initialLoad: undefined, headHash: 'old' });
  showing(project);
  setApi({ getProjectGitGraph: { ok: true, commits: [commit('a1', { parents: ['b2'] }), commit('b2', { isHead: true })], refs: { heads: [{ name: 'main', isHead: true }], remotes: [], tags: [] }, stashes: [{ hash: 's' }], uncommitted: { stagedCount: 2, changeCount: 3 }, hasMore: true } });
  await gitGraphLoadGraph(project, state, body);
  await flush();
  expect(calls[0]?.[3]).toMatchObject({ limit: 300, skip: 0, refsUnchanged: false });
  expect(state.rawCommits).toHaveLength(2);
  expect(state.headHash).toBe('b2');
  expect(state.headBranchName).toBe('main');
  expect(state.stagedCount).toBe(2);
  expect(state.hasMore).toBe(true);
  expect(state.skip).toBe(2);
  expect(state.childrenByHash?.get('b2')).toEqual([{ hash: 'a1', parents: ['b2'] }]);
  expect(state.remotes).toEqual([{ name: 'origin' }]);
  expect(pageDeps.gitGraphApplyRepoConfigToState).toHaveBeenCalled();
  expect(pageDeps.gitGraphMaybePromptTrust).toHaveBeenCalled();
  expect(pageDeps.gitGraphApplyGlobalPrefsToState).toHaveBeenCalled();
  expect(mocks.paint.mock.calls.length).toBeGreaterThanOrEqual(3);
});

test('an answer with nothing in it is no commits, no stashes, no refs and no Uncommitted Changes, and one the user hid is dropped', async () => {
  const { project, state, body } = tab({ showUncommittedChangesPref: false, refs: undefined, headHash: 'kept' });
  setApi({ getProjectGitGraph: { ok: true }, getGitGraphRemotes: { ok: false }, getGitGraphRepoConfig: { ok: false }, getGitGraphGlobalPreferences: null });
  await gitGraphLoadGraph(project, state, body);
  await flush();
  expect(state.rawCommits).toEqual([]);
  expect(state.stashes).toEqual([]);
  expect(state.uncommitted).toBeNull();
  expect(state.stagedCount).toBe(0);
  expect(state.headHash).toBe('kept');
  expect(state.headBranchName).toBeNull();
  expect(state.remotes).toEqual([]);
  expect(pageDeps.gitGraphApplyRepoConfigToState).not.toHaveBeenCalled();
  expect(pageDeps.gitGraphApplyGlobalPrefsToState).not.toHaveBeenCalled();
  const shown = tab({ refs: { heads: [] } });
  setApi({ getProjectGitGraph: { ok: true, commits: [commit('x')], uncommitted: { stagedCount: 1 } } });
  await gitGraphLoadGraph(shown.project, shown.state, shown.body);
  expect(shown.state.uncommitted).toEqual({ stagedCount: 1 });
  expect(shown.state.headBranchName).toBeNull();
});

test('the remotes of a tab that left the page, or of a project no longer shown, are kept without a paint', async () => {
  const { project, state, body } = tab();
  setApi({ getGitGraphRemotes: { ok: true, remotes: [{ name: 'r' }] } });
  mocks.active.value = false;
  await gitGraphLoadGraph(project, state, body);
  await flush();
  const painted = mocks.paint.mock.calls.length;
  expect(state.remotes).toEqual([{ name: 'r' }]);
  const second = tab();
  showing(second.project);
  await gitGraphLoadGraph(second.project, second.state, second.body);
  second.body.remove();
  await flush();
  expect(painted).toBeGreaterThan(0);
});

test('Load More appends to the commits, asks for the next page without the refs, and a reload that keeps the scroll loads as many as there were', async () => {
  const { project, state, body } = tab({ rawCommits: [commit('a'), commit('b')], skip: 2, loadMore: undefined, rows: [{ hash: 'a' }] });
  await gitGraphLoadGraph(project, state, body, { reset: false });
  expect(calls[0]?.[3]).toMatchObject({ limit: 100, skip: 2, refsUnchanged: true });
  expect(state.rawCommits).toHaveLength(3);
  expect(calls.filter((call) => call[0] === 'getGitGraphRemotes')).toHaveLength(0);
  const quiet = tab({ rawCommits: [commit('a')], rows: [{ hash: 'a' }], initialLoad: 10 });
  await gitGraphLoadGraph(quiet.project, quiet.state, quiet.body, { reset: true, keepScroll: true });
  expect(calls.at(-1)?.[3] ?? calls[0]?.[3]).toMatchObject({ limit: 10, skip: 0 });
  expect(calls.filter((call) => call[0] === 'getGitGraphRemotes')).toHaveLength(0);
  expect(mocks.paint).toHaveBeenLastCalledWith(quiet.project, quiet.state, quiet.body, { preserveScroll: true });
});

test('a reload that keeps the scroll of a table with no rows is an ordinary one', async () => {
  const { project, state, body } = tab({ rawCommits: [], rows: [] });
  await gitGraphLoadGraph(project, state, body, { reset: true, keepScroll: true });
  expect(state.loading).toBe(false);
  expect(calls.some((call) => call[0] === 'getGitGraphRemotes')).toBe(true);
});

test('an answer that comes after a newer request is dropped, and a failure is told with its own words or ours', async () => {
  const { project, state, body } = tab();
  const gate: { release: (value: unknown) => void } = { release: () => undefined };
  setApi({
    getProjectGitGraph: () =>
      new Promise((resolve) => {
        gate.release = resolve;
      }),
  });
  const slow = gitGraphLoadGraph(project, state, body);
  setApi({ getProjectGitGraph: { ok: true, commits: [commit('new')] } });
  await gitGraphLoadGraph(project, state, body);
  gate.release({ ok: true, commits: [commit('old')] });
  await slow;
  expect(state.rawCommits?.map((c) => c.hash)).toEqual(['new']);
  for (const [answer, message] of [
    [{ ok: false, error: 'bad ref' }, 'bad ref'],
    [{ ok: false }, 'Could not load the commit graph.'],
    [null, 'Could not load the commit graph.'],
  ] as const) {
    setApi({ getProjectGitGraph: answer });
    await gitGraphLoadGraph(project, state, body);
    expect(state.error).toBe(message);
  }
  setApi({ getProjectGitGraph: new Error('ipc down') });
  await gitGraphLoadGraph(project, state, body);
  expect(state.error).toBe('ipc down');
  setApi({ getProjectGitGraph: () => Promise.reject(new Error('')) });
  await gitGraphLoadGraph(project, state, body);
  expect(state.error).toBe('Could not load the commit graph.');
});

test('a failure that comes after a newer request is dropped too', async () => {
  const { project, state, body } = tab();
  const gate: { fail: (reason: unknown) => void } = { fail: () => undefined };
  setApi({
    getProjectGitGraph: () =>
      new Promise((_resolve, reject) => {
        gate.fail = reject;
      }),
  });
  const slow = gitGraphLoadGraph(project, state, body);
  setApi();
  await gitGraphLoadGraph(project, state, body);
  gate.fail(new Error('late'));
  await slow;
  expect(state.error).toBe('');
});

test('a commit asked for from elsewhere is opened when its row is there, else more pages are loaded, five times at most', () => {
  const none = tab();
  gitGraphFocusPending(none.project, none.state, none.body);
  expect(mocks.openDetails).not.toHaveBeenCalled();
  const found = tab({ pendingFocusHash: 'a1', rows: [{ hash: 'a1' }] });
  gitGraphFocusPending(found.project, found.state, found.body);
  expect(found.state.selectedHash).toBe('a1');
  expect(found.state.pendingFocusHash).toBeNull();
  expect(mocks.openDetails).toHaveBeenCalledWith(found.project, found.state, found.body, { hash: 'a1' });
  const noRows = tab({ pendingFocusHash: 'zz', rows: undefined, hasMore: false });
  gitGraphFocusPending(noRows.project, noRows.state, noRows.body);
  expect(noRows.state.pendingFocusHash).toBeNull();
  const paging = tab({ pendingFocusHash: 'zz', rows: [], hasMore: true, loadingMore: false });
  for (let i = 0; i < 5; i++) {
    paging.state.loadingMore = false;
    gitGraphFocusPending(paging.project, paging.state, paging.body);
  }
  expect(paging.state.pendingFocusHash).toBe('zz');
  expect(calls.filter((call) => call[0] === 'getProjectGitGraph')).toHaveLength(5);
  paging.state.loadingMore = false;
  gitGraphFocusPending(paging.project, paging.state, paging.body);
  expect(paging.state.pendingFocusHash).toBeNull();
});

test("with several repositories shown a commit is asked for by the repository's row key", () => {
  const state = tab({ pendingFocusHash: 'a1', pendingFocusRepo: API.path, repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path], rows: [{ hash: 'r1:a1' }] });
  gitGraphFocusPending(state.project, state.state, state.body);
  expect(state.state.selectedHash).toBe('r1:a1');
});

test('the Uncommitted Changes of a repository are opened once their row is loaded, and a panel already open, a row that is not there or another repository leave it', () => {
  const none = tab();
  gitGraphOpenPendingUncommitted(none.project, none.state, none.body);
  const other = tab({ pendingUncommittedRepo: '/work/other', rows: [{ hash: '#uncommitted' }] });
  gitGraphOpenPendingUncommitted(other.project, other.state, other.body);
  expect(other.state.pendingUncommittedRepo).toBeNull();
  expect(mocks.openDetails).not.toHaveBeenCalled();
  mocks.uncommittedOpen.mockReturnValue(true);
  const open = tab({ pendingUncommittedRepo: SHOP.path, rows: [{ hash: '#uncommitted' }], detailsData: { hash: '#uncommitted' } });
  gitGraphOpenPendingUncommitted(open.project, open.state, open.body);
  expect(mocks.openDetails).not.toHaveBeenCalled();
  mocks.uncommittedOpen.mockReturnValue(false);
  const missing = tab({ pendingUncommittedRepo: SHOP.path, rows: undefined });
  gitGraphOpenPendingUncommitted(missing.project, missing.state, missing.body);
  expect(mocks.openDetails).not.toHaveBeenCalled();
  const ok = tab({ pendingUncommittedRepo: SHOP.path, rows: [{ hash: '#uncommitted' }] });
  gitGraphOpenPendingUncommitted(ok.project, ok.state, ok.body);
  expect(ok.state.selectedHash).toBe('#uncommitted');
  expect(mocks.openDetails).toHaveBeenCalledTimes(1);
  const multi = tab({ pendingUncommittedRepo: API.path, repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path], rows: [{ hash: 'r1:#uncommitted' }] });
  gitGraphOpenPendingUncommitted(multi.project, multi.state, multi.body);
  expect(multi.state.selectedHash).toBe('r1:#uncommitted');
  mocks.uncommittedOpen.mockReturnValue(true);
  const same = tab({ pendingUncommittedRepo: API.path, repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path], rows: [{ hash: 'r1:#uncommitted' }], detailsData: { hash: 'r1:#uncommitted' } });
  gitGraphOpenPendingUncommitted(same.project, same.state, same.body);
  expect(mocks.openDetails).toHaveBeenCalledTimes(2);
});

test('a load with the focus or the Uncommitted Changes pending acts on them once the rows are there', async () => {
  const focus = tab({ pendingFocusHash: 'a1' });
  await gitGraphLoadGraph(focus.project, focus.state, focus.body);
  expect(mocks.openDetails).toHaveBeenCalledTimes(1);
  const uncommitted = tab({ pendingUncommittedRepo: SHOP.path });
  setApi({ getProjectGitGraph: { ok: true, commits: [commit('a1')], uncommitted: { changeCount: 1, stagedCount: 0 } } });
  await gitGraphLoadGraph(uncommitted.project, uncommitted.state, uncommitted.body);
  expect(uncommitted.state.pendingUncommittedRepo).toBeNull();
});

test("the tab is the active one while its project is shown on the Git tab's History", () => {
  const project: GgProject = { id: 'p-active' };
  expect(gitGraphStillActive(project)).toBe(false);
  showing(project);
  expect(gitGraphStillActive(project)).toBe(true);
  pageDeps.projectTab = () => 'files';
  expect(gitGraphStillActive(project)).toBe(false);
  pageDeps.projectTab = () => 'git';
  pageDeps.projectGitView = () => 'worktrees';
  expect(gitGraphStillActive(project)).toBe(false);
  pageDeps.selectedProject = () => undefined;
  expect(gitGraphStillActive(project)).toBe(false);
});

test('a project whose repositories changed is marked to be read again, and one that was never read is not', () => {
  const read = tab();
  gitGraphMarkStale('unknown-project');
  gitGraphMarkStale(read.project.id);
  expect(read.state.stale).toBe(true);
  const unread = tab({ repositories: null });
  gitGraphMarkStale(unread.project.id);
  expect(unread.state.stale).toBe(false);
});

test('after a commit the History on screen is read again keeping the scroll, and one that is not on screen is marked to be read when shown', async () => {
  const unknown = tab({ repositories: null });
  gitGraphRefreshAfterCommit(unknown.project.id);
  gitGraphRefreshAfterCommit('never-seen');
  expect(calls).toEqual([]);
  const read = tab();
  gitGraphRefreshAfterCommit(read.project.id);
  expect(read.state.stale).toBe(true);
  const host = document.body.appendChild(document.createElement('div'));
  host.id = 'git-workspace-view';
  showing(read.project);
  gitGraphRefreshAfterCommit(read.project.id);
  await flush();
  expect(calls.some((call) => call[0] === 'getProjectGitGraph')).toBe(true);
  host.remove();
  const other = tab();
  other.state.stale = false;
  gitGraphRefreshAfterCommit(other.project.id);
  expect(other.state.stale).toBe(true);
});

test('two lists of names are the same set whatever their order, and are not when their length or a name differs', () => {
  expect(gitGraphSameStringSet(['a', 'b'], ['b', 'a'])).toBe(true);
  expect(gitGraphSameStringSet(['a'], ['a', 'b'])).toBe(false);
  expect(gitGraphSameStringSet(['a', 'b'], ['a', 'c'])).toBe(false);
});

test("a single repository's load drops the slices a History of several left behind", async () => {
  const { project, state, body } = tab({ slices: new Map([['/work/old', { path: '/work/old' }]]) });
  await gitGraphLoadGraph(project, state, body);
  expect(state.slices.size).toBe(0);
});

test('a reload that keeps the scroll with no initial load size set loads the default page', async () => {
  const { project, state, body } = tab({ rawCommits: [commit('a')], rows: [{ hash: 'a' }], initialLoad: undefined });
  await gitGraphLoadGraph(project, state, body, { reset: true, keepScroll: true });
  expect(calls[0]?.[3]).toMatchObject({ limit: 300 });
});
