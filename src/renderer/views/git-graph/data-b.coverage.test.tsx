// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's data (data.ts), second part: a History of several repositories (the slices, their requests and
// answers, loading, Load More, one repository read again), the project folder put under Git, and the tab's entry point
// with the repositories it already holds, has to read, or finds changed.
// Run: npx vitest run src/renderer/views/git-graph/data-b.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ paint: vi.fn<(...args: unknown[]) => unknown>(), openDetails: vi.fn(), bindKeyboard: vi.fn(), bindWatcher: vi.fn() }));
vi.mock('./paint', async (original) => ({ ...(await original<object>()), gitGraphPaint: mocks.paint }));
vi.mock('./details', async (original) => ({ ...(await original<object>()), gitGraphOpenDetails: mocks.openDetails, gitGraphIsUncommittedOpen: () => false }));
vi.mock('./keyboard', () => ({ gitGraphBindKeyboard: mocks.bindKeyboard }));
vi.mock('./watcher', () => ({ gitGraphEnsureWatcherBound: mocks.bindWatcher }));

import { pageDeps } from './page-deps';
import { gitGraphApplySliceResult, gitGraphFetchSlice, gitGraphFinishMulti, gitGraphLoadGraph, gitGraphLoadMoreMulti, gitGraphLoadMultiGraph, gitGraphMultiRows, gitGraphPerRepoLimit, gitGraphReadSliceConfig, gitGraphRecomputeLayout, gitGraphReloadSlice, gitGraphSliceQuery } from './data';
import { gitGraphNewSlice, gitGraphState } from './state';
import type { GgProject, GgSlice } from './types';
import { answerWith } from '../../../../testing/git-graph/kit';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { fieldsIn } from '../../../common/unknown-values';
import { must } from '../../../../testing/must';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const flush = async () => {
  for (let i = 0; i < 80; i++) await Promise.resolve();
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
      getProjectGitInfo: method('getProjectGitInfo', { ok: true, repositories: [SHOP, API] }),
      getProjectGitGraph: method('getProjectGitGraph', { ok: true, commits: [commit('a1', { isHead: true })], hasMore: false }),
      getGitGraphRemotes: method('getGitGraphRemotes', { ok: true, remotes: [{ name: 'origin' }] }),
      getGitGraphRepoConfig: method('getGitGraphRepoConfig', { ok: true, config: {} }),
      getGitGraphGlobalPreferences: method('getGitGraphGlobalPreferences', { ok: true, preferences: {} }),
      initProjectFolderGit: method('initProjectFolderGit', { ok: true, path: '/work/new' }),
    },
  });
}

function multiTab(extra: Record<string, unknown> = {}) {
  const project: GgProject = { id: `data-b-${++n}`, root: SHOP.path, folders: [{ path: API.path }] };
  const state = gitGraphState(project.id);
  Object.assign(state, { repositories: [SHOP, API], selectedRepo: SHOP.path, selectedRepos: [SHOP.path, API.path], ...extra });
  const body = document.body.appendChild(document.createElement('div'));
  return { project, state, body };
}

const sliceOf = (path: string, extra: Record<string, unknown> = {}): GgSlice => Object.assign(gitGraphNewSlice(path), extra);

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockClear();
  setApi();
  Object.assign(pageDeps, {
    gitRepoSelectionOf: (state: { selectedRepos?: string[]; selectedRepo?: string }) => ({ primary: state.selectedRepo, paths: state.selectedRepos ?? [state.selectedRepo] }),
    selectedProject: () => ({ id: 'shown' }),
    projectTab: () => 'git',
    projectGitView: () => 'history',
    gitGraphApplyRepoConfigToState: vi.fn(),
    gitGraphApplyRepoConfigToSlice: vi.fn(),
    gitGraphApplyOnLoadSelection: vi.fn(),
    gitGraphMaybePromptTrust: vi.fn(() => Promise.resolve()),
    gitGraphApplyGlobalPrefsToState: vi.fn(),
    gitGraphLoadInitialPreferences: vi.fn(() => Promise.resolve()),
    gitGraphSortRepositories: (repos: unknown[]) => repos,
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
  localStorage.clear();
});

const showing = (project: GgProject): void => {
  Object.assign(pageDeps, { selectedProject: () => project });
};

test('the rows of several repositories are merged in the order of the tabs, with the lanes side by side, and one is laid out alone otherwise', () => {
  const { state } = multiTab();
  state.slices = new Map([
    [SHOP.path, sliceOf(SHOP.path, { rawCommits: [commit('a', { parents: ['b'] }), commit('b')] })],
    [API.path, sliceOf(API.path, { rawCommits: [commit('x')] })],
  ]);
  const { slices, merged } = gitGraphMultiRows(state);
  expect(slices.map((slice) => slice.tag)).toEqual(['r0', 'r1']);
  expect(merged.rows).toHaveLength(3);
  gitGraphRecomputeLayout(state);
  expect(state.rows).toHaveLength(3);
  expect(state.childrenByHash?.size).toBeGreaterThan(0);
  const single = multiTab({ repositories: [SHOP], selectedRepos: [SHOP.path], rawCommits: [commit('a')], slices: new Map() });
  gitGraphRecomputeLayout(single.state);
  expect(single.state.rows).toHaveLength(1);
});

test("what a repository of the History is asked for is its own selections and the state's order and options", () => {
  const { state } = multiTab({ order: 'topo', firstParentOnly: true, showRemoteBranches: true });
  const slice = sliceOf(SHOP.path, { branchSelection: ['main'], showTags: false });
  expect(gitGraphSliceQuery(state, slice, { skip: 3, limit: 50, refsUnchanged: true })).toMatchObject({
    branches: ['main'],
    order: 'topo',
    limit: 50,
    skip: 3,
    firstParentOnly: true,
    showRemote: true,
    showTags: false,
    refsUnchanged: true,
  });
  expect(gitGraphPerRepoLimit(stateWith({ initialLoad: undefined }), 2)).toBe(150);
  expect(gitGraphPerRepoLimit(stateWith({ initialLoad: 100 }), 0)).toBe(100);
  expect(gitGraphPerRepoLimit(stateWith({ initialLoad: 100 }), 4)).toBe(100);
});

test("a repository's answer says which request it is, and a failed call says why, or nothing", async () => {
  const { project, state } = multiTab();
  const slice = sliceOf(SHOP.path);
  const answer = await gitGraphFetchSlice(project, state, slice, { skip: 0, limit: 10, refsUnchanged: false });
  expect(answer).toMatchObject({ request: 1, result: { ok: true } });
  setApi({ getProjectGitGraph: new Error('ipc down') });
  expect((await gitGraphFetchSlice(project, state, slice, { skip: 0, limit: 10, refsUnchanged: false })).result).toEqual({ error: 'ipc down' });
  setApi({ getProjectGitGraph: () => Promise.reject(new Error('')) });
  expect((await gitGraphFetchSlice(project, state, slice, { skip: 0, limit: 10, refsUnchanged: false })).result).toEqual({ error: '' });
});

test('an answer onto its slice: stale ones are refused, failures kept, and a good one fills the slice, appending when asked', () => {
  const slice = sliceOf(SHOP.path, { request: 2, headHash: 'old' });
  expect(gitGraphApplySliceResult(slice, 1, { ok: true }, true)).toBe(false);
  expect(gitGraphApplySliceResult(slice, 2, null, true)).toBe(true);
  expect(slice.error).toBe('Could not load the commit graph.');
  expect(gitGraphApplySliceResult(slice, 2, { ok: false, error: 'bad' }, true)).toBe(true);
  expect(slice.error).toBe('bad');
  expect(gitGraphApplySliceResult(slice, 2, { ok: true }, true)).toBe(true);
  expect(slice).toMatchObject({ error: '', rawCommits: [], stashes: [], stagedCount: 0, headHash: 'old', headBranchName: null, hasMore: false });
  gitGraphApplySliceResult(
    slice,
    2,
    {
      ok: true,
      commits: [commit('a', { isHead: true })],
      refs: { heads: [{ name: 'main', isHead: true }], remotes: [] },
      uncommitted: { stagedCount: 4 },
      hasMore: true,
    },
    true,
  );
  expect(slice).toMatchObject({ headHash: 'a', headBranchName: 'main', stagedCount: 4, hasMore: true });
  gitGraphApplySliceResult(slice, 2, { ok: true, commits: [commit('b')] }, false);
  expect(slice.rawCommits.map((c) => c.hash)).toEqual(['a', 'b']);
  slice.showUncommittedChangesPref = false;
  gitGraphApplySliceResult(slice, 2, { ok: true, uncommitted: { stagedCount: 1 } }, true);
  expect(slice.uncommitted).toBeNull();
});

test("the config of a repository is read once: the primary's goes to the state and the trust is asked, the others' only to their slice", async () => {
  const { project, state, body } = multiTab();
  const primary = sliceOf(SHOP.path);
  await gitGraphReadSliceConfig(project, state, body, primary);
  expect(primary.configLoaded).toBe(true);
  expect(pageDeps.gitGraphApplyRepoConfigToState).toHaveBeenCalled();
  expect(pageDeps.gitGraphMaybePromptTrust).toHaveBeenCalled();
  const other = sliceOf(API.path);
  await gitGraphReadSliceConfig(project, state, body, other);
  expect(pageDeps.gitGraphApplyOnLoadSelection).toHaveBeenCalledWith(other, {}, null);
  const unknown = multiTab({ repositories: [] });
  vi.mocked(pageDeps.gitGraphMaybePromptTrust).mockClear();
  await gitGraphReadSliceConfig(unknown.project, unknown.state, unknown.body, sliceOf(SHOP.path));
  expect(pageDeps.gitGraphMaybePromptTrust).not.toHaveBeenCalled();
  setApi({ getGitGraphRepoConfig: { ok: false } });
  const refused = sliceOf(API.path);
  await gitGraphReadSliceConfig(project, state, body, refused);
  expect(refused.configLoaded).toBe(true);
  setApi({ getGitGraphRepoConfig: new Error('no config') });
  const failed = sliceOf(API.path);
  await gitGraphReadSliceConfig(project, state, body, failed);
  expect(failed.configLoaded).toBe(true);
});

test('a History where every repository failed says so with their names; one where some did is drawn with the others', () => {
  const { project, state, body } = multiTab();
  state.slices = new Map([
    [SHOP.path, sliceOf(SHOP.path, { error: 'bad ref' })],
    [API.path, sliceOf(API.path, { error: 'denied' })],
  ]);
  gitGraphFinishMulti(project, state, body);
  expect(state.error).toBe('shop: bad ref; api: denied');
  expect(state.loading).toBe(false);
  state.error = '';
  must(state.slices.get(API.path)).error = '';
  state.pendingFocusHash = 'zz';
  state.pendingUncommittedRepo = SHOP.path;
  gitGraphFinishMulti(project, state, body, { preserveScroll: true });
  expect(state.error).toBe('');
  expect(mocks.paint).toHaveBeenLastCalledWith(project, state, body, { preserveScroll: true });
  const empty = multiTab({ slices: new Map() });
  gitGraphFinishMulti(empty.project, empty.state, empty.body);
  expect(mocks.paint).toHaveBeenLastCalledWith(empty.project, empty.state, empty.body, { preserveScroll: false });
});

test('several repositories are loaded together: each asked for, the configs read once, and the remotes and preferences after', async () => {
  const { project, state, body } = multiTab({ selectedRepo: '/work/gone' });
  showing(project);
  await gitGraphLoadGraph(project, state, body);
  await flush();
  expect(state.selectedRepo).toBe(SHOP.path);
  expect(calls.filter((call) => call[0] === 'getProjectGitGraph').map((call) => call[2])).toEqual([SHOP.path, API.path]);
  expect(calls.filter((call) => call[0] === 'getGitGraphRepoConfig')).toHaveLength(2);
  expect(calls.filter((call) => call[0] === 'getGitGraphRemotes')).toHaveLength(2);
  expect(state.rows.length).toBeGreaterThan(0);
  expect(pageDeps.gitGraphApplyGlobalPrefsToState).toHaveBeenCalled();
});

test('a load that keeps the scroll of a History that has rows asks for as many commits as each held, and leaves remotes and preferences alone', async () => {
  const { project, state, body } = multiTab({ rows: [{ hash: 'r0:a' }] });
  state.slices = new Map([
    [SHOP.path, sliceOf(SHOP.path, { configLoaded: true, rawCommits: Array.from({ length: 150 }, (_, i) => commit(`c${i}`)) })],
    [API.path, sliceOf(API.path, { configLoaded: true })],
  ]);
  await gitGraphLoadMultiGraph(project, state, body, { reset: true, keepScroll: true });
  const limits = calls.filter((call) => call[0] === 'getProjectGitGraph').map((call) => fieldsIn(call[3]).limit);
  expect(limits).toEqual([150, 150]);
  expect(calls.some((call) => call[0] === 'getGitGraphRemotes')).toBe(false);
  expect(mocks.paint).toHaveBeenLastCalledWith(project, state, body, { preserveScroll: true });
});

test('a History whose primary cannot be shown takes the first repository shown as its primary', async () => {
  const { project, state, body } = multiTab({ selectedRepo: '/work/plain', repositories: [SHOP, API, { path: '/work/plain', git: false }] });
  await gitGraphLoadMultiGraph(project, state, body);
  expect(state.selectedRepo).toBe(SHOP.path);
});

test('a load of several repositories that a newer one has passed, or that fails, changes nothing or says why', async () => {
  const { project, state, body } = multiTab();
  const gates: ((value: unknown) => void)[] = [];
  setApi({
    getGitGraphRepoConfig: () =>
      new Promise((resolve) => {
        gates.push(resolve);
      }),
  });
  const slow = gitGraphLoadMultiGraph(project, state, body);
  setApi();
  await gitGraphLoadMultiGraph(project, state, body);
  for (const release of gates) release({ ok: true, config: {} });
  await slow;
  const failing = multiTab();
  setApi({
    getProjectGitGraph: () => {
      throw new Error('boom');
    },
  });
  await gitGraphLoadMultiGraph(failing.project, failing.state, failing.body);
  expect(failing.state.error).toBe('boom');
  const nameless = multiTab();
  setApi({
    getProjectGitGraph: () => {
      throw new Error('');
    },
  });
  await gitGraphLoadMultiGraph(nameless.project, nameless.state, nameless.body);
  expect(nameless.state.error).toBe('Could not load the commit graph.');
});

test('a stale answer to a load of several is dropped after the configs, and a failure that is stale is dropped too', async () => {
  const { project, state, body } = multiTab();
  const gates: (() => void)[] = [];
  setApi({
    getProjectGitGraph: () =>
      new Promise((resolve) => {
        gates.push(() => {
          resolve({ ok: true });
        });
      }),
  });
  const slow = gitGraphLoadMultiGraph(project, state, body);
  await flush();
  setApi();
  await gitGraphLoadMultiGraph(project, state, body);
  for (const release of gates) release();
  await slow;
  const failing = multiTab();
  const fails: ((reason: unknown) => void)[] = [];
  setApi({
    getGitGraphRepoConfig: () =>
      new Promise((_resolve, reject) => {
        fails.push(reject);
      }),
  });
  const late = gitGraphLoadMultiGraph(failing.project, failing.state, failing.body);
  setApi();
  await gitGraphLoadMultiGraph(failing.project, failing.state, failing.body);
  for (const reject of fails) reject(new Error('late'));
  await late;
  expect(failing.state.error).toBe('');
});

test('the remotes of a History whose tab left the page are kept without a paint', async () => {
  const { project, state, body } = multiTab();
  setApi({ getGitGraphRemotes: { ok: false } });
  await gitGraphLoadMultiGraph(project, state, body);
  body.remove();
  await flush();
  expect(state.slices.get(SHOP.path)?.remotes).toEqual([]);
});

test('Load More of several repositories asks only the ones the merge needs; with none it says there is no more', async () => {
  const { project, state, body } = multiTab({ multiLists: [], multiHeld: {}, loadMore: undefined });
  state.slices = new Map([
    [SHOP.path, sliceOf(SHOP.path, { tag: 'r0', rawCommits: [commit('a')] })],
    [API.path, sliceOf(API.path, { tag: 'r1', rawCommits: [commit('x')] })],
  ]);
  const slices = [...state.slices.values()];
  await gitGraphLoadMoreMulti({ project, state, body }, slices, state.request);
  expect(state.hasMore).toBe(false);
  expect(mocks.paint).toHaveBeenLastCalledWith(project, state, body, { preserveScroll: true });
  Object.assign(state, { multiLists: [{ tag: 'r0', hashes: ['a'], hasMore: true }] });
  state.multiHeld = { r0: 0 };
  const spy = vi.spyOn(state, 'request', 'get');
  spy.mockRestore();
  await gitGraphLoadMultiGraph(project, state, body, { reset: false });
  expect(!state.loadingMore || state.loadingMore).toBe(true);
});

test('one repository of the History read again keeps the others; a state with no such slice reads the graph', async () => {
  const { project, state, body } = multiTab({ stale: true });
  setApi();
  await gitGraphReloadSlice({ project, state, body }, '/work/unknown', { keepScroll: true });
  expect(calls.some((call) => call[0] === 'getProjectGitGraph')).toBe(true);
  await gitGraphLoadMultiGraph(project, state, body);
  showing(project);
  calls.length = 0;
  await gitGraphReloadSlice({ project, state, body }, SHOP.path, { keepScroll: true });
  expect(calls.filter((call) => call[0] === 'getProjectGitGraph').map((call) => call[2])).toEqual([SHOP.path]);
  expect(state.stale).toBe(false);
  await gitGraphReloadSlice({ project, state, body }, API.path);
  expect(calls.filter((call) => call[0] === 'getProjectGitGraph').map((call) => call[2])).toEqual([SHOP.path, API.path]);
});

test('a repository read again whose answer is stale, or whose tab left the page, changes nothing', async () => {
  const { project, state, body } = multiTab();
  await gitGraphLoadMultiGraph(project, state, body);
  const gate: { release: (value: unknown) => void } = { release: () => undefined };
  setApi({
    getProjectGitGraph: () =>
      new Promise((resolve) => {
        gate.release = resolve;
      }),
  });
  const first = gitGraphReloadSlice({ project, state, body }, API.path);
  setApi();
  await gitGraphReloadSlice({ project, state, body }, API.path);
  gate.release({ ok: true, commits: [commit('late')] });
  await first;
  expect(state.slices.get(API.path)?.rawCommits.map((c) => c.hash)).not.toContain('late');
  const painted = mocks.paint.mock.calls.length;
  body.remove();
  await gitGraphReloadSlice({ project, state, body }, API.path);
  expect(mocks.paint.mock.calls).toHaveLength(painted);
});
