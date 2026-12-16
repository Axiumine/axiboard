// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph table (table.tsx): the header and its column drag, the rows with their pills, avatars, ticks, marks
// and tooltips, and what the table body does with a click, a double click, a right click and a hover.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  doubleClick: vi.fn(() => null),
  contextMenu: vi.fn(),
  closeDetails: vi.fn(),
  openDetails: vi.fn(),
  loadGraph: vi.fn(() => Promise.resolve()),
}));

vi.mock('./menu-ctx', () => ({ gitGraphHandleDoubleClick: mocks.doubleClick, gitGraphOpenContextMenu: mocks.contextMenu }));
import * as Details from './details';
import * as Data from './data';
import { gitGraphNotify } from './root';
import { pageDeps } from './page-deps';
import {
  GG_COLUMNS, GitGraphHeader, GitGraphRows, GitGraphTBody, GitGraphCompareSlot,
  GitGraphSelectedCount, GitGraphNoRows, GitGraphClip, gitGraphDraggedColumns, gitGraphFindMarks, gitGraphFlashRow, gitGraphNoteColumnDrag,
  gitGraphScrollAutoLoad, gitGraphSetGraphClip, gitGraphStartColumnResize,
} from './table';
import type { GgRow } from './types';
import { REPOS, makeState, project, row, wrap } from './table.scenarios';

beforeEach(() => {
  vi.useFakeTimers();
  window.api = {} as typeof window.api;
  // details.tsx and data.ts import this module in a cycle: spies on them, not module mocks, reach its calls.
  vi.spyOn(Details, 'GgInlineDetails').mockImplementation(() => <div id="gg-details-inline"><span data-gg-kind="file" id="inline-file">f</span><span data-gg-kind="link" data-gg-hash="x1" id="inline-link">l</span></div>);
  vi.spyOn(Details, 'gitGraphCloseDetails').mockImplementation(mocks.closeDetails);
  vi.spyOn(Details, 'gitGraphOpenDetails').mockImplementation(mocks.openDetails);
  vi.spyOn(Data, 'gitGraphLoadGraph').mockImplementation(mocks.loadGraph);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const fn of Object.values(mocks)) fn.mockClear();
});

describe('the header', () => {
  test('shows the columns that are on, with the widths the state holds, and no Repository column for one repository', () => {
    const state = makeState();
    state.columns.author = false;
    state.columnWidths.date = 140;
    const { container } = render(<GitGraphHeader state={state} />);
    expect([...container.querySelectorAll('.gg-th')].map(c => c.getAttribute('data-col'))).toEqual(['select', 'graph', 'description', 'date', 'commit']);
    expect(container.querySelector<HTMLElement>('[data-col="date"]')?.style.width).toBe('140px');
    expect(container.querySelector<HTMLElement>('[data-col="graph"]')?.getAttribute('style')).toBeNull();
    expect(GG_COLUMNS.map(c => c.key)).toContain('repo');
  });

  test('with several repositories the Repository column comes first', () => {
    const state = makeState();
    state.repositories = REPOS;
    state.selectedRepos = ['/w/a', '/w/b'];
    vi.spyOn(pageDeps, 'gitRepoSelectionOf').mockReturnValue({ primary: '/w/a', paths: ['/w/a', '/w/b'] });
    const { container } = render(<GitGraphHeader state={state} />);
    expect(container.querySelectorAll('.gg-th').item(1).getAttribute('data-col')).toBe('repo');
  });

  test('a right click opens the context menu of the header, a pointer down on an edge starts a drag; without a draw neither', () => {
    const state = makeState();
    const body = document.createElement('div');
    const first = render(wrap(<GitGraphHeader state={state} />, state, body));
    fireEvent.contextMenu(first.container.querySelector('#gg-thead') as HTMLElement, { clientX: 5, clientY: 6 });
    expect(mocks.contextMenu).toHaveBeenCalledWith(project, state, body, first.container.querySelector('#gg-thead'), { x: 5, y: 6 });
    const resizer = first.container.querySelector('.gg-col-resizer[data-col="date"]') as HTMLElement;
    const cell = resizer.closest('.gg-th') as HTMLElement;
    vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue({ width: 100 } as DOMRect);
    fireEvent.pointerDown(resizer, { clientX: 10 });
    document.dispatchEvent(new MouseEvent('pointermove', { clientX: 60 }));
    expect(state.columnWidths.date).toBe(150);
    document.dispatchEvent(new MouseEvent('pointermove', { clientX: -500 }));
    expect(state.columnWidths.date).toBe(30);
    expect(gitGraphDraggedColumns(state)?.has('date')).toBe(true);
    const patch = vi.spyOn(pageDeps, 'gitGraphPatchRepoConfig').mockImplementation(() => undefined as never);
    document.dispatchEvent(new MouseEvent('pointerup'));
    expect(patch).toHaveBeenCalledWith(project, state, { columnWidths: { date: 30 } });
    expect((JSON.parse(localStorage.getItem('gitGraph.ui.p1') ?? '{}') as { columnWidths: unknown }).columnWidths).toEqual({ date: 30 });
    document.dispatchEvent(new MouseEvent('pointermove', { clientX: 999 }));
    expect(state.columnWidths.date).toBe(30);
    first.unmount();

    const second = render(<GitGraphHeader state={state} />);
    fireEvent.contextMenu(second.container.querySelector('#gg-thead') as HTMLElement);
    fireEvent.pointerDown(second.container.querySelector('.gg-col-resizer') as HTMLElement);
    expect(mocks.contextMenu).toHaveBeenCalledTimes(1);
  });

  test('a drag started by hand follows the pointer and ends on its release', () => {
    const state = makeState();
    const cell = document.createElement('div');
    cell.className = 'gg-th';
    const handle = document.createElement('span');
    cell.appendChild(handle);
    vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue({ width: 80 } as DOMRect);
    const down = new MouseEvent('pointerdown', { clientX: 0, cancelable: true });
    Object.defineProperty(down, 'currentTarget', { value: handle });
    vi.spyOn(pageDeps, 'gitGraphPatchRepoConfig').mockImplementation(() => undefined as never);
    gitGraphStartColumnResize(project, state, down as unknown as PointerEvent, 'commit');
    expect(down.defaultPrevented).toBe(true);
    document.dispatchEvent(new MouseEvent('pointermove', { clientX: 20 }));
    expect(state.columnWidths.commit).toBe(100);
    document.dispatchEvent(new MouseEvent('pointerup'));
    gitGraphNoteColumnDrag(state, 'x');
    expect([...(gitGraphDraggedColumns(state) ?? [])].sort((a, b) => a.localeCompare(b))).toEqual(['commit', 'x']);
    expect(gitGraphDraggedColumns(makeState())).toBeUndefined();
  });
});

describe('the rows and the table body', () => {
  const rows = (): GgRow[] => [row('r1'), row('r2'), row('r3')];

  test('no commits: a line that says so', () => {
    const state = makeState([]);
    const { container } = render(<GitGraphRows project={project} state={state} />);
    expect(container.textContent).toBe('No commits yet.');
    expect(render(<GitGraphNoRows state={state} />).container.querySelector('.gg-empty-row')).not.toBeNull();
  });

  test('the inline record goes under the row it belongs to, for a comparison under the row clicked first, else at the end', () => {
    const state = makeState(rows());
    state.detailsLocation = 'inline';
    state.detailsData = { mode: 'single', hash: 'r2' };
    const order = (el: HTMLElement) => [...el.children].map(c => c.id || (c as HTMLElement).dataset.ggHash);
    let { container } = render(<GitGraphRows project={project} state={state} />);
    expect(order(container)).toEqual(['r1', 'r2', 'gg-details-inline', 'r3']);
    state.detailsData = { mode: 'compare', hash: 'r1' };
    state.selectedHash = 'r3';
    ({ container } = render(<GitGraphRows project={project} state={state} />));
    expect(order(container)).toEqual(['r1', 'r2', 'r3', 'gg-details-inline']);
    state.selectedHash = 'gone';
    ({ container } = render(<GitGraphRows project={project} state={state} />));
    expect(order(container)).toEqual(['r1', 'r2', 'r3', 'gg-details-inline']);
    state.detailsLocation = 'bottom';
    ({ container } = render(<GitGraphRows project={project} state={state} />));
    expect(order(container)).toEqual(['r1', 'r2', 'r3']);
  });

  test('the ticks and marks of the draw reach the rows', () => {
    const state = makeState(rows());
    state.checkedHashes = new Set(['r2']);
    gitGraphFindMarks(state).set(0, 'match');
    const { container } = render(wrap(<GitGraphTBody project={project} state={state} />, state, document.createElement('div'), 7));
    const classes = () => [...container.querySelectorAll('.gg-row')].map(r => r.className);
    expect(classes()[0]).toContain('gg-find-match');
    expect(classes()[1]).toContain('gg-row-checked');
    state.checkedHashes.add('r3');
    gitGraphNotify(state, 'checks');
    expect(classes()[2]).toContain('gg-row-checked');
  });

  test('a row flashes for 900 ms; a second flash takes over, and the first one\'s end leaves it alone', () => {
    const state = makeState(rows());
    const body = document.createElement('div');
    const { container } = render(wrap(<GitGraphTBody project={project} state={state} />, state, body, 0));
    const flashing = () => [...container.querySelectorAll('.gg-row')].map(r => r.classList.contains('gg-flash'));
    gitGraphFlashRow(state, body, 99);
    expect(flashing()).toEqual([false, false, false]);
    act(() => gitGraphFlashRow(state, body, 2));
    expect(flashing()).toEqual([false, false, true]);
    act(() => { vi.advanceTimersByTime(900); });
    expect(flashing()).toEqual([false, false, false]);
    act(() => gitGraphFlashRow(state, body, 1));
    act(() => { vi.advanceTimersByTime(10); });
    act(() => gitGraphFlashRow(state, body, 0));
    act(() => { vi.advanceTimersByTime(890); });
    expect(flashing()).toEqual([true, false, false]);
    act(() => { vi.advanceTimersByTime(20); });
    expect(flashing()).toEqual([false, false, false]);
  });

  test('a state with no ticks and no repository list still draws its rows', () => {
    const state = makeState(rows());
    state.checkedHashes = undefined as never;
    state.repositories = null;
    const { container } = render(wrap(<GitGraphTBody project={project} state={state} />, state, document.body, 1));
    expect(container.querySelectorAll('.gg-row')).toHaveLength(3);
  });

  test('a History of several repositories draws the name of each row\'s repository', () => {
    const state = makeState([row('r0:a', { repoPath: '/w/a' }), row('r1:b', { repoPath: '/w/b' })]);
    state.repositories = REPOS;
    state.selectedRepos = ['/w/a', '/w/b'];
    vi.spyOn(pageDeps, 'gitRepoSelectionOf').mockReturnValue({ primary: '/w/a', paths: ['/w/a', '/w/b'] });
    vi.spyOn(pageDeps, 'gitRepoColors').mockReturnValue({});
    vi.spyOn(pageDeps, 'gitRepoTabLabel').mockImplementation(repo => (repo as { path: string }).path.slice(-1));
    const { container } = render(<GitGraphRows project={project} state={state} />);
    expect([...container.querySelectorAll('.gg-cell-repo')].map(c => c.textContent)).toEqual(['a', 'b']);
  });

  test('the graph clip is drawn over the rows for its draw, and taken away', () => {
    const state = makeState(rows());
    const { container } = render(wrap(<GitGraphTBody project={project} state={state} />, state, document.body, 3));
    const tbody = container.querySelector('#gg-tbody') as HTMLElement;
    gitGraphSetGraphClip(document.createElement('div'), { svg: '<svg/>', height: '3px' });
    gitGraphSetGraphClip(tbody, { svg: '<svg class="lanes" width="1" height="2"></svg>', height: '2px' });
    expect(tbody.querySelector('.gg-graph-clip .lanes')).not.toBeNull();
    expect(tbody.querySelector<HTMLElement>('.gg-graph-clip')?.style.height).toBe('2px');
    gitGraphSetGraphClip(tbody, null);
    expect(tbody.querySelector('.gg-graph-clip')).toBeNull();
    expect(render(<GitGraphClip height={4} svg="<svg></svg>" />).container.querySelector('.gg-graph-clip')).not.toBeNull();
  });

  describe('the body hears the rows', () => {
    const rowEl = (c: HTMLElement, hash: string) => c.querySelector(`.gg-row[data-gg-hash="${hash}"]`) as HTMLElement;

    test('a click opens the record of the row; a click on the tick box ticks it instead; one outside any row does nothing', () => {
      const state = makeState(rows());
      const body = document.createElement('div');
      const { container } = render(wrap(<GitGraphTBody project={project} state={state} />, state, body));
      fireEvent.click(rowEl(container, 'r1').querySelector('.gg-cell-description') as HTMLElement);
      expect(mocks.openDetails).toHaveBeenCalledTimes(1);
      expect(state.selectedHash).toBe('r1');
      fireEvent.click(rowEl(container, 'r2').querySelector('.gg-select-box') as HTMLElement);
      expect(state.checkedHashes.has('r2')).toBe(true);
      expect(mocks.openDetails).toHaveBeenCalledTimes(1);
      fireEvent.click(container.querySelector('#gg-tbody') as HTMLElement);
      expect(mocks.openDetails).toHaveBeenCalledTimes(1);
    });

    test('the files and links of the inline record keep their own clicks, the table does not take them', () => {
      const state = makeState(rows());
      state.detailsLocation = 'inline';
      state.detailsData = { mode: 'single', hash: 'r1' };
      const { container } = render(wrap(<GitGraphTBody project={project} state={state} />, state, document.body));
      fireEvent.click(container.querySelector('#inline-file') as HTMLElement);
      fireEvent.click(container.querySelector('#inline-link') as HTMLElement);
      fireEvent.contextMenu(container.querySelector('#inline-file') as HTMLElement);
      expect(mocks.openDetails).not.toHaveBeenCalled();
      expect(mocks.contextMenu).not.toHaveBeenCalled();
    });

    test('a double click is given to the menus\' handler with the repository, but not from the tick box', () => {
      const state = makeState(rows());
      state.refs = { heads: [{ name: 'main' }] };
      const body = document.createElement('div');
      const { container } = render(wrap(<GitGraphTBody project={project} state={state} />, state, body));
      fireEvent.doubleClick(rowEl(container, 'r1').querySelector('.gg-cell-description') as HTMLElement);
      expect(mocks.doubleClick).toHaveBeenCalledTimes(1);
      const call = mocks.doubleClick.mock.calls[0] as unknown as [unknown, unknown, unknown, unknown, { projectId: string; repoPath: string; localBranchNames: Set<string> }];
      expect(call[4].projectId).toBe('p1');
      expect(call[4].repoPath).toBe('/w/a');
      expect([...call[4].localBranchNames]).toEqual(['main']);
      fireEvent.doubleClick(rowEl(container, 'r1').querySelector('.gg-select-box') as HTMLElement);
      fireEvent.doubleClick(container.querySelector('#gg-tbody') as HTMLElement);
      expect(mocks.doubleClick).toHaveBeenCalledTimes(1);
    });

    test('a right click opens the menu of the element, and one outside any row leaves the browser\'s menu', () => {
      const state = makeState(rows());
      const { container } = render(wrap(<GitGraphTBody project={project} state={state} />, state, document.body));
      fireEvent.contextMenu(rowEl(container, 'r3'), { clientX: 8, clientY: 9 });
      expect(mocks.contextMenu).toHaveBeenCalledWith(project, state, document.body, rowEl(container, 'r3'), { x: 8, y: 9 });
      expect(fireEvent.contextMenu(container.querySelector('#gg-tbody') as HTMLElement)).toBe(true);
      expect(mocks.contextMenu).toHaveBeenCalledTimes(1);
    });

    test('a hover over the elements of the inline record gives them the tooltip of the commit they name', () => {
      const state = makeState(rows());
      state.detailsLocation = 'inline';
      state.detailsData = { mode: 'single', hash: 'r1' };
      const { container } = render(wrap(<GitGraphTBody project={project} state={state} />, state, document.body));
      const link = container.querySelector('#inline-link') as HTMLElement;
      fireEvent.mouseOver(link, { relatedTarget: container.querySelector('#gg-tbody') });
      expect(link.title).toBe('');
      link.dataset.ggHash = 'r2';
      fireEvent.mouseOver(link, { relatedTarget: container.querySelector('#gg-tbody') });
      expect(link.title).toBe('subject r2');
      link.title = '';
      fireEvent.mouseOver(link, { relatedTarget: link });
      expect(link.title).toBe('');
      fireEvent.mouseOver(container.querySelector('#gg-tbody') as HTMLElement);
      fireEvent.mouseOver(rowEl(container, 'r1'));
    });

    test('without a draw the body listens to nothing', () => {
      const state = makeState(rows());
      const { container } = render(<GitGraphTBody project={project} state={state} />);
      fireEvent.click(rowEl(container, 'r1'));
      fireEvent.doubleClick(rowEl(container, 'r1'));
      fireEvent.contextMenu(rowEl(container, 'r1'));
      fireEvent.mouseOver(rowEl(container, 'r1'));
      expect(mocks.openDetails).not.toHaveBeenCalled();
      expect(mocks.doubleClick).not.toHaveBeenCalled();
      expect(mocks.contextMenu).not.toHaveBeenCalled();
    });
  });
});

describe('the toolbar parts', () => {
  test('the Compare slot opens the comparison in a popup or in a window, from its buttons only', () => {
    const state = makeState([row('r1'), row('r2'), row('r3')]);
    state.checkedHashes = new Set(['r1', 'r2']);
    vi.spyOn(pageDeps, 'gitGraphCompareOrder').mockImplementation((_rows, hashes) => [...hashes as Iterable<string>] as never);
    const popup = vi.spyOn(pageDeps, 'gitGraphShowComparePopup').mockImplementation(() => undefined);
    vi.spyOn(pageDeps, 'gitGraphCompareSpecFor').mockReturnValue({ projectId: 'p1', repoPath: '/w/a', hashes: ['r1', 'r2'], labels: [], subjects: [] });
    const open = vi.fn(() => Promise.resolve({}));
    window.api = { openGitCompareWindow: open } as unknown as typeof window.api;
    const { container } = render(wrap(<GitGraphCompareSlot state={state} />, state));
    const slot = container.querySelector('#gg-compare-slot') as HTMLElement;
    fireEvent.click(slot);
    expect(popup).not.toHaveBeenCalled();
    const button = container.querySelector('#gg-compare-btn') as HTMLElement;
    expect(button).not.toBeNull();
    fireEvent.click(button);
    expect(popup).toHaveBeenCalledTimes(1);
    fireEvent.click(container.querySelector('#gg-compare-window-btn') as HTMLElement);
    expect(open).toHaveBeenCalledWith('p1', '/w/a', ['r1', 'r2'], [], []);
    const bare = render(<GitGraphCompareSlot state={state} />);
    fireEvent.click(bare.container.querySelector('#gg-compare-btn') as HTMLElement);
    expect(popup).toHaveBeenCalledTimes(1);
    state.checkedHashes = undefined as never;
    const none = render(wrap(<GitGraphCompareSlot state={state} />, state));
    expect(none.container.querySelector('#gg-compare-slot')).not.toBeNull();
    expect(none.container.querySelector('#gg-compare-btn')).toBeNull();
  });

  test('the count of ticked commits shows while the first column does', () => {
    const state = makeState([row('r1')]);
    vi.spyOn(pageDeps, 'gitGraphCompareOrder').mockImplementation((_rows, hashes) => [...hashes as Iterable<string>] as never);
    const { container } = render(<GitGraphSelectedCount state={state} />);
    expect(container.textContent).toBe('');
    state.selecting = true;
    state.checkedHashes = new Set(['r1']);
    gitGraphNotify(state, 'checks');
    expect(container.textContent).toBe('1 selected');
  });

  test('the table scroll loads the next commits near its end, only when there are more and none are loading', () => {
    const state = makeState([row('r1')]);
    const wrapEl = document.createElement('div');
    Object.defineProperty(wrapEl, 'scrollHeight', { value: 1000 });
    Object.defineProperty(wrapEl, 'clientHeight', { value: 300 });
    state.hasMore = true;
    wrapEl.scrollTop = 100;
    gitGraphScrollAutoLoad(project, state, document.body, wrapEl);
    expect(mocks.loadGraph).not.toHaveBeenCalled();
    wrapEl.scrollTop = 640;
    gitGraphScrollAutoLoad(project, state, document.body, wrapEl);
    expect(mocks.loadGraph).toHaveBeenCalledWith(project, state, document.body, { reset: false });
    state.loadingMore = true;
    gitGraphScrollAutoLoad(project, state, document.body, wrapEl);
    state.loadingMore = false;
    state.hasMore = false;
    gitGraphScrollAutoLoad(project, state, document.body, wrapEl);
    expect(mocks.loadGraph).toHaveBeenCalledTimes(1);
  });
});
