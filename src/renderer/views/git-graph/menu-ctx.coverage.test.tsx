// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's menu context (menu-ctx.ts), the cases the menus goldens leave out: the fallback dispatch, a
// state with little in it, what the context hands the menus to call, and the double click of a row of another
// repository.
// Run: npx vitest run src/renderer/views/git-graph/menu-ctx.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  loadGraph: vi.fn(() => Promise.resolve()),
  reloadSlice: vi.fn(() => Promise.resolve()),
  paint: vi.fn(),
  compareBase: vi.fn((): unknown => null),
  compareWith: vi.fn(),
  setSelecting: vi.fn(),
  toggleChecked: vi.fn(),
  openFileDiff: vi.fn(),
  openUncommittedWindow: vi.fn(),
  viewFileAtRevision: vi.fn(),
  openBranch: vi.fn(() => Promise.resolve()),
}));
vi.mock('../git-changes/branch-asked', () => ({ openBranch: mocks.openBranch }));
vi.mock('./data', () => ({ gitGraphLoadGraph: mocks.loadGraph, gitGraphReloadSlice: mocks.reloadSlice }));
vi.mock('./paint', () => ({ gitGraphPaint: mocks.paint }));
vi.mock('./table', () => ({
  gitGraphCompareBase: mocks.compareBase,
  gitGraphCompareWithSelected: mocks.compareWith,
  gitGraphSetSelecting: mocks.setSelecting,
  gitGraphToggleChecked: mocks.toggleChecked,
}));
vi.mock('./details', () => ({
  gitGraphOpenFileDiff: mocks.openFileDiff,
  gitGraphOpenUncommittedWindow: mocks.openUncommittedWindow,
  gitGraphViewFileAtRevision: mocks.viewFileAtRevision,
}));

import { pageDeps } from './page-deps';
import { gitGraphAllBranchKeys, gitGraphBuildMenuCtx, gitGraphCommitSelections, gitGraphDispatchContextMenu, gitGraphHandleDoubleClick, gitGraphPopulateTargetField, gitGraphToggleBranchKey } from './menu-ctx';
import type { GgMenuCtx } from './menu-ctx';
import type { GgTargetData } from './helpers';
import { invoke } from '../../../../testing/git-graph/kit';
import { stateWith } from '../../../../testing/git-graph/state-with';
import type { GgProject, GgState } from './types';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const project: GgProject = { id: 'p' };
const REPO = { path: '/work/shop' };

const hash40 = (id: string): string => id.repeat(40).slice(0, 40);
const stateOf = (extra: object = {}): GgState =>
  stateWith({
    rows: [],
    repositories: [REPO],
    selectedRepo: REPO.path,
    columns: { date: true },
    order: 'date',
    branchSelection: 'all',
    ...extra,
  });

/** A right-clicked target of the menus, with `fields` over one that says nothing. */
const targetOf = (fields: object): GgTargetData => Object.assign({ el: document.createElement('i'), kind: null, hash: null, refName: null, remote: null, refType: null, filePath: null }, fields);

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockClear();
  mocks.compareBase.mockReturnValue(null);
  localStorage.clear();
  Object.assign(pageDeps, {
    showContextMenu: vi.fn(),
    gitGraphPatchRepoConfig: vi.fn(() => Promise.resolve()),
    gitGraphPatchRepoConfigFor: vi.fn(() => Promise.resolve()),
    gitGraphPatchGlobalPrefs: vi.fn(() => Promise.resolve()),
    gitGraphSetFileReviewed: vi.fn(),
    gitGraphMarkFileReviewedIfActive: vi.fn(),
    gitGraphVisibleRemotes: (remotes: unknown[]) => remotes,
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'api');
});

const anchor = (attrs: Record<string, string>): HTMLElement => {
  const el = document.body.appendChild(document.createElement('div'));
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
};

test('the fallback dispatch has no menu for an element that is no target, nor for a kind with no builder', () => {
  expect(gitGraphDispatchContextMenu(document.createElement('div'), {}, null)).toBe(false);
  expect(gitGraphDispatchContextMenu(document.createElement('div'), {}, null, targetOf({ kind: 'nothing' }))).toBe(false);
  expect(pageDeps.showContextMenu).not.toHaveBeenCalled();
});

test("the fallback dispatch builds the menu of the kind, a remote branch's own for a remote ref, and shows it where asked", () => {
  const commitMenu = [{ label: 'Checkout' }];
  const remoteMenu = [{ label: 'Delete' }];
  pageDeps.gitGraphBuildCommitMenu = vi.fn(() => commitMenu);
  pageDeps.gitGraphBuildRemoteBranchMenu = vi.fn(() => remoteMenu);
  const ctx = { projectId: 'p' };
  expect(gitGraphDispatchContextMenu(document.createElement('div'), ctx, { x: 1, y: 2 }, targetOf({ kind: 'commit' }))).toBe(true);
  expect(pageDeps.showContextMenu).toHaveBeenLastCalledWith(commitMenu, { x: 1, y: 2 });
  expect(gitGraphDispatchContextMenu(document.createElement('div'), ctx, null, targetOf({ kind: 'branch', refType: 'remote' }))).toBe(true);
  expect(pageDeps.showContextMenu).toHaveBeenLastCalledWith(remoteMenu, null);
});

test("the branches the dropdown lists are the heads and the visible remotes' branches, and none for a state with no refs", () => {
  expect(gitGraphAllBranchKeys(stateOf())).toEqual([]);
  const refs = { heads: [{ name: 'main' }], remotes: [{ remote: 'origin', name: 'main' }] };
  expect(gitGraphAllBranchKeys(stateOf({ refs, repoConfig: { perRemoteVisibility: {} } }))).toEqual(['main', 'origin/main']);
});

test('a branch ticked or unticked of a single repository is saved and the graph read again; from "all" it starts from every branch', () => {
  const state = stateOf({ refs: { heads: [{ name: 'main' }, { name: 'dev' }], remotes: [] } });
  const body = document.createElement('div');
  gitGraphToggleBranchKey({ project, state, body }, 'dev', false);
  expect(state.branchSelection).toEqual(['main']);
  gitGraphToggleBranchKey({ project, state, body }, 'dev', true);
  expect(state.branchSelection).toEqual(['main', 'dev']);
  expect(pageDeps.gitGraphPatchRepoConfig).toHaveBeenLastCalledWith(project, state, { branchDropdownSelection: ['main', 'dev'] });
  expect(mocks.loadGraph).toHaveBeenCalledTimes(2);
  expect((JSON.parse(String(localStorage.getItem('gitGraph.ui.p'))) as { branchSelection: unknown }).branchSelection).toEqual(['main', 'dev']);
});

test("a selection of several repositories goes to each slice, the primary's state too, and a tag selection is not saved as a branch one", async () => {
  const slice: Record<string, unknown> = { branchSelection: 'all' };
  const state = stateOf({ slices: new Map([['/work/shop', slice]]) });
  const body = document.createElement('div');
  await gitGraphCommitSelections({ project, state, body }, 'branches', [
    { path: '/work/shop', next: ['main'] },
    { path: '/work/other', next: ['dev'] },
  ]);
  expect(slice.branchSelection).toEqual(['main']);
  expect(state.branchSelection).toEqual(['main']);
  expect(pageDeps.gitGraphPatchRepoConfigFor).toHaveBeenCalledTimes(2);
  expect(mocks.loadGraph).toHaveBeenCalledTimes(1);
  await gitGraphCommitSelections({ project, state, body }, 'tags', [{ path: '/work/other', next: 'all' }]);
  expect(pageDeps.gitGraphPatchRepoConfigFor).toHaveBeenCalledTimes(2);
  expect(mocks.reloadSlice).toHaveBeenCalledWith(expect.objectContaining({ project, state, body }), '/work/other', {});
});

test('the fields of a target are filled from what the tab holds, and a state with little in it gives the fields empty', () => {
  const ctx: GgMenuCtx = {};
  const state = stateOf({ rows: [{ hash: hash40('a'), shortHash: 'aaaaaaa', subject: 'S' }] });
  gitGraphPopulateTargetField(ctx, state, null);
  gitGraphPopulateTargetField(ctx, state, targetOf({ kind: 'commit', hash: hash40('a') }));
  expect(ctx.commit).toEqual({ hash: hash40('a'), shortHash: 'aaaaaaa', subject: 'S', parents: [], children: [] });
  const withChildren = stateOf({
    rows: [{ hash: hash40('a'), parents: [hash40('b')] }],
    childrenByHash: new Map([[hash40('a'), [{ hash: hash40('c') }, { hash: hash40('d'), parents: [hash40('a')] }]]]),
  });
  gitGraphPopulateTargetField(ctx, withChildren, targetOf({ kind: 'uncommitted', hash: hash40('a') }));
  expect(ctx.commit).toMatchObject({
    parents: [hash40('b')],
    children: [
      { hash: hash40('c'), parents: [] },
      { hash: hash40('d'), parents: [hash40('a')] },
    ],
  });
  gitGraphPopulateTargetField(ctx, state, targetOf({ kind: 'tag', refName: 'v1', hash: hash40('a') }));
  expect(ctx.tag).toEqual({ name: 'v1', hash: hash40('a'), annotated: false });
  gitGraphPopulateTargetField(ctx, state, targetOf({ kind: 'stash', hash: hash40('a') }));
  expect(ctx.stash).toEqual({ hash: hash40('a') });
  gitGraphPopulateTargetField(ctx, state, targetOf({ kind: 'link', el: undefined }));
  expect(ctx.link).toEqual({ url: '' });
  const el = document.createElement('a');
  gitGraphPopulateTargetField(ctx, state, targetOf({ kind: 'link', el }));
  expect(ctx.link).toEqual({ url: '' });
  el.setAttribute('href', 'https://example.com/x');
  gitGraphPopulateTargetField(ctx, state, targetOf({ kind: 'link', el }));
  expect(ctx.link).toEqual({ url: 'https://example.com/x' });
  const bare = Object.defineProperties(document.createElement('i'), { href: { value: 'https://example.com/prop' } });
  gitGraphPopulateTargetField(ctx, state, targetOf({ kind: 'link', el: bare }));
  expect(ctx.link).toEqual({ url: 'https://example.com/prop' });
});

test('the context a menu is given reads a state with nothing in it as empty, and hands its callbacks to the tab', () => {
  const state = stateOf({ uncommitted: {}, refs: { heads: [], tags: ['v1', { name: 'v2' }, { name: '' }], remotes: [] } });
  const body = document.createElement('div');
  const ctx = gitGraphBuildMenuCtx({ project, state, body }, REPO);
  expect(ctx).toMatchObject({
    projectId: 'p',
    folderPath: '/work/shop',
    remotes: [],
    head: { hash: null, branch: null },
    defaultBranch: 'main',
    dialogDefaults: {},
    contextMenuActionsVisibility: {},
    hasUntrackedFiles: false,
    codeReview: null,
    compareBase: null,
    tags: ['v1', 'v2'],
  });
  invoke(ctx, 'refresh');
  expect(mocks.loadGraph).toHaveBeenCalledWith(project, state, body, { reset: true });
  invoke(ctx, 'onActionError', 'bad');
  expect(state.error).toBe('bad');
  expect(mocks.paint).toHaveBeenCalledWith(project, state, body);
  invoke(ctx, 'onColumnVisibilityChange', 'author', false);
  expect(state.columns).toEqual({ date: true, author: false });
  expect(pageDeps.gitGraphPatchGlobalPrefs).toHaveBeenCalledWith(state, { columnVisibility: { date: true, author: false } });
  invoke(ctx, 'onCommitsOrderChange', 'topo');
  expect(state.order).toBe('topo');
  expect(pageDeps.gitGraphPatchRepoConfig).toHaveBeenCalledWith(project, state, { commitsOrder: 'topo' });
  invoke(ctx, 'onOpenSourceControlView');
  expect(mocks.openUncommittedWindow).toHaveBeenCalledWith(project, state, body, REPO.path);
  invoke(ctx, 'onSeeBranchChanges');
  expect(mocks.openBranch).toHaveBeenCalledWith(project.id, REPO.path);
  // A Mercurial branch has no main one it is measured from.
  expect(gitGraphBuildMenuCtx({ project: { id: 'hg:p' }, state, body }, REPO)).not.toHaveProperty('onSeeBranchChanges');
});

test('the context knows untracked files, the review in progress and the compare base of this repository', () => {
  mocks.compareBase.mockReturnValue({ hash: hash40('a') });
  const state = stateOf({ uncommitted: { changes: [{ status: 'untracked' }] }, codeReview: { key: 'k', reviewedPaths: new Set(['a']) }, checkedHashes: new Set([hash40('b')]) });
  const body = document.createElement('div');
  const ctx = gitGraphBuildMenuCtx({ project, state, body }, REPO);
  expect(ctx.hasUntrackedFiles).toBe(true);
  expect(ctx.codeReview).toEqual({ key: 'k', reviewedPaths: new Set(['a']) });
  expect(ctx.compareBase).toEqual({ hash: hash40('a') });
  expect(invoke(ctx, 'isChecked', hash40('b'))).toBe(true);
  invoke(ctx, 'onSelectForCompare', hash40('b'));
  expect(mocks.setSelecting).toHaveBeenCalledWith(project, state, body, true);
  expect(mocks.toggleChecked).toHaveBeenCalledWith(project, state, body, hash40('b'));
  state.selecting = true;
  mocks.setSelecting.mockClear();
  invoke(ctx, 'onSelectForCompare', hash40('c'));
  expect(mocks.setSelecting).not.toHaveBeenCalled();
  invoke(ctx, 'onCompare', hash40('c'));
  expect(mocks.compareWith).toHaveBeenCalledWith(project, state, body, hash40('c'));
});

test('the files the menu opens go through the tab: the diff, the file at a revision, against the working file, and outside the app', () => {
  const api = { openFileExternally: vi.fn(() => Promise.resolve({ ok: true })) };
  Object.assign(window, { api });
  const state = stateOf();
  const body = document.createElement('div');
  const ctx = gitGraphBuildMenuCtx({ project, state, body }, REPO);
  const file = { path: 'a.ts', absolutePath: '/work/shop/a.ts' };
  invoke(ctx, 'onMarkFileReviewed', 'a.ts', true);
  expect(pageDeps.gitGraphSetFileReviewed).toHaveBeenCalledWith(project, state, body, { filePath: 'a.ts', reviewed: true });
  invoke(ctx, 'onViewDiff', file);
  expect(mocks.openFileDiff).toHaveBeenCalledWith(project, state, body, { repo: REPO, filePath: 'a.ts' });
  invoke(ctx, 'onViewFileAtRevision', file);
  expect(mocks.viewFileAtRevision).toHaveBeenCalledWith(project, state, body, { repo: REPO, file });
  invoke(ctx, 'onViewDiffWithWorkingFile', file);
  expect(mocks.openFileDiff).toHaveBeenLastCalledWith(project, state, body, { repo: REPO, filePath: 'a.ts', forceWorkingTree: true });
  invoke(ctx, 'onOpenFile', file);
  expect(api.openFileExternally).toHaveBeenCalledWith('/work/shop/a.ts', '/work/shop');
  invoke(ctx, 'onOpenFile', { path: 'b.ts' });
  expect(api.openFileExternally).toHaveBeenLastCalledWith('b.ts', '/work/shop');
  expect(pageDeps.gitGraphMarkFileReviewedIfActive).toHaveBeenCalledTimes(2);
});

test('a compare base of another repository is not the base of this one', () => {
  mocks.compareBase.mockReturnValue({ hash: `r1:${hash40('a')}` });
  const state = stateOf({
    repositories: [REPO, { path: '/work/api' }],
    selectedRepos: [REPO.path, '/work/api'],
    slices: new Map([
      [REPO.path, { refs: { heads: [], remotes: [] } }],
      ['/work/api', { refs: { heads: [], remotes: [] } }],
    ]),
  });
  pageDeps.gitRepoSelectionOf = () => ({ primary: REPO.path, paths: [REPO.path, '/work/api'] });
  const body = document.createElement('div');
  expect(gitGraphBuildMenuCtx({ project, state, body }, REPO).compareBase).toBeNull();
  expect(gitGraphBuildMenuCtx({ project, state, body }, { path: '/work/api' }).compareBase).toEqual({ hash: hash40('a') });
});

test('a double click on a row of another repository acts on that repository, whose branches decide what a remote half checks out', () => {
  const api = { repositories: [REPO, { path: '/work/api' }] };
  const state = stateOf({
    ...api,
    rows: [{ hash: `r1:${hash40('a')}`, shortHash: 'aaaaaaa' }],
    slices: new Map([['/work/api', { refs: { heads: [{ name: 'main' }] } }]]),
  });
  const body = document.createElement('div');
  const runImmediate = vi.fn<(...args: unknown[]) => Promise<null>>();
  pageDeps.gitGraphRunImmediateAction = runImmediate;
  pageDeps.gitGraphShowCheckoutCommitDialog = vi.fn();
  const row = anchor({ 'data-gg-kind': 'remote-branch', 'data-gg-hash': `r1:${hash40('a')}`, 'data-gg-ref-name': 'main', 'data-gg-remote': 'origin' });
  const ctx = { projectId: 'p', repoPath: REPO.path };
  expect(gitGraphHandleDoubleClick({ project, state, body }, row, ctx)).toBe('checkoutBranchImmediate');
  expect(runImmediate.mock.calls[0]?.[0]).toMatchObject({ folderPath: '/work/api' });
  const lone = anchor({ 'data-gg-kind': 'remote-branch', 'data-gg-hash': `r1:${hash40('a')}`, 'data-gg-ref-name': 'other', 'data-gg-remote': 'origin' });
  expect(gitGraphHandleDoubleClick({ project, state, body }, lone, ctx)).toBeNull();
  const noRefs = stateOf({ ...api, rows: [], slices: new Map([['/work/api', {}]]) });
  expect(gitGraphHandleDoubleClick({ project, state: noRefs, body }, lone, ctx)).toBeNull();
  const nameless = anchor({ 'data-gg-kind': 'branch', 'data-gg-hash': `r1:${hash40('a')}` });
  expect(gitGraphHandleDoubleClick({ project, state, body }, nameless, ctx)).toBeNull();
  expect(runImmediate).toHaveBeenCalledTimes(1);
  const commit = anchor({ 'data-gg-kind': 'commit', 'data-gg-hash': `r1:${hash40('a')}` });
  expect(gitGraphHandleDoubleClick({ project, state, body }, commit, ctx)).toBe('checkoutCommit');
  expect(gitGraphHandleDoubleClick({ project, state, body }, document.createElement('div'), ctx)).toBeNull();
});

test("a Mercurial shelve's menu is given the name it is called by", () => {
  const ctx: GgMenuCtx = {};
  const state = stateOf({ stashes: [{ hash: hash40('e'), index: 1, ref: 'default-1' }] });
  gitGraphPopulateTargetField(ctx, state, targetOf({ kind: 'stash', hash: hash40('e') }));
  expect(ctx.stash).toMatchObject({ index: 1, ref: 'default-1' });
});
