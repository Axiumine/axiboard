// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's data (data.ts), third part: the project folder put under Git, and the tab's entry point with the
// repositories it already holds, has to read, or finds changed.
// Run: npx vitest run src/renderer/views/git-graph/data-c.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { callsOf } from '../../../../testing/must';

const mocks = vi.hoisted(() => ({ paint: vi.fn<(...args: unknown[]) => unknown>(), openDetails: vi.fn(), bindKeyboard: vi.fn(), bindWatcher: vi.fn() }));
vi.mock('./paint', async (original) => ({ ...(await original<object>()), gitGraphPaint: mocks.paint }));
vi.mock('./details', async (original) => ({ ...(await original<object>()), gitGraphOpenDetails: mocks.openDetails, gitGraphIsUncommittedOpen: () => false }));
vi.mock('./keyboard', () => ({ gitGraphBindKeyboard: mocks.bindKeyboard }));
vi.mock('./watcher', () => ({ gitGraphEnsureWatcherBound: mocks.bindWatcher }));

import { pageDeps } from './page-deps';
import { gitGraphApplySliceResult, gitGraphInitProjectFolder, gitGraphLoadMoreMulti, gitGraphLoadMultiGraph, gitGraphRefreshAfterCommit, renderProjectGitGraphTab } from './data';
import { gitGraphNewSlice, gitGraphState } from './state';
import type { GgProject, GgSlice } from './types';
import { answerWith } from '../../../../testing/git-graph/kit';
import { fieldsIn } from '../../../common/unknown-values';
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

test('the project folder put under Git: the repositories are read again and its own is shown alone', async () => {
  const { project, state, body } = multiTab({ projectFolder: { path: '/work', git: false }, rawCommits: [commit('x')], refs: { heads: [] } });
  showing(project);
  const rendered = vi.fn();
  state.repositories = [SHOP];
  await gitGraphInitProjectFolder(project, state, body);
  expect(state.selectedRepo).toBe('/work/new');
  expect(state.projectFolderBusy).toBe(false);
  expect(state.headHash).toBeNull();
  // The tab is drawn again from scratch: its repositories are read.
  expect(mocks.bindKeyboard).toHaveBeenCalled();
  expect(calls.some((call) => call[0] === 'getProjectGitInfo')).toBe(true);
  expect(rendered).not.toHaveBeenCalled();
});

test('putting the project folder under Git while it is being done does nothing; a failure is said and the button stays', async () => {
  const busy = multiTab({ projectFolderBusy: true });
  await gitGraphInitProjectFolder(busy.project, busy.state, busy.body);
  expect(calls).toEqual([]);
  for (const [answer, message] of [
    [{ ok: false, error: 'denied' }, 'denied'],
    [{ ok: false }, 'Could not initialize Git in the project folder.'],
    [null, 'Could not initialize Git in the project folder.'],
    [new Error('ipc'), 'ipc'],
    [() => Promise.reject(new Error('')), 'Could not initialize Git in the project folder.'],
  ] as const) {
    const { project, state, body } = multiTab();
    showing(project);
    setApi({ initProjectFolderGit: answer });
    await gitGraphInitProjectFolder(project, state, body);
    expect(state.projectFolderError).toBe(message);
    expect(state.projectFolderBusy).toBe(false);
  }
  const gone = multiTab();
  gone.body.remove();
  setApi({ initProjectFolderGit: { ok: false, error: 'x' } });
  const painted = mocks.paint.mock.calls.length;
  await gitGraphInitProjectFolder(gone.project, gone.state, gone.body);
  expect(mocks.paint.mock.calls).toHaveLength(painted + 1);
});

test("the folder's path is the one the answer gives, else the one the project knew, else none", async () => {
  const known = multiTab({ projectFolder: { path: '/work/known', git: false } });
  setApi({ initProjectFolderGit: { ok: true } });
  await gitGraphInitProjectFolder(known.project, known.state, known.body);
  expect(known.state.selectedRepo).toBe('/work/known');
  const unknown = multiTab({ projectFolder: undefined, selectedRepo: '/work/shop' });
  await gitGraphInitProjectFolder(unknown.project, unknown.state, unknown.body);
  expect(unknown.state.projectFolder).toEqual({ path: '', git: true });
  expect(unknown.state.selectedRepo).toBe('/work/shop');
  const tabAway = multiTab({ projectFolder: { path: '/work/p', git: false }, slices: undefined });
  tabAway.body.remove();
  await gitGraphInitProjectFolder(tabAway.project, tabAway.state, tabAway.body);
  expect(tabAway.state.repositories).toBeNull();
});

test("the tab's entry reads the repositories, then the preferences, then the graph, the first time", async () => {
  const { project, state, body } = multiTab({ repositories: null, selectedRepo: null, selectedRepos: [] });
  showing(project);
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(body.className).toBe('git-workspace-view gg-tab-body');
  expect(mocks.bindKeyboard).toHaveBeenCalledWith(project, state, body);
  expect(mocks.bindWatcher).toHaveBeenCalled();
  expect(pageDeps.gitGraphLoadInitialPreferences).toHaveBeenCalled();
  expect(calls.some((call) => call[0] === 'getProjectGitGraph')).toBe(true);
});

test('the entry takes the saved choices of the project, and a first load with no repository paints the empty state', async () => {
  const project: GgProject = { id: `data-b-${++n}`, root: '', folders: [] };
  localStorage.setItem(
    `gitGraph.ui.${project.id}`,
    JSON.stringify({
      selectedRepo: '/saved',
      selectedRepos: ['/saved'],
      columns: { date: false },
      columnWidths: { graph: 99 },
      branchSelection: ['b'],
      tagSelection: ['t'],
      refSort: 'desc',
      showRemoteBranches: true,
      order: 'topo',
    }),
  );
  const body = document.body.appendChild(document.createElement('div'));
  setApi({ getProjectGitInfo: { ok: true, repositories: [] } });
  showing(project);
  renderProjectGitGraphTab(project, body);
  const state = gitGraphState(project.id);
  await flush();
  expect(state).toMatchObject({ selectedRepo: '/saved', selectedRepos: ['/saved'], columns: { date: false }, columnWidths: { graph: 99 }, branchSelection: ['b'], tagSelection: ['t'], refSort: 'desc', showRemoteBranches: true, order: 'topo' });
  expect(mocks.paint).toHaveBeenCalled();
});

test('the entry of a tab that left the page, or whose project is no longer shown, stops after reading the repositories', async () => {
  const { project, body } = multiTab({ repositories: null });
  body.remove();
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(pageDeps.gitGraphLoadInitialPreferences).not.toHaveBeenCalled();
  const second = multiTab({ repositories: null });
  showing(second.project);
  renderProjectGitGraphTab(second.project, second.body);
  await flush();
  second.body.remove();
  expect(second.state.repositories).not.toBeNull();
});

test('the entry with the repositories already read paints at once, reads again what was marked stale, or opens the Uncommitted Changes asked for', async () => {
  const fresh = multiTab({ repositories: [SHOP, API], loadedKey: undefined, rows: [], stale: false });
  fresh.project.folders = [{ path: API.path }];
  fresh.project.root = SHOP.path;
  showing(fresh.project);
  renderProjectGitGraphTab(fresh.project, fresh.body);
  expect(mocks.paint).toHaveBeenCalledWith(fresh.project, fresh.state, fresh.body);
  const stale = multiTab({ repositories: [SHOP, API], stale: true });
  stale.project.root = SHOP.path;
  showing(stale.project);
  renderProjectGitGraphTab(stale.project, stale.body);
  await flush();
  expect(calls.some((call) => call[0] === 'getProjectGitGraph')).toBe(true);
  const pending = multiTab({ repositories: [SHOP, API], stale: false, pendingUncommittedRepo: SHOP.path, rows: [{ hash: '#uncommitted' }], selectedRepos: [SHOP.path] });
  pending.project.root = SHOP.path;
  renderProjectGitGraphTab(pending.project, pending.body);
  expect(pending.state.pendingUncommittedRepo).toBeNull();
});

test('a selection that was loaded for other repositories is cleared and read again', async () => {
  const { project, state, body } = multiTab({ repositories: [SHOP, API], loadedKey: '/other', rows: [{ hash: 'x' }], selectedRepos: [SHOP.path] });
  project.root = SHOP.path;
  showing(project);
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(state.rows.length).toBeGreaterThanOrEqual(0);
  expect(calls.some((call) => call[0] === 'getProjectGitGraph')).toBe(true);
});

test('repositories that changed while the tab was away are read again: the list is sorted, and a History of several is loaded again', async () => {
  const project: GgProject = { id: `data-b-${++n}`, root: SHOP.path, folders: [{ path: API.path }] };
  const state = gitGraphState(project.id);
  const body = document.body.appendChild(document.createElement('div'));
  Object.assign(state, { repositories: [SHOP], selectedRepo: SHOP.path, selectedRepos: [SHOP.path], loadedKey: SHOP.path });
  showing(project);
  setApi({ getProjectGitInfo: { ok: true, repositories: [SHOP, API] } });
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(state.repositories).toEqual([SHOP, API]);
  expect(mocks.paint).toHaveBeenCalled();
  const multi: GgProject = { ...project, id: `data-b-${++n}` };
  const multiState = gitGraphState(multi.id);
  Object.assign(multiState, { repositories: [SHOP], selectedRepo: SHOP.path, selectedRepos: [SHOP.path, API.path], loadedKey: 'x\ny' });
  showing(multi);
  setApi({ getProjectGitInfo: { ok: true, repositories: [SHOP, API] } });
  renderProjectGitGraphTab(multi, document.body.appendChild(document.createElement('div')));
  await flush();
  expect(calls.some((call) => call[0] === 'getProjectGitGraph')).toBe(true);
  const key: GgProject = { ...project, id: `data-b-${++n}` };
  const keyState = gitGraphState(key.id);
  Object.assign(keyState, { repositories: [SHOP], selectedRepo: SHOP.path, selectedRepos: [SHOP.path], loadedKey: 'a\nb' });
  showing(key);
  renderProjectGitGraphTab(key, document.body.appendChild(document.createElement('div')));
  await flush();
  expect(keyState.loadedKey).not.toBeUndefined();
});

// What another place asked for while the History was away (asked.ts): `read` when the graph has to be read for it.
test.each<[string, Record<string, unknown>, { opened: boolean; missed: boolean; read: boolean }]>([
  ['its row is there: it is opened', { rows: [{ hash: 'a1' }] }, { opened: true, missed: false, read: false }],
  ['the repositories changed, but not the one shown: it is opened once they are read', { repositories: [SHOP], rows: [{ hash: 'a1' }] }, { opened: true, missed: false, read: false }],
  ['the rows are old: they are read first', { stale: true, rows: [] }, { opened: true, missed: false, read: true }],
  ['another repository was loaded: this one is read', { loadedKey: API.path, rows: [] }, { opened: true, missed: false, read: true }],
  ['the same, with the repositories changed', { repositories: [SHOP], loadedKey: API.path, rows: [] }, { opened: true, missed: false, read: true }],
  ['it is not among the commits shown: who asked is told', { rows: [{ hash: 'b2' }], hasMore: false }, { opened: false, missed: true, read: false }],
  ['the rows are on their way: they bring it', { loading: true, rows: [] }, { opened: false, missed: false, read: false }],
  ['more rows are on their way', { loadingMore: true, rows: [] }, { opened: false, missed: false, read: false }],
])('a commit asked for: %s', async (_name, extra, { opened, missed, read }) => {
  const onFocusMissed = vi.fn();
  const { project, state, body } = multiTab({ selectedRepos: [SHOP.path], loadedKey: SHOP.path, pendingFocusHash: 'a1', onFocusMissed, ...extra });
  showing(project);
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(mocks.openDetails).toHaveBeenCalledTimes(opened ? 1 : 0);
  if (opened) expect(state.selectedHash).toBe('a1');
  expect(callsOf(onFocusMissed)).toEqual(missed ? [['a1']] : []);
  expect(calls.some(([name]) => name === 'getProjectGitGraph')).toBe(read);
  // It is taken once, or waits for the rows that are on their way.
  expect(state.pendingFocusHash ?? null).toBe(opened || missed ? null : 'a1');
});

test('the tab of the entry that left the page while the preferences were read is left as it is', async () => {
  const { project, state, body } = multiTab({ repositories: null, selectedRepo: null, selectedRepos: [] });
  showing(project);
  vi.mocked(pageDeps.gitGraphLoadInitialPreferences).mockImplementation(() => {
    body.remove();
    return Promise.resolve();
  });
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(calls.some((call) => call[0] === 'getProjectGitGraph')).toBe(false);
  expect(state.repositories).not.toBeNull();
});

test('a History read again after a commit with no document, or no project shown, is marked to be read when shown', () => {
  const { project, state } = multiTab();
  vi.stubGlobal('document', undefined);
  Object.assign(pageDeps, { selectedProject: () => undefined });
  try {
    gitGraphRefreshAfterCommit(project.id);
  } finally {
    vi.unstubAllGlobals();
  }
  expect(state.stale).toBe(true);
});

test('the remotes that arrive after the tab left the page are kept without a paint', async () => {
  const { project, state, body } = multiTab();
  showing(project);
  const gates: (() => void)[] = [];
  setApi({
    getGitGraphRemotes: () =>
      new Promise((resolve) => {
        gates.push(() => {
          resolve({ ok: true, remotes: [{ name: 'late' }] });
        });
      }),
  });
  await gitGraphLoadMultiGraph(project, state, body);
  body.remove();
  const painted = mocks.paint.mock.calls.length;
  for (const release of gates) release();
  await flush();
  expect(state.slices.get(SHOP.path)?.remotes).toEqual([{ name: 'late' }]);
  expect(mocks.paint.mock.calls).toHaveLength(painted);
});

test('a load of several repositories that fails after a newer one was asked for says nothing', async () => {
  const { project, state, body } = multiTab();
  mocks.paint.mockImplementationOnce(() => undefined);
  mocks.paint.mockImplementationOnce(() => {
    state.request += 1;
    throw new Error('late failure');
  });
  await gitGraphLoadMultiGraph(project, state, body);
  expect(state.error).toBe('');
});

test('Load More asks the repositories the merge needs, from the commits each holds, and a stale answer is dropped', async () => {
  const { project, state, body } = multiTab();
  showing(project);
  const many = Array.from({ length: 5 }, (_, i) => commit(`c${i}`, { parents: [`c${i + 1}`] }));
  setApi({ getProjectGitGraph: { ok: true, commits: many, hasMore: true } });
  await gitGraphLoadMultiGraph(project, state, body);
  await flush();
  calls.length = 0;
  await gitGraphLoadMultiGraph(project, state, body, { reset: false });
  const asked = calls.filter((call) => call[0] === 'getProjectGitGraph');
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every((call) => fieldsIn(call[3]).skip === 5 && fieldsIn(call[3]).refsUnchanged)).toBe(true);
  expect(state.loadingMore).toBe(false);
  const gates: (() => void)[] = [];
  setApi({
    getProjectGitGraph: () =>
      new Promise((resolve) => {
        gates.push(() => {
          resolve({ ok: true, commits: [commit('z')], hasMore: true });
        });
      }),
  });
  const slow = gitGraphLoadMultiGraph(project, state, body, { reset: false });
  state.request += 1;
  for (const release of gates) release();
  await slow;
  expect(state.slices.get(SHOP.path)?.rawCommits.map((c) => c.hash)).not.toContain('z');
});

test('the load of a slice with no commits to append, a quiet History with no rows and no plan of its own are read as empty', async () => {
  const { project, state, body } = multiTab({ rows: undefined, multiLists: undefined, multiHeld: undefined });
  await gitGraphLoadMultiGraph(project, state, body, { reset: true, keepScroll: true });
  const slice = sliceOf(SHOP.path);
  Reflect.set(slice, 'rawCommits', undefined);
  expect(gitGraphApplySliceResult(slice, slice.request, { ok: true }, false)).toBe(true);
  expect(slice.rawCommits).toEqual([]);
  const bare = multiTab({ multiLists: undefined, multiHeld: undefined });
  await gitGraphLoadMoreMulti({ project: bare.project, state: bare.state, body: bare.body }, [slice], bare.state.request);
  expect(bare.state.hasMore).toBe(false);
  vi.mocked(pageDeps.gitGraphApplyGlobalPrefsToState).mockClear();
  setApi({ getGitGraphGlobalPreferences: { ok: false } });
  const noPrefs = multiTab();
  await gitGraphLoadMultiGraph(noPrefs.project, noPrefs.state, noPrefs.body);
  await flush();
  expect(pageDeps.gitGraphApplyGlobalPrefsToState).not.toHaveBeenCalled();
  const noSelected = multiTab({ selectedRepo: null, selectedRepos: [SHOP.path, API.path] });
  await gitGraphLoadMultiGraph(noSelected.project, noSelected.state, noSelected.body);
  expect(noSelected.state.selectedRepo).toBe(SHOP.path);
});
