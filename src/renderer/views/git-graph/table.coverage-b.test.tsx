// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph table's functions (table.tsx) that are not components: what follows a draw of the rows (the graph clip,
// the column width, the avatars asked for), the avatars, the ancestor walk, a click on a row, Compare and the
// selection of commits.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import * as Details from './details';
import * as Data from './data';
import * as Render from './render';
import { pageDeps } from './page-deps';
import { gitGraphNotify } from './root';
import { gitGraphNewSlice, gitGraphState } from './state';
import {
  GitGraphSelectedCount, GitGraphTBody, gitGraphAvatarUrlFor, gitGraphAvatarsEnabled, gitGraphCheckedCount, gitGraphClearFindMarks,
  gitGraphCompareBase, gitGraphCompareSpec, gitGraphCompareWithSelected, gitGraphFindMarks, gitGraphHandleRowClick, gitGraphHoldGraphWidth,
  gitGraphInSelectCell, gitGraphIsAncestor, gitGraphIsOpenRecord, gitGraphOpenCompare, gitGraphQueueAvatarFetch, gitGraphRefreshChecks,
  gitGraphRepoMeta, gitGraphRowsDrawn, gitGraphSelectionMenuItems, gitGraphSetSelecting, gitGraphShowTooltip, gitGraphToggleChecked,
} from './table';
import { GgDrawContext } from './root';
import type { GgProject, GgRow, GgState } from './types';
import { at, rowOf } from './table.scenarios';
import { callLoosely, invoke } from '../../../../testing/git-graph/kit';
import { must } from '../../../../testing/must';
import { fieldsIn } from '../../../common/unknown-values';

const project: GgProject = { id: 'p1', name: 'proj', path: '/w/proj' };
const REPOS = [{ path: '/w/a', git: true, colorKey: 'ka' }, { path: '/w/b', git: true }];
const row = (hash: string, extra: { [K in keyof GgRow]?: GgRow[K] | undefined } = {}): GgRow => rowOf({ hash, shortHash: hash.slice(0, 7), kind: 'commit', parents: [], subject: `subject ${hash}` }, extra);

let n = 0;
function makeState(rows: GgRow[] = []): GgState {
  const state = gitGraphState(`table-b-${n++}`);
  state.repositories = REPOS;
  state.selectedRepo = '/w/a';
  state.rows = rows;
  state.layout = rows.map((_, i) => ({ lane: 0, colorIndex: i, edges: [] }));
  return state;
}

beforeEach(() => {
  Reflect.set(window, 'api', {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the Repository column', () => {
  test('names each repository by its tab\'s label, else its path, in the color of its tab', () => {
    const state = makeState();
    vi.spyOn(pageDeps, 'gitRepoColors').mockReturnValue({ ka: '#aa0000' });
    vi.spyOn(pageDeps, 'gitRepoTabLabel').mockImplementation(repo => (fieldsIn(repo).path === '/w/a' ? 'alpha' : ''));
    expect(gitGraphRepoMeta(project, state)).toEqual({
      '/w/a': { name: 'alpha', color: '#aa0000', title: '/w/a' },
      '/w/b': { name: '/w/b', color: '', title: '/w/b' },
    });
    state.repositories = null;
    expect(gitGraphRepoMeta(project, state)).toEqual({});
  });
});

describe('Find marks', () => {
  test('a new draw clears the marks of an earlier search, and a state without marks is fine', () => {
    const state = makeState();
    gitGraphClearFindMarks(state);
    gitGraphFindMarks(state).set(1, 'current');
    gitGraphClearFindMarks(state);
    expect(gitGraphFindMarks(state).size).toBe(0);
  });
});

describe('what follows a draw of the rows', () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="94" height="210"><path d="M0 0"/></svg>';
  let wrap: HTMLElement;
  let body: HTMLElement;
  let unmount: () => void;

  /** The table as the tab draws it: a wrapper that holds the graph width, a tbody of rows. */
  function drawTable(state: GgState): void {
    body = document.createElement('div');
    document.body.appendChild(body);
    wrap = document.createElement('div');
    wrap.className = 'gg-table-wrap';
    body.appendChild(wrap);
    const view = render(
      <GgDrawContext.Provider value={{ project, state, body, draw: 1 }}><GitGraphTBody project={project} state={state} /></GgDrawContext.Provider>,
      { container: wrap },
    );
    unmount = view.unmount;
  }

  beforeEach(() => { vi.spyOn(Data, 'gitGraphStillActive').mockReturnValue(true); });
  afterEach(() => { unmount(); body.remove(); });

  test('the graph is measured against the rows, drawn over them, and the column fits it', () => {
    const state = makeState([row('r1', { authorEmail: 'a@x.org' }), row('r2', { authorEmail: 'a@x.org' }), row('r3', { kind: 'stash', authorEmail: 'b@x.org' }), row('r4')]);
    state.globalFetchAvatars = true;
    drawTable(state);
    const render_ = vi.spyOn(Render, 'gitGraphRenderGraphSvg').mockReturnValue(SVG);
    const setWidth = vi.fn();
    gitGraphHoldGraphWidth(wrap, setWidth);
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return Number(this.dataset.rowIndex) * 20; });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(20);
    Object.defineProperty(body.querySelector('#gg-tbody'), 'scrollHeight', { value: 80 });
    const fetched = vi.fn(() => Promise.resolve({ ok: true, url: 'https://img.example/a.png' }));
    Reflect.set(window, 'api', { getGitGraphAvatarUrl: fetched });
    gitGraphRowsDrawn(project, state, body);
    const opts = at(at(render_.mock.calls, 0), 2);
    expect(opts).toMatchObject({ rowY: [10, 30, 50, 70], height: 80, bendHeight: 20, style: 'rounded' });
    expect(body.querySelector('.gg-graph-clip')?.innerHTML).toContain('<path');
    expect(body.querySelector<HTMLElement>('.gg-graph-clip')?.style.height).toBe('210px');
    expect(setWidth).toHaveBeenCalledWith(100);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(fetched).toHaveBeenCalledWith('p1', '/w/a', 'a@x.org');
  });

  test('rows with no layout yet are drawn unmeasured, and a narrow graph keeps the column at 60', () => {
    const state = makeState([row('r1'), row('r2')]);
    drawTable(state);
    const render_ = vi.spyOn(Render, 'gitGraphRenderGraphSvg').mockReturnValue('<svg width="10" height="4"></svg>');
    const setWidth = vi.fn();
    gitGraphHoldGraphWidth(wrap, setWidth);
    gitGraphRowsDrawn(project, state, body);
    expect(at(at(render_.mock.calls, 0), 2)).toMatchObject({ rowY: null, height: undefined, bendHeight: undefined });
    expect(setWidth).toHaveBeenCalledWith(60);
  });

  test('a svg without a size says "nullpx" and the column keeps to the least width; a table with no setter is left alone', () => {
    const state = makeState([row('r1')]);
    drawTable(state);
    vi.spyOn(Render, 'gitGraphRenderGraphSvg').mockReturnValue('<g></g>');
    gitGraphRowsDrawn(project, state, body);
    expect(body.querySelector<HTMLElement>('.gg-graph-clip')?.style.height).toBe('');
    const setWidth = vi.fn();
    gitGraphHoldGraphWidth(wrap, setWidth);
    gitGraphRowsDrawn(project, state, body);
    expect(setWidth).toHaveBeenCalledWith(60);
  });

  test('nothing to do without a table body or without graph cells; the avatars are still asked for', () => {
    const state = makeState([row('r1', { authorEmail: 'a@x.org' })]);
    const fetched = vi.fn(() => Promise.resolve({ ok: false }));
    Reflect.set(window, 'api', { getGitGraphAvatarUrl: fetched });
    const empty = document.createElement('div');
    gitGraphRowsDrawn(project, state, empty);
    expect(fetched).not.toHaveBeenCalled();
    empty.innerHTML = '<div id="gg-tbody"></div>';
    gitGraphRowsDrawn(project, state, empty);
    expect(fetched).not.toHaveBeenCalled();
    state.globalFetchAvatars = true;
    gitGraphRowsDrawn(project, state, empty);
    expect(fetched).toHaveBeenCalledTimes(1);
    drawTable(state);
  });
});

describe('avatars', () => {
  test('on by the repository\'s own setting, else by the global one', () => {
    const state = makeState();
    expect(gitGraphAvatarsEnabled(state)).toBe(false);
    state.globalFetchAvatars = true;
    expect(gitGraphAvatarsEnabled(state)).toBe(true);
    state.repoConfig = { fetchAvatars: false };
    expect(gitGraphAvatarsEnabled(state)).toBe(false);
    state.repoConfig = { fetchAvatars: true };
    state.globalFetchAvatars = false;
    expect(gitGraphAvatarsEnabled(state)).toBe(true);
    state.repoConfig = {};
    expect(gitGraphAvatarsEnabled(state, Object.assign(gitGraphNewSlice('/w/a'), { repoConfig: { fetchAvatars: false } }))).toBe(false);
    expect(gitGraphAvatarsEnabled(state)).toBe(false);
  });

  test('the URL known for an e-mail address, in any case', () => {
    const state = makeState();
    state.avatarCache = new Map<string, string | null>([['a@x.org', 'https://img.example/a'], ['n@x.org', null]]);
    expect(gitGraphAvatarUrlFor(state, ' A@X.org ')).toBe('https://img.example/a');
    expect(gitGraphAvatarUrlFor(state, 'n@x.org')).toBeNull();
    expect(gitGraphAvatarUrlFor(state, 'none@x.org')).toBeNull();
    expect(gitGraphAvatarUrlFor(state, '')).toBeNull();
    expect(gitGraphAvatarUrlFor(state, undefined)).toBeNull();
    Reflect.set(state, 'avatarCache', null);
    expect(gitGraphAvatarUrlFor(state, 'a@x.org')).toBeNull();
  });

  describe('gitGraphQueueAvatarFetch', () => {
    const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
    let fetched: ReturnType<typeof vi.fn>;
    beforeEach(() => {
      fetched = vi.fn(() => Promise.resolve({ ok: true, url: 'https://img.example/a.png' }));
      Reflect.set(window, 'api', { getGitGraphAvatarUrl: fetched });
      vi.spyOn(Data, 'gitGraphStillActive').mockReturnValue(true);
    });

    test('asks once for an address, through the repository given or the selected one, and keeps what it gets', async () => {
      const state = makeState();
      const body = document.createElement('div');
      document.body.appendChild(body);
      gitGraphQueueAvatarFetch({ project, state, body }, ' A@X.org ', '/w/b');
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org', '/w/b');
      expect(fetched).toHaveBeenCalledTimes(1);
      expect(fetched).toHaveBeenCalledWith('p1', '/w/b', ' A@X.org ');
      await settle();
      expect(state.avatarCache.get('a@x.org')).toBe('https://img.example/a.png');
      expect(state.avatarPending.has('a@x.org')).toBe(false);
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org');
      expect(fetched).toHaveBeenCalledTimes(1);
      gitGraphQueueAvatarFetch({ project, state, body }, 'c@x.org');
      expect(fetched).toHaveBeenLastCalledWith('p1', '/w/a', 'c@x.org');
      body.remove();
    });

    test('an answer that is not ok has no URL; a tab that went away or is not shown is not redrawn', async () => {
      const state = makeState();
      fetched.mockResolvedValueOnce({ ok: false, url: 'x' }).mockResolvedValueOnce(undefined).mockResolvedValueOnce({ ok: true });
      const body = document.createElement('div');
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org');
      gitGraphQueueAvatarFetch({ project, state, body }, 'b@x.org');
      document.body.appendChild(body);
      vi.spyOn(Data, 'gitGraphStillActive').mockReturnValue(false);
      gitGraphQueueAvatarFetch({ project, state, body }, 'c@x.org');
      await settle();
      expect([...state.avatarCache]).toEqual([['a@x.org', null], ['b@x.org', null], ['c@x.org', null]]);
      body.remove();
    });

    test('no address, no cache or no repository to ask through: nothing is asked', () => {
      const state = makeState();
      const body = document.createElement('div');
      gitGraphQueueAvatarFetch({ project, state, body }, '');
      Reflect.set(state, 'avatarCache', undefined);
      Reflect.set(state, 'avatarPending', undefined);
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org', '/w/gone');
      expect(state.avatarCache).toEqual(new Map());
      expect(state.avatarPending).toEqual(new Set());
      expect(fetched).not.toHaveBeenCalled();
      state.repositories = null;
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org');
      expect(fetched).not.toHaveBeenCalled();
    });
  });
});

describe('gitGraphIsAncestor', () => {
  const rows = [row('d', { parents: ['c', 'b'] }), row('c', { parents: ['a'] }), row('b', { parents: ['a', 'c'] }), row('a', { parents: undefined })];

  test('a parent, an indirect parent, a commit that is not one, and a history that is not loaded', () => {
    expect(gitGraphIsAncestor(rows, 'c', 'd')).toBe(true);
    expect(gitGraphIsAncestor(rows, 'a', 'd')).toBe(true);
    expect(gitGraphIsAncestor(rows, 'd', 'a')).toBe(false);
    expect(gitGraphIsAncestor(rows, 'x', 'd')).toBe(false);
    expect(gitGraphIsAncestor(rows, 'a', 'unknown')).toBe(false);
    expect(gitGraphIsAncestor(null, 'a', 'd')).toBe(false);
    expect(gitGraphIsAncestor(undefined, 'a', 'd')).toBe(false);
  });
});

describe('a click on a row', () => {
  let state: GgState;
  const body = document.createElement('div');
  const el = (hash?: string): HTMLElement => {
    const e = document.createElement('div');
    if (hash) e.dataset.ggHash = hash;
    return e;
  };
  const click = (init: MouseEventInit = {}) => new MouseEvent('click', init);

  beforeEach(() => {
    state = makeState([row('new1'), row('mid2'), row('old3')]);
    vi.spyOn(Details, 'gitGraphOpenDetails').mockImplementation(() => undefined);
    vi.spyOn(Details, 'gitGraphCloseDetails').mockImplementation(() => undefined);
    vi.spyOn(pageDeps, 'gitGraphShowComparePopup').mockImplementation(() => undefined);
  });

  test('opens the record of the row and selects it', () => {
    state.compareHash = 'x';
    gitGraphHandleRowClick({ project, state, body }, el('mid2'), click());
    expect(state.selectedHash).toBe('mid2');
    expect(state.compareHash).toBeNull();
    expect(Details.gitGraphOpenDetails).toHaveBeenCalledWith(project, state, body, state.rows[1]);
  });

  test('a click on the open record closes it, and one on a comparison does not', () => {
    state.detailsData = { mode: 'single', hash: 'mid2' };
    gitGraphHandleRowClick({ project, state, body }, el('mid2'), click());
    expect(Details.gitGraphCloseDetails).toHaveBeenCalledTimes(1);
    expect(Details.gitGraphOpenDetails).not.toHaveBeenCalled();
    expect(gitGraphIsOpenRecord(state, 'mid2')).toBe(true);
    expect(gitGraphIsOpenRecord(state, 'new1')).toBe(false);
    state.detailsData = { mode: 'compare', hash: 'mid2' };
    expect(gitGraphIsOpenRecord(state, 'mid2')).toBe(false);
    state.detailsData = null;
    expect(gitGraphIsOpenRecord(state, 'mid2')).toBe(false);
  });

  test('a row without a hash, or the second click of a double click, does nothing', () => {
    gitGraphHandleRowClick({ project, state, body }, el(), click());
    gitGraphHandleRowClick({ project, state, body }, el('mid2'), click({ detail: 2 }));
    gitGraphHandleRowClick({ project, state, body }, el('mid2'), new MouseEvent('click', { detail: 0 }));
    expect(Details.gitGraphOpenDetails).toHaveBeenCalledTimes(1);
  });

  test('with Ctrl or Cmd it compares with the commit that is open, else it opens the row as a click', () => {
    state.selectedHash = 'new1';
    gitGraphHandleRowClick({ project, state, body }, el('old3'), click({ ctrlKey: true }));
    expect(pageDeps.gitGraphShowComparePopup).toHaveBeenCalledTimes(1);
    expect(Details.gitGraphOpenDetails).not.toHaveBeenCalled();
    state.selectedHash = 'old3';
    gitGraphHandleRowClick({ project, state, body }, el('old3'), click({ metaKey: true }));
    expect(pageDeps.gitGraphShowComparePopup).toHaveBeenCalledTimes(1);
    expect(Details.gitGraphOpenDetails).toHaveBeenCalledTimes(1);
  });
});

describe('Compare', () => {
  let state: GgState;
  const body = document.createElement('div');
  beforeEach(() => {
    state = makeState([row('#uncommitted', { kind: 'uncommitted' }), row('new1abcdef'), row('mid2', { shortHash: undefined }), row('old3')]);
    vi.spyOn(Details, 'gitGraphCloseDetails').mockImplementation(() => undefined);
    vi.spyOn(pageDeps, 'gitGraphShowComparePopup').mockImplementation(() => undefined);
  });

  test('the base is the open commit, else the only one ticked; with none or several there is no base', () => {
    expect(gitGraphCompareBase(state)).toBeNull();
    state.checkedHashes = new Set(['new1abcdef', 'old3']);
    expect(gitGraphCompareBase(state)).toBeNull();
    state.checkedHashes = new Set(['mid2']);
    expect(gitGraphCompareBase(state)).toEqual({ hash: 'mid2', label: 'mid2' });
    state.selectedHash = 'new1abcdef';
    expect(gitGraphCompareBase(state)).toEqual({ hash: 'new1abcdef', label: 'new1abc' });
    state.selectedHash = '#uncommitted';
    expect(gitGraphCompareBase(state)).toEqual({ hash: '#uncommitted', label: 'Uncommitted Changes' });
    state.selectedHash = 'gone1234567890';
    expect(gitGraphCompareBase(state)).toEqual({ hash: 'gone1234567890', label: 'gone1234' });
    Reflect.set(state, 'rows', undefined);
    Reflect.set(state, 'checkedHashes', undefined);
    expect(gitGraphCompareBase(state)).toEqual({ hash: 'gone1234567890', label: 'gone1234' });
    state.selectedHash = null;
    expect(gitGraphCompareBase(state)).toBeNull();
  });

  test('a commit is compared with the base, the older first, closing the record that is open', () => {
    state.selectedHash = 'new1abcdef';
    state.detailsData = { mode: 'single', hash: 'new1abcdef' };
    expect(gitGraphCompareWithSelected(project, state, body, 'old3')).toBe(true);
    expect(Details.gitGraphCloseDetails).toHaveBeenCalledTimes(1);
    const spec = fieldsIn(at(at(vi.mocked(pageDeps.gitGraphShowComparePopup).mock.calls, 0), 0));
    expect(spec.hashes).toEqual(['old3', 'new1abcdef']);
    expect(spec.repoPath).toBe('/w/a');
  });

  test('with nothing open to close it only opens the comparison; the commit itself, none selected, an unknown commit or two repositories do not compare', () => {
    state.checkedHashes = new Set(['new1abcdef']);
    state.repositories = [];
    expect(gitGraphCompareWithSelected(project, state, body, 'old3')).toBe(true);
    expect(Details.gitGraphCloseDetails).not.toHaveBeenCalled();
    expect(fieldsIn(at(at(vi.mocked(pageDeps.gitGraphShowComparePopup).mock.calls, 0), 0)).repoPath).toBe('/w/a');
    expect(gitGraphCompareWithSelected(project, state, body, 'new1abcdef')).toBe(false);
    expect(gitGraphCompareWithSelected(project, state, body, 'unknown')).toBe(false);
    state.checkedHashes = new Set();
    expect(gitGraphCompareWithSelected(project, state, body, 'old3')).toBe(false);
    state.rows = [row('r0:a'), row('r1:b')];
    state.selectedHash = 'r0:a';
    expect(gitGraphCompareWithSelected(project, state, body, 'r1:b')).toBe(false);
    expect(pageDeps.gitGraphShowComparePopup).toHaveBeenCalledTimes(1);
  });

  test('the spec of the ticked commits: from two to the most, one repository, the older first', () => {
    expect(gitGraphCompareSpec(project, state)).toBeNull();
    Reflect.set(state, 'checkedHashes', undefined);
    expect(gitGraphCompareSpec(project, state)).toBeNull();
    state.checkedHashes = new Set(['new1abcdef']);
    expect(gitGraphCompareSpec(project, state)).toBeNull();
    state.checkedHashes = new Set(['old3', 'new1abcdef']);
    expect(gitGraphCompareSpec(project, state)).toMatchObject({ projectId: 'p1', repoPath: '/w/a', hashes: ['old3', 'new1abcdef'] });
    state.checkedHashes = new Set(['#uncommitted', 'new1abcdef', 'mid2', 'old3', 'extra']);
    state.rows.push(row('extra'));
    expect(gitGraphCompareSpec(project, state)).toBeNull();
    state.rows = [row('r0:a'), row('r1:b')];
    state.checkedHashes = new Set(['r0:a', 'r1:b']);
    expect(gitGraphCompareSpec(project, state)).toBeNull();
    state.rows = [row('r0:a'), row('r0:b')];
    state.repositories = [{ path: '/w/a' }];
    state.checkedHashes = new Set(['r0:a', 'r0:b']);
    expect(gitGraphCompareSpec(project, state)).toMatchObject({ repoPath: '/w/a' });
    state.repositories = [];
    state.selectedRepo = '/w/sel';
    expect(gitGraphCompareSpec(project, state)).toMatchObject({ repoPath: '/w/sel' });
  });

  test('opens the comparison in a popup, or in a window of its own, or not at all', () => {
    const open = vi.fn(() => Promise.resolve({}));
    Reflect.set(window, 'api', { openGitCompareWindow: open });
    expect(gitGraphOpenCompare(project, state, { inWindow: false })).toBeNull();
    state.checkedHashes = new Set(['old3', 'new1abcdef']);
    const spec = gitGraphOpenCompare(project, state, { inWindow: false });
    expect(pageDeps.gitGraphShowComparePopup).toHaveBeenCalledWith(spec);
    expect(open).not.toHaveBeenCalled();
    gitGraphOpenCompare(project, state, { inWindow: true });
    expect(open).toHaveBeenCalledWith('p1', '/w/a', ['old3', 'new1abcdef'], expect.anything(), expect.anything());
    expect(pageDeps.gitGraphShowComparePopup).toHaveBeenCalledTimes(1);
  });
});

describe('the selection of commits', () => {
  let state: GgState;
  const body = document.createElement('div');
  const item = (items: ReturnType<typeof gitGraphSelectionMenuItems>, label: string) => must(items.find(i => i.label === label));

  beforeEach(() => {
    state = makeState([row('c1'), row('c2'), row('c3')]);
    vi.spyOn(pageDeps, 'gitGraphSelectAllHashes').mockReturnValue(['c1', 'c2']);
  });

  test('before the first column is on, the menu offers to enable it, which shows the count', () => {
    const items = gitGraphSelectionMenuItems(project, state, body);
    expect(items.map(i => i.label)).toEqual(['Enable Selection']);
    expect(at(items, 0).icon).toContain('<svg');
    const { container } = render(<GitGraphSelectedCount state={state} />);
    at(items, 0).onClick?.();
    expect(state.selecting).toBe(true);
    expect(container.textContent).toBe('0 selected');
  });

  test('then Select All, Deselect All, Invert Selection and Cancel Selection, with the count in the head', () => {
    state.selecting = true;
    let items = gitGraphSelectionMenuItems(project, state, body);
    expect(items.map(i => i.label ?? i.head ?? 'sep')).toEqual(['0 selected', 'Select All', 'Deselect All', 'Invert Selection', 'sep', 'Cancel Selection']);
    expect(item(items, 'Deselect All').disabled).toBe(true);
    invoke(item(items, 'Select All'), 'onClick');
    expect([...state.checkedHashes]).toEqual(['c1', 'c2']);
    items = gitGraphSelectionMenuItems(project, state, body);
    expect(at(items, 0).head).toBe('2 selected');
    expect(item(items, 'Deselect All').disabled).toBe(false);
    state.checkedHashes = new Set(['c1']);
    invoke(item(items, 'Invert Selection'), 'onClick');
    expect([...state.checkedHashes]).toEqual(['c2']);
    invoke(item(items, 'Deselect All'), 'onClick');
    expect(state.checkedHashes.size).toBe(0);
    state.checkedHashes = new Set(['c1']);
    invoke(item(items, 'Cancel Selection'), 'onClick');
    expect(state.selecting).toBe(false);
    expect(state.checkedHashes.size).toBe(0);
  });

  test('ticking a commit flips it, and a missing hash does nothing; the ticked count only counts commits still loaded', () => {
    gitGraphToggleChecked(project, state, body, 'c1');
    gitGraphToggleChecked(project, state, body, 'ghost');
    expect([...state.checkedHashes]).toEqual(['c1', 'ghost']);
    expect(gitGraphCheckedCount(state)).toBe(1);
    gitGraphToggleChecked(project, state, body, 'c1');
    gitGraphToggleChecked(project, state, body, '');
    expect([...state.checkedHashes]).toEqual(['ghost']);
    Reflect.set(state, 'checkedHashes', undefined);
    expect(gitGraphCheckedCount(state)).toBe(0);
  });

  test('setting the selection on or off tells the parts that show it', () => {
    state.checkedHashes = new Set(['c1']);
    const { container } = render(<GitGraphSelectedCount state={state} />);
    gitGraphSetSelecting(project, state, body, true);
    expect(container.textContent).toBe('1 selected');
    gitGraphSetSelecting(project, state, body, false);
    expect(container.textContent).toBe('');
    gitGraphRefreshChecks(project, state, body);
    act(() => gitGraphNotify(state, 'checks'));
  });

  test('the first column is recognised, in an element or in its text', () => {
    const cell = document.createElement('div');
    cell.className = 'gg-cell-select';
    const text = cell.appendChild(document.createTextNode('x'));
    expect(gitGraphInSelectCell(cell)).toBe(true);
    expect(gitGraphInSelectCell(document.createElement('div'))).toBe(false);
    expect(gitGraphInSelectCell(null)).toBe(false);
    expect(gitGraphInSelectCell(undefined)).toBe(false);
    expect(callLoosely(gitGraphInSelectCell, text)).toBe(false);
  });
});

describe('the tooltip of a commit', () => {
  test('the subject, or the HEAD line, on the element of a known commit only', () => {
    const state = makeState([row('c1', { isHead: true }), row('c2'), row('c3', { subject: undefined })]);
    const el = document.createElement('span');
    const show = (hash?: string) => {
      el.title = '';
      if (hash) el.dataset.ggHash = hash;
      else delete el.dataset.ggHash;
      gitGraphShowTooltip(el, state);
      return el.title;
    };
    expect(show('c1')).toBe('HEAD — the currently checked-out commit');
    expect(show('c2')).toBe('subject c2');
    expect(show('c3')).toBe('');
    expect(show('unknown')).toBe('');
    expect(show()).toBe('');
  });
});
