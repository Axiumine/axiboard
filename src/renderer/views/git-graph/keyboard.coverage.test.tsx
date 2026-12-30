// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's keyboard (keyboard.ts): which keys the tab hears and which it leaves to others, Escape closing the
// topmost thing, the shortcuts, the arrows between commits, and the neighbours of a commit in the layout.
// Run: npx vitest run src/renderer/views/git-graph/keyboard.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  active: { value: true },
  paint: vi.fn(),
  closeBranches: vi.fn(),
  closeDetails: vi.fn(),
  openDetails: vi.fn(),
  toggleMax: vi.fn(),
  closeDiffHost: vi.fn(),
  flash: vi.fn(),
}));
vi.mock('./data', () => ({ gitGraphStillActive: () => mocks.active.value }));
vi.mock('./paint', () => ({ gitGraphPaint: mocks.paint }));
vi.mock('./control-bar', () => ({ gitGraphCloseBranchesMenu: mocks.closeBranches }));
vi.mock('./details', () => ({
  gitGraphCloseDetails: mocks.closeDetails,
  gitGraphOpenDetails: mocks.openDetails,
  gitGraphToggleUncommittedMaximized: mocks.toggleMax,
}));
vi.mock('./file-view', () => ({ gitGraphCloseDiffHost: mocks.closeDiffHost }));
vi.mock('./table', () => ({ gitGraphFlashRow: mocks.flash }));

import { pageDeps } from './page-deps';
import { GG_ROW_HEIGHT } from './render';
import { gitGraphAlternateBranchNeighbor, gitGraphBindKeyboard, gitGraphMoveDetailsFocus, gitGraphSameBranchNeighbor, gitGraphScrollToHead, gitGraphScrollToStash } from './keyboard';
import type { GgProject, GgState } from './types';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const project: GgProject = { id: 'p' };
const contextMenu = { open: false };

/** Three commits: a (newest) merged from b, with a plain edge from b to c; a stash row in between. */
function stateOf(extra: object = {}): GgState {
  return stateWith({
    rows: [{ hash: 'a', isHead: true }, { hash: 'b' }, { hash: 'w', kind: 'stash' }, { hash: 'c' }, { hash: 'z', kind: 'stash' }],
    layout: [
      {
        edges: [
          { style: 'same-lane', parentHash: 'b' },
          { style: 'merge-in', parentHash: 'c' },
        ],
      },
      { edges: [{ style: 'same-lane', parentHash: 'c' }] },
      undefined,
      { edges: [] },
      {},
    ],
    selectedHash: 'b',
    detailsData: null,
    ...extra,
  });
}

interface Tab {
  body: HTMLElement;
  state: GgState;
  wrap: HTMLElement;
  inner: HTMLElement;
}

function bound(extra: Record<string, unknown> = {}): Tab {
  const body = document.body.appendChild(document.createElement('div'));
  const wrap = body.appendChild(document.createElement('div'));
  wrap.className = 'gg-table-wrap';
  const inner = wrap.appendChild(document.createElement('div'));
  const state = stateOf(extra);
  gitGraphBindKeyboard(project, state, body);
  return { body, state, wrap, inner };
}

function press(target: Element | Document, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  mocks.active.value = true;
  contextMenu.open = false;
  for (const fn of [mocks.paint, mocks.closeBranches, mocks.closeDetails, mocks.openDetails, mocks.toggleMax, mocks.closeDiffHost, mocks.flash]) fn.mockClear();
  pageDeps.openContextMenu = () => (contextMenu.open ? document.body : null);
  pageDeps.closeContextMenu = () => {
    contextMenu.open = false;
  };
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('a tab that is not the active one, or not on the page, hears nothing', () => {
  const tab = bound();
  mocks.active.value = false;
  press(tab.inner, 'f', { ctrlKey: true });
  expect(mocks.paint).not.toHaveBeenCalled();
  mocks.active.value = true;
  tab.body.remove();
  press(document, 'f', { ctrlKey: true });
  expect(mocks.paint).not.toHaveBeenCalled();
});

test('the Compare popup keeps the keys to itself', () => {
  const tab = bound();
  const overlay = document.body.appendChild(document.createElement('div'));
  overlay.id = 'gg-cmp-overlay';
  press(tab.inner, 'f', { ctrlKey: true });
  expect(mocks.paint).not.toHaveBeenCalled();
});

test("keys typed in a field are the field's, except Escape", () => {
  const tab = bound({ findOpen: true });
  const field = tab.body.appendChild(document.createElement('input'));
  press(field, 'f', { ctrlKey: true });
  expect(mocks.paint).not.toHaveBeenCalled();
  press(field, 'Escape');
  expect(mocks.paint).toHaveBeenCalledTimes(1);
  expect(tab.state.findOpen).toBe(false);
});

test("keys in the open file's viewer are the viewer's, except Escape over the file expanded on the window", () => {
  const tab = bound();
  const editor = tab.body.appendChild(document.createElement('div'));
  editor.className = 'cm-editor';
  const line = editor.appendChild(document.createElement('div'));
  press(line, 'f', { ctrlKey: true });
  press(line, 'Escape');
  expect(mocks.paint).not.toHaveBeenCalled();
  expect(mocks.closeDiffHost).not.toHaveBeenCalled();
  const host = document.body.appendChild(document.createElement('div'));
  host.id = 'gg-diff-host';
  const inner = host.appendChild(document.createElement('div'));
  const escape = press(inner, 'Escape');
  expect(mocks.closeDiffHost).toHaveBeenCalledTimes(1);
  expect(escape.defaultPrevented).toBe(true);
  press(inner, 'a');
  press(inner, 'f', { ctrlKey: true });
  expect(mocks.paint).not.toHaveBeenCalled();
});

test("in the Uncommitted Changes only Escape is the History's", () => {
  const tab = bound();
  const changes = tab.body.appendChild(document.createElement('div'));
  changes.id = 'gg-uncommitted';
  const row = changes.appendChild(document.createElement('div'));
  press(row, 'ArrowDown');
  press(row, 'f', { ctrlKey: true });
  expect(mocks.paint).not.toHaveBeenCalled();
  tab.state.uncommittedMaximized = true;
  const escape = press(row, 'Escape');
  expect(mocks.toggleMax).toHaveBeenCalledWith(project, tab.state, tab.body, false);
  expect(escape.defaultPrevented).toBe(true);
});

test('Escape closes the branches menu first, then the context menu, then the details, then Find; with nothing open it is left alone', () => {
  const tab = bound({ branchesMenuOpen: true });
  contextMenu.open = true;
  expect(press(tab.inner, 'Escape').defaultPrevented).toBe(true);
  expect(mocks.closeBranches).toHaveBeenCalledWith(tab.state);
  expect(mocks.paint).toHaveBeenCalledTimes(1);
  tab.state.branchesMenuOpen = false;
  expect(press(tab.inner, 'Escape').defaultPrevented).toBe(true);
  expect(contextMenu.open).toBe(false);
  tab.state.detailsData = {};
  press(tab.inner, 'Escape');
  expect(mocks.closeDetails).toHaveBeenCalledWith(project, tab.state, tab.body);
  tab.state.detailsData = null;
  tab.state.findOpen = true;
  press(tab.inner, 'Escape');
  expect(tab.state.findOpen).toBe(false);
  expect(press(tab.inner, 'Escape').defaultPrevented).toBe(false);
});

test('Ctrl or Cmd with F opens Find, H goes to the head, S and Shift+S go to the next and previous stash', () => {
  const tab = bound();
  const el = tab.body.appendChild(document.createElement('div'));
  el.className = 'gg-tbody';
  const row = el.appendChild(document.createElement('div'));
  row.dataset.rowIndex = '0';
  row.scrollIntoView = vi.fn();
  expect(press(tab.inner, 'F', { metaKey: true }).defaultPrevented).toBe(true);
  expect(tab.state.findOpen).toBe(true);
  expect(mocks.paint).toHaveBeenCalledTimes(1);
  press(tab.inner, 'H', { ctrlKey: true });
  expect(row.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
  expect(mocks.flash).toHaveBeenCalledWith(tab.state, tab.body, 0);
  press(tab.inner, 's', { ctrlKey: true });
  press(tab.inner, 'S', { ctrlKey: true, shiftKey: true });
  press(tab.inner, 'S', { ctrlKey: true });
  press(tab.inner, 'x', { ctrlKey: true });
});

test('the arrows scroll the table when no record is open, and a modified arrow is left to the app', () => {
  const tab = bound();
  tab.wrap.scrollTop = 0;
  const down = press(tab.inner, 'ArrowDown');
  expect(tab.wrap.scrollTop).toBe(GG_ROW_HEIGHT);
  expect(down.defaultPrevented).toBe(false);
  press(tab.inner, 'ArrowUp');
  expect(tab.wrap.scrollTop).toBe(0);
  press(tab.inner, 'ArrowDown', { ctrlKey: true });
  expect(tab.wrap.scrollTop).toBe(0);
  tab.wrap.remove();
  expect(() => {
    press(tab.body, 'ArrowDown');
  }).not.toThrow();
});

test('with a record open the arrows move between commits, Shift to the other side of a fork, and nothing while the changes are expanded', () => {
  const tab = bound({ detailsData: { hash: 'b' } });
  const down = press(tab.inner, 'ArrowDown');
  expect(down.defaultPrevented).toBe(true);
  expect(mocks.openDetails).toHaveBeenLastCalledWith(project, tab.state, tab.body, tab.state.rows[3]);
  expect(tab.state.selectedHash).toBe('c');
  tab.state.selectedHash = 'a';
  press(tab.inner, 'ArrowDown', { shiftKey: true });
  expect(tab.state.selectedHash).toBe('c');
  tab.state.selectedHash = 'c';
  press(tab.inner, 'ArrowUp');
  expect(tab.state.selectedHash).toBe('b');
  mocks.openDetails.mockClear();
  tab.state.uncommittedMaximized = true;
  press(tab.inner, 'ArrowDown');
  expect(mocks.openDetails).not.toHaveBeenCalled();
});

test('binding again lets the first listener go', () => {
  const tab = bound();
  gitGraphBindKeyboard(project, tab.state, tab.body);
  press(tab.inner, 'f', { ctrlKey: true });
  expect(mocks.paint).toHaveBeenCalledTimes(1);
  expect(typeof tab.state.keydownHandler).toBe('function');
});

test('the neighbour of a commit on the same branch is the parent on its plain edge, or the child whose plain edge points at it', () => {
  const state = stateOf();
  expect(gitGraphSameBranchNeighbor(state, 'a', 1)).toBe('b');
  expect(gitGraphSameBranchNeighbor(state, 'c', 1)).toBeNull();
  expect(gitGraphSameBranchNeighbor(state, 'unknown', 1)).toBeNull();
  expect(gitGraphSameBranchNeighbor(state, 'unknown', -1)).toBeNull();
  expect(gitGraphSameBranchNeighbor(state, 'c', -1)).toBe('b');
  expect(gitGraphSameBranchNeighbor(state, 'a', -1)).toBeNull();
  expect(gitGraphSameBranchNeighbor(state, 'w', 1)).toBeNull();
});

test('the neighbour on the other branch of a fork is found by its edge that is not the plain one', () => {
  const state = stateOf();
  expect(gitGraphAlternateBranchNeighbor(state, 'a', 1)).toBe('c');
  expect(gitGraphAlternateBranchNeighbor(state, 'b', 1)).toBeNull();
  expect(gitGraphAlternateBranchNeighbor(state, 'unknown', 1)).toBeNull();
  expect(gitGraphAlternateBranchNeighbor(state, 'c', -1)).toBe('a');
  expect(gitGraphAlternateBranchNeighbor(state, 'b', -1)).toBeNull();
});

test("moving the details focus does nothing without a selected commit, a neighbour, or the neighbour's row", () => {
  const body = document.createElement('div');
  gitGraphMoveDetailsFocus({ project, state: stateOf({ selectedHash: null }), body }, 1, 'sameBranch');
  gitGraphMoveDetailsFocus({ project, state: stateOf({ selectedHash: 'c' }), body }, 1, 'sameBranch');
  const gone = stateOf({ selectedHash: 'a', rows: [{ hash: 'a' }] });
  gitGraphMoveDetailsFocus({ project, state: gone, body }, 1, 'sameBranch');
  expect(mocks.openDetails).not.toHaveBeenCalled();
  const ok = stateOf({ selectedHash: 'a', compareHash: 'x' });
  gitGraphMoveDetailsFocus({ project, state: ok, body }, 1, 'sameBranch');
  expect(ok.selectedHash).toBe('b');
  expect(ok.compareHash).toBeNull();
  expect(mocks.openDetails).toHaveBeenCalledTimes(1);
});

test('scrolling to the head does nothing without a head row or its element', () => {
  const body = document.createElement('div');
  gitGraphScrollToHead(project, stateOf({ rows: [{ hash: 'a' }] }), body);
  gitGraphScrollToHead(project, stateOf(), body);
  expect(mocks.flash).not.toHaveBeenCalled();
});

function rowsBody(indexes: number[]): { body: HTMLElement; scrolled: number[] } {
  const body = document.createElement('div');
  const tbody = body.appendChild(document.createElement('div'));
  tbody.className = 'gg-tbody';
  const scrolled: number[] = [];
  for (const index of indexes) {
    const row = tbody.appendChild(document.createElement('div'));
    row.dataset.rowIndex = String(index);
    row.scrollIntoView = () => {
      scrolled.push(index);
    };
  }
  return { body, scrolled };
}

test('the stash shortcut goes to the next stash below the selected commit, or the previous one above it, round the ends', () => {
  const { body, scrolled } = rowsBody([2, 4]);
  const state = stateOf({ selectedHash: 'b' });
  gitGraphScrollToStash(project, state, body, 1);
  state.selectedHash = 'w';
  gitGraphScrollToStash(project, state, body, 1);
  state.selectedHash = 'z';
  gitGraphScrollToStash(project, state, body, 1);
  gitGraphScrollToStash(project, state, body, -1);
  state.selectedHash = 'w';
  gitGraphScrollToStash(project, state, body, -1);
  expect(scrolled).toEqual([2, 4, 2, 2, 4]);
  gitGraphScrollToStash(project, stateOf({ rows: [{ hash: 'a' }] }), body, 1);
  gitGraphScrollToStash(project, stateOf({ selectedHash: 'b' }), document.createElement('div'), 1);
  expect(scrolled).toHaveLength(5);
});
