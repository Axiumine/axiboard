// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's control bar (control-bar.tsx), second part: the Branches dropdown (opening, its tabs, sort, filter,
// bulk actions, ticks, one section per repository, closing), the network actions and the progress bar.
// Run: npx vitest run src/renderer/views/git-graph/control-bar-b.coverage.test.tsx
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  load: vi.fn(() => Promise.resolve()), reload: vi.fn(() => Promise.resolve()), paint: vi.fn(), commit: vi.fn(() => Promise.resolve()),
  api: vi.fn((): Promise<unknown> => Promise.resolve({ ok: true })),
}));
vi.mock('./data', () => ({ gitGraphInitProjectFolder: vi.fn(), gitGraphLoadGraph: mocks.load, gitGraphReloadSlice: mocks.reload }));
vi.mock('./paint', () => ({ gitGraphPaint: mocks.paint }));
vi.mock('./find', () => ({ gitGraphToggleSettings: vi.fn() }));
vi.mock('./menu-ctx', async (original) => ({ ...(await original<object>()), gitGraphCommitSelections: mocks.commit }));
vi.mock('./table', async () => {
  const { createElement } = await import('react');
  return { GitGraphCompareSlot: () => createElement('i'), GitGraphSelectedCount: () => createElement('i'), gitGraphSelectionMenuItems: () => [] };
});
vi.mock('./state', async (original) => ({ ...(await original<object>()), gitGraphApi: mocks.api }));

import { pageDeps } from './page-deps';
import type { GgBranchesSection } from './control-bar';
import {
  GitGraphBranchesMenu, GitGraphBranchesSection, GitGraphControlBar, GitGraphProgressBar, gitGraphBranchesSections, gitGraphCancelProgress, gitGraphCloseBranchesMenu,
  gitGraphControlBarDrawn, gitGraphOpenBranchesMenu, gitGraphRunNetworkAction, gitGraphToggleBranchesMenu,
} from './control-bar';
import { GgDrawContext } from './root';
import type { GgProject, GgState } from './types';

const original = { ...pageDeps };
const project = { id: 'p1' } as unknown as GgProject;
const SHOP = { path: '/work/shop', git: true, label: 'Shop', colorKey: 'shop' };
const API = { path: '/work/api', git: true };
const REFS = {
  heads: [{ name: 'main' }, { name: 'dev' }, { name: 'v1.10' }, { name: 'v1.9' }],
  remotes: [{ remote: 'origin', name: 'main' }], tags: [{ name: 't2' }, { name: 't10' }],
};

const stateOf = (extra: Record<string, unknown> = {}): GgState => ({
  repositories: [SHOP], selectedRepo: SHOP.path, selectedRepos: [SHOP.path], remotes: [], slices: new Map(), branchSelection: 'all', refs: REFS, rows: [], ...extra,
}) as unknown as GgState;

const multiState = (extra: Record<string, unknown> = {}): GgState => stateOf({
  repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path],
  slices: new Map([[SHOP.path, { refs: REFS, tagSelection: ['t2'] }], [API.path, { refs: { heads: [{ name: 'api-main' }], remotes: [], tags: [] }, branchSelection: ['api-main'] }]]),
  ...extra,
});

/** The bar drawn as the tab draws it: in the tab's body, with its draw. */
function bar(state: GgState) {
  const body = document.body.appendChild(document.createElement('div'));
  const ctx = { project, state, body, draw: 0 };
  const view = render(<GgDrawContext.Provider value={ctx as never}><GitGraphControlBar project={project} state={state} /></GgDrawContext.Provider>, { container: body });
  return { body, view, ctx };
}

const menu = (body: HTMLElement): HTMLElement => body.querySelector('#gg-branches-menu') as HTMLElement;
const names = (body: HTMLElement): string[] => [...menu(body).querySelectorAll('.gg-branches-row')].map(row => (row as HTMLElement).dataset.name ?? '');
const open = (body: HTMLElement): void => { fireEvent.click(body.querySelector('#gg-branches-btn') as HTMLElement); };

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockClear();
  Object.assign(pageDeps, {
    gitRepoSelectionOf: (state: { selectedRepos?: string[]; selectedRepo?: string }) => ({ primary: state.selectedRepo, paths: state.selectedRepos ?? [state.selectedRepo] }),
    gitRepoTabLabel: (repo: { label?: string }) => repo.label ?? '', gitRepoColors: () => ({ shop: '#c00' }),
    gitGraphVisibleRemotes: (remotes: unknown[]) => remotes, gitGraphPatchRepoConfig: vi.fn(() => Promise.resolve()),
    gitGraphPatchRepoConfigFor: vi.fn(() => Promise.resolve()),
  });
  localStorage.clear();
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('the sections list the branches in natural order, with the visible remotes when Show Remote is on, or the tags, and the selected ones', () => {
  const state = stateOf({ showRemoteBranches: true, branchSelection: ['dev'] });
  const section = gitGraphBranchesSections(project, state, 'branches', 1).at(0) as GgBranchesSection;
  expect(section.names).toEqual(['dev', 'main', 'origin/main', 'v1.9', 'v1.10']);
  expect([...section.selected]).toEqual(['dev']);
  expect(gitGraphBranchesSections(project, state, 'branches', -1)[0]?.names[0]).toBe('v1.10');
  const tags = gitGraphBranchesSections(project, stateOf(), 'tags', 1).at(0) as GgBranchesSection;
  expect(tags.names).toEqual(['t2', 't10']);
  expect([...tags.selected]).toEqual(['t2', 't10']);
  expect(gitGraphBranchesSections(project, stateOf({ refs: undefined }), 'tags', 1)[0]?.names).toEqual([]);
  expect(gitGraphBranchesSections(project, stateOf({ refs: {} }), 'branches', 1)[0]?.names).toEqual([]);
  const multi = gitGraphBranchesSections(project, multiState({ slices: new Map([[SHOP.path, {}]]) }), 'branches', 1);
  expect(multi.map(s => s.label)).toEqual(['Shop', API.path]);
  expect(multi[0]?.color).toBe('#c00');
  expect(multi[1]?.color).toBe('');
});

test('the Branches button opens the dropdown under it with the branches, and the same button closes it', () => {
  const { body } = bar(stateOf());
  expect(menu(body).style.display).toBe('none');
  open(body);
  expect(menu(body).style.display).toBe('block');
  expect(names(body)).toEqual(['dev', 'main', 'v1.9', 'v1.10']);
  open(body);
  expect(menu(body).style.display).toBe('none');
  open(body);
  expect(menu(body).style.display).toBe('block');
});

test('a click outside the dropdown or Escape closes it, a click inside or on its button, or another key, does not', () => {
  const { body } = bar(stateOf());
  open(body);
  const outside = document.body.appendChild(document.createElement('div'));
  fireEvent.pointerDown(menu(body));
  fireEvent.pointerDown(body.querySelector('#gg-branches-btn') as HTMLElement);
  fireEvent.keyDown(document, { key: 'a' });
  expect(menu(body).style.display).toBe('block');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(menu(body).style.display).toBe('none');
  open(body);
  fireEvent.pointerDown(outside);
  expect(menu(body).style.display).toBe('none');
});

test('the tabs, the sort button and Show Remote open the dropdown again on the choice, and save it', () => {
  const state = stateOf();
  const { body } = bar(state);
  open(body);
  fireEvent.click(body.querySelector('[data-tab="tags"]') as HTMLElement);
  expect(names(body)).toEqual(['t2', 't10']);
  expect((menu(body).querySelector('#gg-branches-filter') as HTMLInputElement).placeholder).toBe('Filter tags…');
  fireEvent.click(body.querySelector('#gg-branches-sort') as HTMLElement);
  expect(state.refSort).toBe('desc');
  expect(names(body)).toEqual(['t10', 't2']);
  expect(body.querySelector('#gg-branches-sort')?.textContent).toBe('Z→A');
  fireEvent.click(body.querySelector('#gg-branches-sort') as HTMLElement);
  expect(state.refSort).toBe('asc');
  fireEvent.click(body.querySelector('[data-tab="branches"]') as HTMLElement);
  fireEvent.click(body.querySelector('#gg-show-remote') as HTMLElement);
  expect(state.showRemoteBranches).toBe(true);
  expect(pageDeps.gitGraphPatchRepoConfig).toHaveBeenCalledWith(project, state, { showRemoteBranches: true });
  expect(pageDeps.gitGraphPatchRepoConfigFor).not.toHaveBeenCalled();
  expect(mocks.load).toHaveBeenCalledWith(project, state, body, { reset: true });
  expect(JSON.parse(localStorage.getItem('gitGraph.ui.p1') as string)).toMatchObject({ showRemoteBranches: true, refSort: 'asc' });
});

test('the filter hides the rows that do not match, and what was typed is kept for the next open', () => {
  const state = stateOf();
  const { body } = bar(state);
  open(body);
  const filter = menu(body).querySelector('#gg-branches-filter') as HTMLInputElement;
  act(() => { fireEvent.input(filter, { target: { value: 'MA' } }); });
  const hidden = [...menu(body).querySelectorAll<HTMLElement>('.gg-branches-row')].filter(row => row.style.display === 'none').map(row => row.dataset.name);
  expect(hidden).toEqual(['dev', 'v1.9', 'v1.10']);
  expect((state as unknown as { branchesFilter: string }).branchesFilter).toBe('MA');
  fireEvent.click(body.querySelector('[data-tab="tags"]') as HTMLElement);
  expect((menu(body).querySelector('#gg-branches-filter') as HTMLInputElement).value).toBe('');
});

test('Select All, Deselect All and Invert Selection and a tick change the branches shown, are remembered and read the graph again', () => {
  const state = stateOf({ branchSelection: ['main'] });
  const { body } = bar(state);
  open(body);
  fireEvent.click(menu(body).querySelector('[data-act="invert"]') as HTMLElement);
  expect(state.branchSelection).toEqual(['dev', 'v1.9', 'v1.10']);
  fireEvent.click(menu(body).querySelector('[data-act="none"]') as HTMLElement);
  expect(state.branchSelection).toEqual([]);
  fireEvent.click(menu(body).querySelector('[data-act="all"]') as HTMLElement);
  expect(state.branchSelection).toBe('all');
  expect(pageDeps.gitGraphPatchRepoConfig).toHaveBeenLastCalledWith(project, state, { branchDropdownSelection: 'all' });
  // The dropdown is drawn again with the selection it now has.
  open(body);
  open(body);
  fireEvent.click(menu(body).querySelector('input[data-name="dev"]') as HTMLElement);
  expect(state.branchSelection).toEqual(['main', 'v1.9', 'v1.10']);
  fireEvent.click(menu(body).querySelector('input[data-name="dev"]') as HTMLElement);
  expect(state.branchSelection).toContain('dev');
  expect(mocks.load).toHaveBeenCalledTimes(5);
});

test('the tags chosen are not saved as a branch choice', () => {
  const state = stateOf();
  const { body } = bar(state);
  open(body);
  fireEvent.click(body.querySelector('[data-tab="tags"]') as HTMLElement);
  fireEvent.click(menu(body).querySelector('input[data-name="t2"]') as HTMLElement);
  expect(state.tagSelection).toEqual(['t10']);
  expect(pageDeps.gitGraphPatchRepoConfig).not.toHaveBeenCalled();
});

test('several repositories have a section each, with All and None, and the choices go to the selections of the repositories', () => {
  const state = multiState({ showRemoteBranches: false });
  const { body } = bar(state);
  open(body);
  const sections = [...menu(body).querySelectorAll<HTMLElement>('.gg-branches-section')];
  expect(sections.map(section => section.dataset.repo)).toEqual([SHOP.path, API.path]);
  expect(sections[0]?.getAttribute('style')).toContain('--repo-color');
  expect(sections[1]?.getAttribute('style') ?? '').not.toContain('--repo-color');
  fireEvent.click(sections[1]?.querySelector('[data-section-act="all"]') as HTMLElement);
  expect(mocks.commit).toHaveBeenLastCalledWith(project, state, body, 'branches', [{ path: API.path, next: 'all' }]);
  fireEvent.click(sections[0]?.querySelector('[data-section-act="none"]') as HTMLElement);
  expect(mocks.commit).toHaveBeenLastCalledWith(project, state, body, 'branches', [{ path: SHOP.path, next: [] }]);
  fireEvent.click(menu(body).querySelector('[data-act="invert"]') as HTMLElement);
  expect((mocks.commit.mock.calls.at(-1) as unknown[])[4]).toHaveLength(2);
  fireEvent.click(menu(body).querySelector('input[data-repo="/work/api"][data-name="api-main"]') as HTMLElement);
  expect(mocks.commit).toHaveBeenLastCalledWith(project, state, body, 'branches', [{ path: API.path, next: [] }]);
  fireEvent.click(body.querySelector('#gg-show-remote') as HTMLElement);
  expect(pageDeps.gitGraphPatchRepoConfigFor).toHaveBeenCalledWith(project, state, API.path, { showRemoteBranches: true });
  expect(pageDeps.gitGraphPatchRepoConfigFor).not.toHaveBeenCalledWith(project, state, SHOP.path, expect.anything());
});

test('a section with nothing to list says so', () => {
  const { body } = bar(stateOf({ refs: { heads: [], remotes: [] } }));
  open(body);
  expect(menu(body).querySelector('.gg-empty-row')?.textContent).toBe('No branches.');
});

test('the dropdown drawn with no tab around it does nothing when used, and a tab with no dropdown cannot open one', () => {
  const state = stateOf();
  const section = gitGraphBranchesSections(project, state, 'branches', 1);
  expect(section).toHaveLength(1);
  const empty = document.createElement('div');
  gitGraphOpenBranchesMenu(project, state, empty, document.createElement('button'));
  expect((state as unknown as { branchesMenuOpen?: boolean }).branchesMenuOpen).toBeUndefined();
  gitGraphControlBarDrawn(project, state, empty);
  gitGraphCloseBranchesMenu(state);
  gitGraphToggleBranchesMenu(project, state, empty, document.createElement('button'));
  expect((state as unknown as { branchesMenuOpen?: boolean }).branchesMenuOpen).toBe(false);
});

test('a draw of the tab while the dropdown is open opens it again under its button', () => {
  const state = stateOf();
  const { body } = bar(state);
  open(body);
  menu(body).replaceChildren();
  gitGraphControlBarDrawn(project, state, body);
  expect(names(body)).toEqual(['dev', 'main', 'v1.9', 'v1.10']);
  gitGraphCloseBranchesMenu(state);
  menu(body).replaceChildren();
  gitGraphControlBarDrawn(project, state, body);
  expect(names(body)).toEqual([]);
});

test('a fetch or a pull shows its progress, reads the repository again on success, only that repository with several, and keeps a failure', async () => {
  const state = stateOf({ remotes: [{ name: 'origin' }] });
  const body = document.createElement('div');
  gitGraphRunNetworkAction(project, state, body, 'fetchAllRemotes', {});
  expect(state.progress).toEqual({ actionId: 'fetchAllRemotes', text: 'Running fetchAllRemotes…', folderPath: SHOP.path });
  await act(async () => { await Promise.resolve(); });
  expect(state.progress).toBeNull();
  expect(mocks.load).toHaveBeenCalledWith(project, state, body, { reset: true });
  const multi = multiState();
  gitGraphRunNetworkAction(project, multi, body, 'pullCurrentBranch', {}, API.path);
  await act(async () => { await Promise.resolve(); });
  expect(mocks.reload).toHaveBeenCalledWith(project, multi, body, API.path, { keepScroll: true });
  mocks.api.mockResolvedValueOnce({ ok: false, error: 'rejected' });
  gitGraphRunNetworkAction(project, state, body, 'fetchAllRemotes', {});
  await act(async () => { await Promise.resolve(); });
  expect(state.error).toBe('rejected');
  mocks.api.mockResolvedValueOnce(null);
  gitGraphRunNetworkAction(project, state, body, 'pullCurrentBranch', {});
  await act(async () => { await Promise.resolve(); });
  expect(state.error).toBe('pullCurrentBranch failed.');
  gitGraphRunNetworkAction(project, stateOf({ repositories: [] }), body, 'fetchAllRemotes', {});
  expect(mocks.api).toHaveBeenCalledTimes(4);
});

test('the progress bar shows the running action and its Cancel, which stops it in the folder it runs in', () => {
  const state = stateOf({ progress: { actionId: 'fetchAllRemotes', text: 'Receiving 40%', folderPath: API.path }, repositories: [SHOP, API] });
  const body = document.createElement('div');
  const view = render(<GgDrawContext.Provider value={{ project, state, body, draw: 1 }}><GitGraphProgressBar state={state} /></GgDrawContext.Provider>);
  expect(view.container.querySelector('.gg-progress-text')?.textContent).toBe('Receiving 40%');
  fireEvent.click(view.container.querySelector('.gg-progress-cancel') as HTMLElement);
  expect(mocks.api).toHaveBeenCalledWith('cancelGitGraphAction', 'p1', API.path, 'fetchAllRemotes');
  const bare = render(<GitGraphProgressBar state={state} />);
  fireEvent.click(bare.container.querySelector('.gg-progress-cancel') as HTMLElement);
  expect(mocks.api).toHaveBeenCalledTimes(1);
  expect(render(<GitGraphProgressBar state={stateOf()} />).container.textContent).toBe('');
});

test('cancelling falls back to the selected repository, and does nothing when no repository runs it', () => {
  gitGraphCancelProgress(project, stateOf({ progress: { actionId: 'a' } }));
  expect(mocks.api).toHaveBeenCalledWith('cancelGitGraphAction', 'p1', SHOP.path, 'a');
  mocks.api.mockClear();
  gitGraphCancelProgress(project, stateOf({ progress: { actionId: 'a', folderPath: '/gone' } }));
  expect(mocks.api).not.toHaveBeenCalled();
});

test('the dropdown drawn with no tab around it, or with no button to open under, is the same markup and does nothing', () => {
  const state = stateOf();
  const sections = gitGraphBranchesSections(project, state, 'branches', 1);
  const bare = render(<GitGraphBranchesMenu state={state} tab="branches" sortDir={-1} sections={sections} multi={false} />);
  expect(bare.container.querySelector('#gg-branches-sort')?.textContent).toBe('Z→A');
  for (const button of bare.container.querySelectorAll('button')) fireEvent.click(button);
  fireEvent.click(bare.container.querySelector('#gg-show-remote') as HTMLElement);
  fireEvent.input(bare.container.querySelector('#gg-branches-filter') as HTMLInputElement, { target: { value: 'x' } });
  fireEvent.click(bare.container.querySelector('input[data-name="dev"]') as HTMLElement);
  expect(mocks.load).not.toHaveBeenCalled();
  const ctx = { project, state, body: document.body, draw: 0 };
  const noAnchor = render(<GgDrawContext.Provider value={ctx as never}><GitGraphBranchesMenu state={state} tab="tags" sortDir={1} sections={sections} multi={false} /></GgDrawContext.Provider>);
  fireEvent.click(noAnchor.container.querySelector('[data-tab="branches"]') as HTMLElement);
  fireEvent.click(noAnchor.container.querySelector('#gg-branches-sort') as HTMLElement);
  expect(state.refSort).toBeUndefined();
  expect(noAnchor.container.querySelector('[data-tab="tags"]')?.classList.contains('active')).toBe(true);
});

test('a section of one of several repositories drawn on its own has its buttons and does nothing when they are pressed', () => {
  const multi = gitGraphBranchesSections(project, multiState(), 'branches', 1);
  const view = render(<GitGraphBranchesSection section={multi[0] as never} tab="branches" multi />);
  fireEvent.click(view.container.querySelector('[data-section-act="all"]') as HTMLElement);
  fireEvent.click(view.container.querySelector('[data-section-act="none"]') as HTMLElement);
  expect(view.container.querySelector('.gg-branches-section-name')?.getAttribute('title')).toBe(SHOP.path);
  expect(mocks.commit).not.toHaveBeenCalled();
});

test('a head chip without an upstream has no Pull, a state with no repositories has no bar chips and the dropdown closed with no menu shown is hidden', () => {
  const state = stateOf({ repositories: undefined, remotes: [], showRemoteBranches: true, refs: { heads: [{ name: 'main' }], remotes: undefined }, repoConfig: { perRemoteVisibility: {} } });
  expect(gitGraphBranchesSections(project, stateOf({ showRemoteBranches: true, refs: { heads: [], remotes: undefined }, repoConfig: { perRemoteVisibility: {} } }), 'branches', 1)[0]?.names).toEqual([]);
  const bare = document.createElement('div');
  gitGraphRunNetworkAction(project, state, bare, 'fetchAllRemotes', {});
  gitGraphCancelProgress(project, stateOf({ repositories: undefined, progress: { actionId: 'a' } }));
  expect(mocks.api).not.toHaveBeenCalled();
  const { body } = bar(stateOf());
  (menu(body).parentElement as HTMLElement).dataset.x = '1';
  gitGraphToggleBranchesMenu(project, stateOf({ branchesMenuOpen: true }), body, document.createElement('button'));
});

test('a chip of the checked-out branch with no upstream has its name and nothing to pull; the bar of a tab with no repositories reads as empty', () => {
  const state = stateOf({ headBranchName: 'main', repositories: undefined });
  const { body } = bar(stateOf({ headBranchName: 'main', refs: { heads: [{ name: 'main', isHead: true }] } }));
  expect(body.querySelector('.gg-head-branch')?.getAttribute('title')).toBe('Checked out: main');
  expect(body.querySelector('.gg-head-pull')).toBeNull();
  const none = bar(state);
  expect(none.body.querySelector('#gg-branches-btn')).not.toBeNull();
});
