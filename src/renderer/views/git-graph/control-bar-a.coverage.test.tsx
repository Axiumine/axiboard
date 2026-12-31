// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's control bar (control-bar.tsx), first part: the Branches button's text, the checked-out branch and its
// Pull, the project folder's Init button, the Commit button, and the bar's buttons with and without a tab around them.
// Run: npx vitest run src/renderer/views/git-graph/control-bar-a.coverage.test.tsx
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  init: vi.fn(() => Promise.resolve()),
  load: vi.fn(() => Promise.resolve()),
  reload: vi.fn(() => Promise.resolve()),
  paint: vi.fn(),
  toggleSettings: vi.fn(),
  selectionItems: vi.fn(() => [{ label: 'x' }]),
  api: vi.fn((): Promise<unknown> => Promise.resolve({ ok: true })),
}));
vi.mock('./data', () => ({ gitGraphInitProjectFolder: mocks.init, gitGraphLoadGraph: mocks.load, gitGraphReloadSlice: mocks.reload }));
vi.mock('./paint', () => ({ gitGraphPaint: mocks.paint }));
vi.mock('./find', () => ({ gitGraphToggleSettings: mocks.toggleSettings }));
vi.mock('./table', async () => {
  const { createElement } = await import('react');
  return {
    GitGraphCompareSlot: () => createElement('i', { id: 'compare-slot' }),
    GitGraphSelectedCount: () => createElement('i', { id: 'selected-count' }),
    gitGraphSelectionMenuItems: mocks.selectionItems,
    gitGraphCompareBase: () => null,
  };
});
vi.mock('./state', async (original) => ({ ...(await original<object>()), gitGraphApi: mocks.api }));

import { pageDeps } from './page-deps';
import { GitGraphCommitButton, GitGraphControlBar, GitGraphHeadBranches, GitGraphProjectFolderButton, gitGraphBranchesLabel, gitGraphHeadName, gitGraphHeadUpstream, gitGraphRunNetworkAction } from './control-bar';
import { GgDrawContext } from './root';
import type { GgProject, GgState } from './types';
import { first, must } from '../../../../testing/must';
import { firstOf } from '../../../../testing/git-graph/kit';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const project: GgProject = { id: 'p1' };
const SHOP = { path: '/work/shop', git: true, label: 'Shop', colorKey: 'shop' };
const API = { path: '/work/api', git: true };

const stateOf = (extra: object = {}): GgState =>
  stateWith({
    repositories: [SHOP],
    selectedRepo: SHOP.path,
    selectedRepos: [SHOP.path],
    remotes: [],
    branchSelection: 'all',
    rows: [],
    showRemoteBranches: false,
    refSort: undefined,
    ...extra,
  });

const multiState = (extra: Record<string, unknown> = {}): GgState =>
  stateOf({
    repositories: [SHOP, API],
    selectedRepos: [SHOP.path, API.path],
    slices: new Map([
      [SHOP.path, { refs: { heads: [{ name: 'main' }], remotes: [], tags: [{ name: 'v1' }] } }],
      [API.path, { refs: { heads: [{ name: 'dev' }, { name: 'x' }], remotes: [] } }],
    ]),
    ...extra,
  });

function withTab(state: GgState, ui: React.ReactElement, body: HTMLElement = document.body.appendChild(document.createElement('div'))) {
  const ctx = { project, state, body, draw: 1 };
  return { ctx, body, ...render(<GgDrawContext.Provider value={ctx}>{ui}</GgDrawContext.Provider>) };
}

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockClear();
  Object.assign(pageDeps, {
    gitRepoSelectionOf: (state: { selectedRepos?: string[]; selectedRepo?: string }) => ({ primary: state.selectedRepo, paths: state.selectedRepos ?? [state.selectedRepo] }),
    gitRepoTabLabel: (repo: { label?: string }) => repo.label ?? '',
    gitRepoColors: () => ({ shop: '#c00' }),
    launchTerminalSession: vi.fn(),
    openCommitDialog: vi.fn(),
    showContextMenu: vi.fn(),
    gitGraphIcon: undefined,
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('the Branches button of one repository says Show All, None, or how many branches, and how many tags when they are chosen', () => {
  expect(gitGraphBranchesLabel(stateOf())).toBe('Show All');
  expect(gitGraphBranchesLabel(stateOf({ branchSelection: [] }))).toBe('None');
  expect(gitGraphBranchesLabel(stateOf({ branchSelection: ['a'] }))).toBe('1 branch');
  expect(gitGraphBranchesLabel(stateOf({ branchSelection: ['a', 'b'], tagSelection: [] }))).toBe('2 branches · 0 tags');
  expect(gitGraphBranchesLabel(stateOf({ tagSelection: ['v1'] }))).toBe('Show All · 1 tag');
});

test('the button of several repositories counts the branches of the filtered ones and the tags chosen, or says Show All', () => {
  expect(gitGraphBranchesLabel(multiState())).toBe('Show All');
  const slices = (extra: [string, Record<string, unknown>][]) => new Map(extra);
  expect(
    gitGraphBranchesLabel(
      multiState({
        slices: slices([
          [SHOP.path, { branchSelection: ['main'], refs: {} }],
          [API.path, { branchSelection: 'all', refs: { heads: [{ name: 'dev' }, { name: 'x' }], remotes: [] } }],
        ]),
      }),
    ),
  ).toBe('3 branches · 2 repos');
  expect(
    gitGraphBranchesLabel(
      multiState({
        slices: slices([
          [SHOP.path, { branchSelection: ['main'], tagSelection: ['v1'], refs: {} }],
          [API.path, { branchSelection: [], tagSelection: ['a', 'b'], refs: {} }],
        ]),
      }),
    ),
  ).toBe('1 branch · 2 repos · 3 tags');
  expect(gitGraphBranchesLabel(multiState({ slices: slices([[SHOP.path, { tagSelection: ['v1'], refs: {} }]]) }))).toBe('Show All · 1 tag');
});

test("the checked-out branch is the view's, else the repository's, else the commit the head is detached at, else nothing", () => {
  expect(gitGraphHeadName({ headBranchName: 'main' })).toBe('main');
  expect(gitGraphHeadName({}, { path: '/r', branch: 'dev' })).toBe('dev');
  expect(gitGraphHeadName({ rawCommits: [{ hash: 'abcdef123456', shortHash: 'abcdef1' }], headHash: 'abcdef123456' }, { path: '/r', detached: true, branch: 'x' })).toBe('detached at abcdef1');
  expect(gitGraphHeadName({ rawCommits: [], headHash: 'abcdef123456' })).toBe('detached at abcdef12');
  expect(gitGraphHeadName({}, { path: '/r', head: 'fedcba9876543210' })).toBe('detached at fedcba98');
  expect(gitGraphHeadName({ rawCommits: [{ hash: 'h', shortHash: '' }], headHash: 'h' })).toBe('detached at h');
  expect(gitGraphHeadName({})).toBeNull();
  expect(gitGraphHeadName({}, { path: '/r' })).toBeNull();
});

test('the upstream of the checked-out branch is read from the loaded refs, and is none when there is none', () => {
  expect(gitGraphHeadUpstream({})).toBeNull();
  expect(gitGraphHeadUpstream({ refs: { heads: [{ name: 'main', isHead: false, upstream: 'origin/main' }] } })).toBeNull();
  expect(gitGraphHeadUpstream({ refs: { heads: [{ name: 'main', isHead: true }] } })).toBeNull();
  expect(gitGraphHeadUpstream({ refs: { heads: [{ name: 'main', isHead: true, upstream: 'origin/main' }] } })).toEqual({ branch: 'main', upstream: 'origin/main' });
});

test('the chip of the checked-out branch has a Pull when it tracks a remote, and none when no branch is known', () => {
  const state = stateOf({ headBranchName: 'main', refs: { heads: [{ name: 'main', isHead: true, upstream: 'origin/main' }] } });
  const { container } = render(<GitGraphHeadBranches project={project} state={state} />);
  expect(container.querySelector('.gg-head-branch')?.getAttribute('title')).toBe('Checked out: main');
  expect(container.querySelector('.gg-head-pull')?.getAttribute('title')).toBe('Pull origin/main into main');
  fireEvent.click(first(container, '.gg-head-pull'));
  expect(mocks.api).not.toHaveBeenCalled();
  expect(render(<GitGraphHeadBranches project={project} state={stateOf()} />).container.textContent).toBe('');
});

test('with a tab around it Pull runs the action on that repository, and it is off while another action runs', () => {
  const state = stateOf({ headBranchName: 'main', refs: { heads: [{ name: 'main', isHead: true, upstream: 'origin/main' }] } });
  const view = withTab(state, <GitGraphHeadBranches project={project} state={state} />);
  fireEvent.click(first(view.container, '.gg-head-pull'));
  expect(mocks.api).toHaveBeenCalledWith('runGitGraphAction', 'p1', SHOP.path, 'pullCurrentBranch', { expectedBranch: 'main' });
  expect(mocks.paint).toHaveBeenCalled();
  view.unmount();
  state.progress = { actionId: 'x', text: '' };
  const busy = withTab(state, <GitGraphHeadBranches project={project} state={state} />);
  expect(firstOf(busy.container, '.gg-head-pull', HTMLButtonElement).disabled).toBe(true);
});

test('several repositories each get a chip in their colour, named after the repository, a missing slice being no branch', () => {
  const state = multiState();
  Object.assign(must(state.slices.get(SHOP.path)), { headBranchName: 'main', refs: { heads: [{ name: 'main', isHead: true, upstream: 'origin/main' }] } });
  const { container } = render(<GitGraphHeadBranches project={project} state={state} />);
  const chips = container.querySelectorAll('.gg-head-branch');
  expect(chips).toHaveLength(1);
  expect(chips.item(0).getAttribute('title')).toBe('Shop: main');
  expect(chips.item(0).getAttribute('style')).toContain('--repo-color');
  expect(container.querySelector('.gg-head-pull')?.getAttribute('title')).toBe('Pull origin/main into main (Shop)');
  const gone = render(<GitGraphHeadBranches project={project} state={multiState({ slices: new Map() })} />);
  expect(gone.container.textContent).toBe('');
});

test('the Init Git button is offered while the project folder is not a repository, with an error and a busy state', () => {
  expect(render(<GitGraphProjectFolderButton state={stateOf()} />).container.textContent).toBe('');
  expect(render(<GitGraphProjectFolderButton state={stateOf({ projectFolder: { git: true } })} />).container.textContent).toBe('');
  const plain = render(<GitGraphProjectFolderButton state={stateOf({ projectFolder: { git: false, path: '/p' } })} />);
  expect(plain.container.querySelector('#gg-project-git-btn')?.textContent).toBe('Init Git in project folder');
  fireEvent.click(first(plain.container, '#gg-project-git-btn'));
  expect(mocks.init).not.toHaveBeenCalled();
  const state = stateOf({ projectFolder: { git: false, path: '/p' }, projectFolderError: 'denied' });
  const view = withTab(state, <GitGraphProjectFolderButton state={state} />);
  expect(view.container.querySelector('.gg-project-git-error')?.textContent).toBe('Git init failed: denied');
  fireEvent.click(first(view.container, '#gg-project-git-btn'));
  expect(mocks.init).toHaveBeenCalledWith(project, state, view.body);
  const busy = stateOf({ projectFolder: { git: false, path: '/p' }, projectFolderBusy: true });
  const running = withTab(busy, <GitGraphProjectFolderButton state={busy} />);
  expect(running.container.querySelectorAll('#gg-project-git-btn').item(0).textContent).toBe('Initializing…');
  fireEvent.click(first(running.container, '#gg-project-git-btn'));
  expect(mocks.init).toHaveBeenCalledTimes(1);
});

test('the Commit button is there with staged files, names them and the repository, and opens the dialog with a tab around it', () => {
  expect(render(<GitGraphCommitButton state={stateOf()} />).container.textContent).toBe('');
  const one = render(<GitGraphCommitButton state={stateOf({ stagedCount: 1 })} />);
  expect(one.container.querySelector('#gg-commit-btn')?.getAttribute('title')).toBe('Commit the 1 staged file of Shop');
  fireEvent.click(first(one.container, '#gg-commit-btn'));
  expect(pageDeps.openCommitDialog).not.toHaveBeenCalled();
  const state = stateOf({ stagedCount: 3 });
  const view = withTab(state, <GitGraphCommitButton state={state} />);
  expect(view.container.querySelector('#gg-commit-btn')?.getAttribute('title')).toBe('Commit the 3 staged files of Shop');
  fireEvent.click(first(view.container, '#gg-commit-btn'));
  expect(pageDeps.openCommitDialog).toHaveBeenCalledWith({ projectId: 'p1', repoPath: SHOP.path });
  const nameless = stateOf({ stagedCount: 2, selectedRepo: null });
  expect(
    render(<GitGraphCommitButton state={nameless} />)
      .container.querySelector('#gg-commit-btn')
      ?.getAttribute('title'),
  ).toBe('Commit the 2 staged files');
  const noRepo = stateOf({ stagedCount: 2, selectedRepo: '/gone', repositories: undefined });
  const other = withTab(noRepo, <GitGraphCommitButton state={noRepo} />);
  fireEvent.click(first(other.container, '#gg-commit-btn'));
  expect(pageDeps.openCommitDialog).toHaveBeenCalledTimes(1);
});

test("the bar's buttons act on the tab: Find, Settings, Fetch with the repository's prune options, Refresh, Terminal and the Selection menu", () => {
  const state = stateOf({ remotes: [{ name: 'origin' }], repoConfig: { fetchAndPrune: true, fetchAndPruneTags: false }, loading: true, findOpen: false });
  const view = withTab(state, <GitGraphControlBar project={project} state={state} />);
  expect(view.container.querySelector('#gg-branches-btn')?.textContent).toContain('All branches');
  expect(view.container.querySelector('#gg-refresh-btn')?.classList.contains('gg-spin')).toBe(true);
  fireEvent.click(first(view.container, '#gg-find-btn'));
  expect(state.findOpen).toBe(true);
  expect(mocks.paint).toHaveBeenCalledWith(project, state, view.body);
  fireEvent.click(first(view.container, '#gg-settings-btn'));
  expect(mocks.toggleSettings).toHaveBeenCalledWith(project, state, view.body);
  fireEvent.click(first(view.container, '#gg-fetch-btn'));
  expect(mocks.api).toHaveBeenCalledWith('runGitGraphAction', 'p1', SHOP.path, 'fetchAllRemotes', { prune: true, pruneTags: false });
  fireEvent.click(first(view.container, '#gg-refresh-btn'));
  expect(mocks.load).toHaveBeenCalledWith(project, state, view.body, { reset: true });
  fireEvent.click(first(view.container, '#gg-terminal-btn'));
  expect(pageDeps.launchTerminalSession).toHaveBeenCalledWith({ projectPath: SHOP.path, projectId: 'p1' });
  fireEvent.click(first(view.container, '#gg-select-menu-btn'));
  expect(pageDeps.showContextMenu).toHaveBeenCalledWith([{ label: 'x' }], { anchor: view.container.querySelector('#gg-select-menu-btn') });
});

test('a bar of a tab with no remote has no Fetch, fetches with no prune by default, and has no terminal without a repository', () => {
  const state = stateOf({ repositories: [], remotes: [] });
  const view = withTab(state, <GitGraphControlBar project={project} state={state} />);
  expect(view.container.querySelector('#gg-fetch-btn')).toBeNull();
  expect(view.container.querySelector('#gg-refresh-btn')?.classList.contains('gg-spin')).toBe(false);
  fireEvent.click(first(view.container, '#gg-terminal-btn'));
  expect(pageDeps.launchTerminalSession).not.toHaveBeenCalled();
  const fetching = stateOf({ remotes: [{ name: 'origin' }] });
  const second = withTab(fetching, <GitGraphControlBar project={project} state={fetching} />);
  fireEvent.click(second.container.querySelectorAll('#gg-fetch-btn').item(0));
  expect(mocks.api).toHaveBeenCalledWith('runGitGraphAction', 'p1', SHOP.path, 'fetchAllRemotes', { prune: false, pruneTags: false });
});

test('while a pull or a fetch runs Fetch is off, and a second one does not start; Refresh stays on', () => {
  const state = stateOf({ remotes: [{ name: 'origin' }] });
  state.progress = { actionId: 'pullCurrentBranch', text: 'Running…', folderPath: SHOP.path };
  const view = withTab(state, <GitGraphControlBar project={project} state={state} />);
  expect(view.container.querySelector<HTMLButtonElement>('#gg-fetch-btn')?.disabled).toBe(true);
  expect(view.container.querySelector<HTMLButtonElement>('#gg-refresh-btn')?.disabled).toBe(false);
  gitGraphRunNetworkAction(project, state, view.body, { actionId: 'fetchAllRemotes', params: {} });
  expect(mocks.api).not.toHaveBeenCalled();
});

test("drawn with no tab around it the bar's buttons do nothing", () => {
  const state = stateOf({ remotes: [{ name: 'origin' }] });
  const { container } = render(<GitGraphControlBar project={project} state={state} />);
  for (const button of container.querySelectorAll('button')) fireEvent.click(button);
  expect(mocks.api).not.toHaveBeenCalled();
  expect(mocks.load).not.toHaveBeenCalled();
  expect(first(container, '#gg-branches-menu').style.display).toBe('none');
});

test('Push stands beside the branch when there is a remote, and opens the dialog for that branch', () => {
  const dialog = vi.fn(() => Promise.resolve());
  Object.assign(pageDeps, { gitGraphShowPushBranchDialog: dialog });
  const state = stateOf({ headBranchName: 'main', remotes: ['origin'] });
  const bare = render(<GitGraphHeadBranches project={project} state={state} />);
  fireEvent.click(first(bare.container, '.gg-head-push'));
  expect(dialog).not.toHaveBeenCalled();
  bare.unmount();
  const view = withTab(state, <GitGraphHeadBranches project={project} state={state} />);
  fireEvent.click(first(view.container, '.gg-head-push'));
  expect(dialog).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1', name: 'main', remotes: ['origin'] }));
});

test('a repository whose History is not loaded yet shows the branch of its list entry, with no Push', () => {
  const state = multiState({ repositories: [{ ...SHOP, branch: 'main' }, API], remotes: ['origin'], slices: new Map() });
  const { container } = render(<GitGraphHeadBranches project={project} state={state} />);
  expect(container.querySelector('.gg-head-branch')?.getAttribute('title')).toBe('Shop: main');
  expect(container.querySelector('.gg-head-push')).toBeNull();
});
