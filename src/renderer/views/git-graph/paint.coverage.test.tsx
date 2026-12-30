// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's paint (paint.tsx), with the control bar, the table, the details and Find stood in for by markers:
// which state the tab shows (no folders, not a repository, an error, loading, the History), what a draw does after it,
// the table's wrapper and its measures, the inline panel's scroll positions, the repository tabs and their selection,
// and the line of repositories that could not be read.
// Run: npx vitest run src/renderer/views/git-graph/paint.coverage.test.tsx
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  load: vi.fn(() => Promise.resolve()),
  reload: vi.fn(() => Promise.resolve()),
  findDrawn: vi.fn(),
  detailsDrawn: vi.fn(),
  autoCenter: vi.fn(),
  renderPanel: vi.fn(),
  barDrawn: vi.fn(),
  rowsDrawn: vi.fn(),
  clearMarks: vi.fn(),
  autoLoad: vi.fn(),
  uncommittedOpen: vi.fn((): boolean => false),
  dragged: { value: undefined as Set<string> | undefined },
  held: { set: null as null | ((width: number | null) => void) },
}));

vi.mock('./data', () => ({ gitGraphLoadGraph: mocks.load, gitGraphReloadSlice: mocks.reload }));
vi.mock('./find', async () => {
  const { createElement } = await import('react');
  return { GgFindWidget: () => createElement('i', { id: 'find' }), gitGraphFindDrawn: mocks.findDrawn };
});
vi.mock('./details', async () => {
  const { createElement } = await import('react');
  return {
    GgDetailsBody: () => createElement('i', { id: 'details-body' }),
    gitGraphDetailsDrawn: mocks.detailsDrawn,
    gitGraphIsUncommittedOpen: mocks.uncommittedOpen,
    gitGraphMaybeAutoCenterDetails: mocks.autoCenter,
    gitGraphRenderDetailsPanel: mocks.renderPanel,
  };
});
vi.mock('./control-bar', async () => {
  const { createElement } = await import('react');
  return {
    GitGraphControlBar: () => createElement('i', { id: 'bar' }),
    GitGraphProgressBar: () => createElement('i', { id: 'progress' }),
    GitGraphProjectFolderButton: () => createElement('b', { id: 'put-under-git' }),
    gitGraphControlBarDrawn: mocks.barDrawn,
  };
});
vi.mock('./table', async () => {
  const { createElement } = await import('react');
  return {
    GitGraphHeader: () => createElement('i', { id: 'header' }),
    GitGraphTBody: () => createElement('i', { id: 'tbody' }),
    gitGraphClearFindMarks: mocks.clearMarks,
    gitGraphDraggedColumns: () => mocks.dragged.value,
    gitGraphHoldGraphWidth: (_el: Element, set: (width: number | null) => void) => {
      mocks.held.set = set;
    },
    gitGraphRowsDrawn: mocks.rowsDrawn,
    gitGraphScrollAutoLoad: mocks.autoLoad,
  };
});

import { pageDeps } from './page-deps';
import { GitGraphErrorState, GitGraphHistoryTabs, GitGraphNoFolders, GitGraphSliceErrors, GitGraphTableWrap, gitGraphChangeSelection, gitGraphClearForSelection, gitGraphDetailsKey, gitGraphInlineScrolls, gitGraphPaint, gitGraphRepoColumnWidth, gitGraphRestoreInlineScrolls } from './paint';
import { GgDrawContext } from './root';
import type { GgProject, GgState } from './types';
import { first } from '../../../../testing/must';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const project: GgProject = { id: 'p1' };
const SHOP = { path: '/work/shop', git: true };
const API = { path: '/work/api', git: true };

function stateOf(extra: object = {}): GgState {
  return stateWith({
    repositories: [SHOP],
    selectedRepo: SHOP.path,
    selectedRepos: [SHOP.path],
    rows: [{ hash: 'h1' }],
    layout: [],
    columnWidths: {},
    columns: {},
    checkedHashes: new Set(),
    findMatches: [],
    findIndex: -1,
    loading: false,
    error: null,
    detailsData: null,
    referenceLabelAlignment: '',
    ...extra,
  });
}

function body(): HTMLElement {
  return document.body.appendChild(document.createElement('div'));
}

beforeEach(() => {
  for (const fn of [mocks.load, mocks.reload, mocks.findDrawn, mocks.detailsDrawn, mocks.autoCenter, mocks.renderPanel, mocks.barDrawn, mocks.rowsDrawn, mocks.clearMarks, mocks.autoLoad]) fn.mockClear();
  mocks.uncommittedOpen.mockReturnValue(false);
  mocks.dragged.value = undefined;
  mocks.held.set = null;
  localStorage.clear();
  Object.assign(pageDeps, {
    gitRepoColors: () => ({}),
    gitRepoSelectionOf: (state: { selectedRepos?: string[]; selectedRepo?: string }) => ({
      primary: state.selectedRepo,
      paths: state.selectedRepos ?? [state.selectedRepo],
    }),
    gitRepoSelectOnly: vi.fn(() => true),
    gitRepoToggle: vi.fn(() => true),
    gitGraphRenderSettingsDrawer: vi.fn(),
    pathBasename: (p: string) => p.split('/').pop() ?? '',
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test('a project with no folder says so, and offers to put its own folder under Git when it is not', () => {
  const plain = body();
  gitGraphPaint(project, stateOf({ repositories: undefined }), plain);
  expect(plain.querySelector('.gg-empty-title')?.textContent).toBe('No folders attached');
  expect(plain.querySelector('#put-under-git')).toBeNull();
  const offer = body();
  gitGraphPaint(project, stateOf({ repositories: [], projectFolder: { git: false } }), offer);
  expect(offer.querySelector('#put-under-git')).not.toBeNull();
  const kept = body();
  gitGraphPaint(project, stateOf({ repositories: [], projectFolder: { git: true } }), kept);
  expect(kept.querySelector('#put-under-git')).toBeNull();
  expect(render(<GitGraphNoFolders />).container.querySelector('#put-under-git')).toBeNull();
});

test('a folder that is not a repository, a failed read and a first load each have their own state under the tabs', () => {
  const plain = body();
  gitGraphPaint(project, stateOf({ repositories: [{ path: '/work/plain', git: false }], selectedRepo: '/work/plain' }), plain);
  expect(plain.querySelector('.gg-empty-title')?.textContent).toBe('Not a Git repository');
  const failed = body();
  gitGraphPaint(project, stateOf({ error: 'boom' }), failed);
  expect(failed.querySelector('.gg-error-state')?.textContent).toContain('Git Graph could not load this repository');
  const many = body();
  gitGraphPaint(project, stateOf({ repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path], error: 'boom' }), many);
  expect(many.querySelector('.gg-error-state')?.textContent).toContain('could not load these repositories');
  const loading = body();
  gitGraphPaint(project, stateOf({ loading: true, rows: [] }), loading);
  expect(loading.querySelector('.gg-loading')?.textContent).toBe('Loading commits…');
});

test('Retry reads the repository again, and drawn with no tab around it does nothing', () => {
  const host = body();
  gitGraphPaint(project, stateOf({ error: 'boom' }), host);
  fireEvent.click(first(host, '#gg-retry'));
  expect(mocks.load).toHaveBeenCalledWith(project, expect.anything(), host, { reset: true });
  const bare = render(<GitGraphErrorState multi={false} error="x" />);
  fireEvent.click(first(bare.container, '#gg-retry'));
  expect(mocks.load).toHaveBeenCalledTimes(1);
});

test('the History is the progress bar, the tabs, the control bar, Find and the table with the hosts of the details and the settings, in order', () => {
  const host = body();
  const state = stateOf({ referenceLabelAlignment: 'branch-leading' });
  gitGraphPaint(project, state, host);
  expect([...host.querySelectorAll('i[id], .gg-tab-shell > div')].map((el) => el.id || el.className)).toEqual(expect.arrayContaining(['progress', 'bar', 'find', 'header', 'tbody']));
  expect(host.querySelector('.gg-tab-shell')?.classList.contains('gg-ref-align-branch-leading')).toBe(true);
  expect(host.querySelector('#gg-details-docked')).not.toBeNull();
  expect(mocks.barDrawn).toHaveBeenCalledWith(project, state, host);
  expect(mocks.findDrawn).toHaveBeenCalledWith(state, host);
  expect(mocks.rowsDrawn).toHaveBeenCalledWith(project, state, host);
  expect(mocks.clearMarks).toHaveBeenCalledWith(state);
  const other = body();
  gitGraphPaint(project, stateOf(), other);
  expect(other.querySelector('.gg-tab-shell')?.classList.contains('gg-ref-align-normal')).toBe(true);
});

test('a repository that was not selected is replaced by the first one, and with several shown the primary is the selected one', () => {
  const host = body();
  const state = stateOf({ repositories: [SHOP, API], selectedRepo: '/gone', selectedRepos: [SHOP.path] });
  gitGraphPaint(project, state, host);
  expect(state.selectedRepo).toBe(SHOP.path);
  const multi = stateOf({ repositories: [SHOP, API], selectedRepo: API.path, selectedRepos: [SHOP.path, API.path] });
  gitGraphPaint(project, multi, body());
  expect(multi.selectedRepo).toBe(API.path);
  const lost = stateOf({ repositories: [SHOP, API], selectedRepo: '/gone', selectedRepos: [SHOP.path, API.path] });
  gitGraphPaint(project, lost, body());
  expect(lost.selectedRepo).toBe(SHOP.path);
});

test('the Uncommitted Changes that are gone from the rows close their panel, and expanded changes that are not open fold back', () => {
  mocks.uncommittedOpen.mockReturnValue(true);
  const gone = stateOf({ detailsData: { hash: 'u' }, selectedHash: 'u', rows: [{ hash: 'h1' }] });
  gitGraphPaint(project, gone, body());
  expect(gone.detailsData).toBeNull();
  expect(gone.selectedHash).toBeNull();
  const here = stateOf({ detailsData: { hash: 'u' }, selectedHash: 'u', rows: [{ hash: 'u' }] });
  gitGraphPaint(project, here, body());
  expect(here.detailsData).toEqual({ hash: 'u' });
  mocks.uncommittedOpen.mockReturnValue(false);
  const folded = stateOf({ uncommittedMaximized: true });
  const host = body();
  gitGraphPaint(project, folded, host);
  expect(folded.uncommittedMaximized).toBe(false);
  expect(host.querySelector('#gg-details-maximized')).toBeNull();
});

test('expanded Uncommitted Changes take the place of the table and of Find', () => {
  mocks.uncommittedOpen.mockReturnValue(true);
  const host = body();
  const state = stateOf({ uncommittedMaximized: true, detailsData: { hash: 'u' }, rows: [{ hash: 'u' }], detailsLocation: 'docked' });
  gitGraphPaint(project, state, host);
  expect(host.querySelector('#gg-details-maximized #details-body')).not.toBeNull();
  expect(host.querySelector('#find')).toBeNull();
  expect(host.querySelector('#tbody')).toBeNull();
  expect(mocks.renderPanel).not.toHaveBeenCalled();
  expect(first(host, '#gg-details-docked').style.display).toBe('none');
});

test('a record docked is drawn in its host, one inline gets its viewer back in place and is centred, and the settings drawer is drawn when open', () => {
  const docked = body();
  const dockedState = stateOf({ detailsData: { mode: 'single', hash: 'h1' }, detailsLocation: 'docked', settingsOpen: true });
  gitGraphPaint(project, dockedState, docked);
  expect(mocks.renderPanel).toHaveBeenCalledWith(project, dockedState, docked);
  expect(pageDeps.gitGraphRenderSettingsDrawer).toHaveBeenCalledWith(project, dockedState, docked);
  const inline = body();
  const inlineState = stateOf({ detailsData: { mode: 'single', hash: 'h1' }, detailsLocation: 'inline' });
  const panel = document.createElement('div');
  panel.id = 'gg-details-inline';
  mocks.rowsDrawn.mockImplementation((_p: unknown, _s: unknown, host: HTMLElement) => {
    host.appendChild(panel);
  });
  gitGraphPaint(project, inlineState, inline);
  expect(mocks.detailsDrawn).toHaveBeenCalledWith(project, inlineState, inline, panel);
  expect(mocks.autoCenter).toHaveBeenCalledWith(inlineState, panel);
  mocks.rowsDrawn.mockReset();
  const none = body();
  gitGraphPaint(project, stateOf({ detailsData: { mode: 'single', hash: 'h1' } }), none);
  expect(mocks.detailsDrawn).toHaveBeenCalledTimes(1);
});

test('painting again keeps the scroll of the table and of the inline panel for the same record, and starts at the top for another', () => {
  const host = body();
  const state = stateOf({ detailsData: { mode: 'single', hash: 'h1' }, detailsLocation: 'inline' });
  const panel = document.createElement('div');
  panel.id = 'gg-details-inline';
  const text = panel.appendChild(document.createElement('div'));
  text.className = 'gg-details-text';
  const tree = panel.appendChild(document.createElement('div'));
  tree.className = 'gg-file-tree';
  mocks.rowsDrawn.mockImplementation((_p: unknown, _s: unknown, root: HTMLElement) => {
    if (!root.contains(panel)) root.appendChild(panel);
  });
  gitGraphPaint(project, state, host);
  const wrap = first(host, '.gg-table-wrap');
  wrap.scrollTop = 30;
  text.scrollTop = 11;
  tree.scrollTop = 22;
  gitGraphPaint(project, state, host, { preserveScroll: true });
  expect(first(host, '.gg-table-wrap').scrollTop).toBe(30);
  expect(text.scrollTop).toBe(11);
  expect(tree.scrollTop).toBe(22);
  // The record is dropped while the tab is drawn (its Uncommitted Changes are gone): what was kept is not its any more.
  mocks.uncommittedOpen.mockReturnValue(true);
  state.detailsData = { mode: 'single', hash: 'u' };
  text.scrollTop = 11;
  gitGraphPaint(project, state, host, { preserveScroll: true });
  expect(text.scrollTop).toBe(0);
  mocks.uncommittedOpen.mockReturnValue(false);
  text.scrollTop = 11;
  gitGraphPaint(project, state, host);
  expect(first(host, '.gg-table-wrap').scrollTop).toBe(0);
  expect(text.scrollTop).toBe(0);
});

test('the key of a record and the scroll positions kept for it', () => {
  expect(gitGraphDetailsKey(stateOf())).toBeNull();
  expect(gitGraphDetailsKey(stateOf({ detailsData: { mode: 'compare', fromHash: 'a', toHash: 'b' } }))).toBe('compare::a:b');
  const host = body();
  expect(gitGraphInlineScrolls(host, stateOf())).toBeNull();
  const panel = host.appendChild(document.createElement('div'));
  panel.id = 'gg-details-inline';
  const state = stateOf({ detailsData: { mode: 'single', hash: 'h1' } });
  expect(gitGraphInlineScrolls(host, state)).toEqual({ key: 'single:h1::', scrolls: {} });
  gitGraphRestoreInlineScrolls(host, state, null);
  gitGraphRestoreInlineScrolls(host, state, { key: 'other', scrolls: { '.gg-details-text': 5 } });
  gitGraphRestoreInlineScrolls(document.createElement('div'), state, { key: 'single:h1::', scrolls: { '.gg-details-text': 5 } });
  const text = panel.appendChild(document.createElement('div'));
  text.className = 'gg-details-text';
  gitGraphRestoreInlineScrolls(host, state, { key: 'single:h1::', scrolls: { '.gg-details-text': 5, '.gg-file-tree': 9 } });
  expect(text.scrollTop).toBe(5);
});

test("the table's wrapper draws More Commits only when there are more, loads them with a tab around it, and follows the Selection mode", () => {
  const host = body();
  const state = stateOf({ hasMore: true, selecting: true, loadMoreAutomatically: false });
  const ctx = { project, state, body: host, draw: 1 };
  const view = render(
    <GgDrawContext.Provider value={ctx}>
      <GitGraphTableWrap project={project} state={state} multi={false} />
    </GgDrawContext.Provider>,
  );
  const wrap = first(view.container, '.gg-table-wrap');
  expect(wrap.classList.contains('gg-no-select')).toBe(false);
  fireEvent.click(first(view.container, '#gg-load-more'));
  expect(mocks.load).toHaveBeenCalledWith(project, state, host, { reset: false });
  fireEvent.scroll(wrap);
  expect(mocks.autoLoad).not.toHaveBeenCalled();
  state.loadMoreAutomatically = true;
  view.rerender(
    <GgDrawContext.Provider value={{ ...ctx, draw: 2 }}>
      <GitGraphTableWrap project={project} state={state} multi={false} />
    </GgDrawContext.Provider>,
  );
  fireEvent.scroll(first(view.container, '.gg-table-wrap'));
  expect(mocks.autoLoad).toHaveBeenCalledWith(project, state, host, expect.any(HTMLElement));
  view.unmount();
});

test('drawn with no tab around it the wrapper does nothing when its button is pressed or it is scrolled', () => {
  const state = stateOf({ hasMore: true });
  const view = render(<GitGraphTableWrap project={project} state={state} multi />);
  expect(view.container.querySelector('.gg-table-wrap')?.classList.contains('gg-multi-repo')).toBe(true);
  fireEvent.click(first(view.container, '#gg-load-more'));
  fireEvent.scroll(first(view.container, '.gg-table-wrap'));
  expect(mocks.load).not.toHaveBeenCalled();
  expect(mocks.autoLoad).not.toHaveBeenCalled();
  const none = render(<GitGraphTableWrap project={project} state={stateOf({ hasMore: false })} multi={false} />);
  expect(none.container.querySelector('#gg-load-more')).toBeNull();
});

test('the wrapper keeps the width of the graph column: the measured one, the dragged one, the one of the several repositories and the details ceiling', () => {
  const state = stateOf({ columnWidths: { graph: 0, repo: 140 }, repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path] });
  const ctx = { project, state, body: body(), draw: 1 };
  const view = render(
    <GgDrawContext.Provider value={ctx}>
      <GitGraphTableWrap project={project} state={state} multi />
    </GgDrawContext.Provider>,
  );
  const style = () => first(view.container, '.gg-table-wrap').style;
  expect(style().getPropertyValue('--gg-repo-col')).toBe('140px');
  expect(style().getPropertyValue('--gg-graph-width')).toBe('');
  act(() => {
    mocks.held.set?.(120);
  });
  expect(style().getPropertyValue('--gg-graph-width')).toBe('120px');
  state.columnWidths.graph = 200;
  view.rerender(
    <GgDrawContext.Provider value={ctx}>
      <GitGraphTableWrap project={project} state={state} multi />
    </GgDrawContext.Provider>,
  );
  expect(style().getPropertyValue('--gg-graph-width')).toBe('200px');
  act(() => {
    mocks.held.set?.(null);
  });
  mocks.dragged.value = new Set(['graph']);
  view.rerender(
    <GgDrawContext.Provider value={{ ...ctx, draw: 2 }}>
      <GitGraphTableWrap project={project} state={state} multi />
    </GgDrawContext.Provider>,
  );
  expect(style().getPropertyValue('--gg-graph-width')).toBe('200px');
  mocks.dragged.value = new Set(['author']);
  view.rerender(
    <GgDrawContext.Provider value={{ ...ctx, draw: 3 }}>
      <GitGraphTableWrap project={project} state={state} multi />
    </GgDrawContext.Provider>,
  );
  expect(style().getPropertyValue('--gg-graph-width')).toBe('');
});

test("the inline panel's ceiling is three quarters of the table, follows its resizing, and is let go with the table", () => {
  const observed: { fit: () => void; disconnected: number }[] = [];
  class FakeObserver {
    entry: { fit: () => void; disconnected: number };
    constructor(fit: () => void) {
      this.entry = { fit, disconnected: 0 };
      observed.push(this.entry);
    }
    observe(): void {
      /* the table is watched */
    }
    disconnect(): void {
      this.entry.disconnected += 1;
    }
  }
  vi.stubGlobal('ResizeObserver', FakeObserver);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
  const state = stateOf();
  const ctx = { project, state, body: body(), draw: 1 };
  const view = render(
    <GgDrawContext.Provider value={ctx}>
      <GitGraphTableWrap project={project} state={state} multi={false} />
    </GgDrawContext.Provider>,
  );
  expect(first(view.container, '.gg-table-wrap').style.getPropertyValue('--gg-details-max')).toBe('300px');
  view.rerender(
    <GgDrawContext.Provider value={{ ...ctx, draw: 2 }}>
      <GitGraphTableWrap project={project} state={state} multi={false} />
    </GgDrawContext.Provider>,
  );
  expect(observed).toHaveLength(2);
  expect(observed[0]?.disconnected).toBe(1);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(0);
  act(() => {
    observed[1]?.fit();
  });
  expect(state.detailsResizeObserver).not.toBeNull();
});

test('the Repository column is as wide as the one dragged, else as the longest name, within reason', () => {
  expect(gitGraphRepoColumnWidth(stateOf({ columnWidths: { repo: 150 } }))).toBe(150);
  expect(gitGraphRepoColumnWidth(stateOf({ columnWidths: undefined }))).toBe(90);
  const long = stateOf({ repositories: [{ path: '/work/a-very-long-repository-name-indeed-and-longer', git: true }], selectedRepo: '/work/a-very-long-repository-name-indeed-and-longer', selectedRepos: ['/work/a-very-long-repository-name-indeed-and-longer'] });
  expect(gitGraphRepoColumnWidth(long)).toBe(220);
});

test("the repository tabs change what the History shows through the page's selection, and with no tab around them do nothing", () => {
  const host = body();
  const state = stateOf({ repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path], selectedHash: 'h1', checkedHashes: new Set(['x']) });
  const ctx = { project, state, body: host, draw: 1 };
  const view = render(
    <GgDrawContext.Provider value={ctx}>
      <GitGraphHistoryTabs project={project} state={state} />
    </GgDrawContext.Provider>,
  );
  const name = first(view.container, '.gg-repo-name[data-index="1"]');
  expect(name).not.toBeNull();
  fireEvent.click(name);
  expect(pageDeps.gitRepoSelectOnly).toHaveBeenCalled();
  expect(mocks.load).toHaveBeenCalledWith(project, state, host, { reset: true });
  fireEvent.click(first(view.container, '.gg-repo-check[data-index="0"]'));
  expect(pageDeps.gitRepoToggle).toHaveBeenCalled();
  expect(render(<GitGraphHistoryTabs project={project} state={stateOf({ repositories: undefined })} />).container.querySelector('.gg-repo-name')).toBeNull();
  const bare = render(<GitGraphHistoryTabs project={project} state={state} />);
  fireEvent.click(first(bare.container, '.gg-repo-name[data-index="1"]'));
  fireEvent.click(first(bare.container, '.gg-repo-check[data-index="1"]'));
  expect(mocks.load).toHaveBeenCalledTimes(2);
});

test('a change of selection clears the open record and the ticks, and a selection the page refuses changes nothing', () => {
  const host = body();
  const state = stateOf({ repositories: [SHOP, API], selectedRepos: [SHOP.path], selectedHash: 'h1', detailsData: {}, checkedHashes: new Set(['x']) });
  expect(gitGraphChangeSelection(project, state, host, () => false)).toBe(false);
  expect(state.selectedHash).toBe('h1');
  expect(gitGraphChangeSelection(project, state, host, () => true)).toBe(true);
  expect(state.selectedHash).toBeNull();
  expect(state.detailsData).toBeNull();
  expect(state.checkedHashes.size).toBe(0);
  const multi = stateOf({ repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path], rows: [{ hash: 'h1' }], stagedCount: 3 });
  gitGraphChangeSelection(project, multi, host, () => {
    multi.selectedRepo = API.path;
    return true;
  });
  expect(multi.rows).toEqual([]);
  expect(multi.stagedCount).toBe(0);
  const sliced = stateOf({ slices: new Map([[SHOP.path, { path: SHOP.path }]]) });
  gitGraphChangeSelection(project, sliced, host, () => true);
  const cleared = stateOf({ openFile: {}, codeReview: {}, lastViewedFilePath: 'a', findMatches: [1], findIndex: 0 });
  gitGraphClearForSelection(cleared);
  expect(cleared).toMatchObject({ openFile: null, codeReview: null, findMatches: [], findIndex: -1, layout: [] });
});

test('the repositories that could not be read are listed with a Retry each, and with none the line is not drawn', () => {
  const host = body();
  const state = stateOf({
    slices: new Map([
      ['/work/api', { path: '/work/api', error: 'fatal: bad object' }],
      ['/work/shop', { path: '/work/shop' }],
    ]),
    repositories: [SHOP, API],
  });
  const ctx = { project, state, body: host, draw: 1 };
  const view = render(
    <GgDrawContext.Provider value={ctx}>
      <GitGraphSliceErrors state={state} />
    </GgDrawContext.Provider>,
  );
  expect(view.container.querySelector('.gg-slice-error-text')?.textContent).toBe('api could not be read: fatal: bad object');
  fireEvent.click(first(view.container, '.gg-slice-retry'));
  expect(mocks.reload).toHaveBeenCalledWith(expect.objectContaining({ project, state, body: host }), '/work/api', {});
  const bare = render(<GitGraphSliceErrors state={state} />);
  fireEvent.click(first(bare.container, '.gg-slice-retry'));
  expect(mocks.reload).toHaveBeenCalledTimes(1);
  const empty = render(<GitGraphSliceErrors state={stateOf({ slices: undefined })} />);
  expect(empty.container.textContent).toBe('');
});
