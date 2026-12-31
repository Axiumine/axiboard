// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session tab's layout, from the keyboard and the menus: a pane taking the focus, Maximize, and a session leaving the split.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../split/launch-specs', async () => (await import('./tile-view.scenarios')).modules['../split/launch-specs']);
vi.mock('../split/session-split', async () => (await import('./tile-view.scenarios')).modules['../split/session-split']);
vi.mock('../../app/shell/activity', async () => (await import('./tile-view.scenarios')).modules['../../app/shell/activity']);
vi.mock('../../app/shell/core', async () => (await import('./tile-view.scenarios')).modules['../../app/shell/core']);
vi.mock('../../app/shell/open-session', async () => (await import('./tile-view.scenarios')).modules['../../app/shell/open-session']);
vi.mock('../../app/shell/running', async () => (await import('./tile-view.scenarios')).modules['../../app/shell/running']);
vi.mock('../../terminal/terminal-manager', async () => (await import('./tile-view.scenarios')).modules['../../terminal/terminal-manager']);
vi.mock('../../ui/context-menu', async () => (await import('./tile-view.scenarios')).modules['../../ui/context-menu']);
vi.mock('../commands/page-calls', async () => (await import('./tile-view.scenarios')).modules['../commands/page-calls']);
vi.mock('../projects/helpers-island', async () => (await import('./tile-view.scenarios')).modules['../projects/helpers-island']);
vi.mock('../projects/menus-items', async () => (await import('./tile-view.scenarios')).modules['../projects/menus-items']);
vi.mock('../projects/drawers-render', async () => (await import('./tile-view.scenarios')).modules['../projects/drawers-render']);
vi.mock('../overview/overview', async () => (await import('./tile-view.scenarios')).modules['../overview/overview']);
vi.mock('../session-window/host', async () => (await import('./tile-view.scenarios')).modules['../session-window/host']);
vi.mock('../sessions-tab/sessions-tab', async () => (await import('./tile-view.scenarios')).modules['../sessions-tab/sessions-tab']);
vi.mock('../files/file-panel', async () => (await import('./tile-view.scenarios')).modules['../files/file-panel']);
vi.mock('../task-runner/task-runner', async () => (await import('./tile-view.scenarios')).modules['../task-runner/task-runner']);
vi.mock('../../terminal/terminal-gpu', async () => (await import('./tile-view.scenarios')).modules['../../terminal/terminal-gpu']);
vi.mock('../../app/keymap/keymap', async () => (await import('./tile-view.scenarios')).modules['../../app/keymap/keymap']);

// The note of a session back from Later is a pane's own read of main (TilePane.test.tsx gives it an answer).
vi.mock('../agent-profiles/QualityBar', () => ({ ResumeNote: () => null }));

import { app, openSessions, sessionMap } from '../../app/shell/state';
import { addSession, entryOf, fns, helperTable, resetWorld } from './tile-view.scenarios';
import { focusTilePane, keepTileKeysAway, removeFromSplit, syncTileLayout, takeOutOfSplit, tileFocusAfter, tileKeysInLayout, tileSiblingIds, tileState, tileStore, toggleTileZoom } from './tile-view';
import * as view from './tile-view';
import type { FakeEntry } from './tile-view.scenarios';
import type { TileNode } from './tile-layout-model';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

const leaf = (id: string): TileNode => ({ session: id });
const row = (a: TileNode, b: TileNode, ratio = 0.5): TileNode => ({ split: 'row', ratio, a, b });
const col = (a: TileNode, b: TileNode): TileNode => ({ split: 'col', ratio: 0.5, a, b });

/** Sessions that run in the terminal area, a layout of them in the store, drawn for the first of them. */
function drawn(ids: string[], tree: TileNode, { visible }: { visible?: string } = {}): Record<string, FakeEntry> {
  const [first = ''] = ids;
  const shown = visible ?? first;
  const entries = Object.fromEntries(ids.map((id) => [id, addSession(id, { visible: id === shown })]));
  tileStore().set('L1', tree, 'main');
  app.activeSessionId = first;
  syncTileLayout(first);
  return entries;
}
const paneOf = (id: string): HTMLElement => {
  const found = tileState.panes.get(id);
  if (!found) throw new Error(`no pane ${id}`);
  return found;
};
const shownPane = (made: HTMLElement, name: string): HTMLButtonElement => {
  const found = made.querySelector<HTMLButtonElement>(`.tile-btn-${name}`);
  if (!found) throw new Error(`no ${name}`);
  return found;
};

beforeEach(() => {
  resetWorld(view);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('focus, maximize and leaving the split', () => {
  it('a pane takes the focus without showSession: the header, the file panel, the sidebar row and the project follow', () => {
    const entries = drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    const sidebarRow = document.createElement('div');
    sidebarRow.className = 'session-item active';
    sidebarRow.dataset.sessionId = 'A';
    const rowB = document.createElement('div');
    rowB.className = 'session-item';
    rowB.dataset.sessionId = 'B';
    document.body.append(sidebarRow, rowB);
    fns.projectForSession.mockReturnValue({ project: { id: 'p' } });
    entryOf(entries, 'A').terminal.focus.mockClear();
    fns.refreshProjectDrawers.mockClear();
    expect(focusTilePane('B')).toBe(true);
    expect(fns.setActiveSession).toHaveBeenCalledWith('B');
    expect(fns.clearNotifications).toHaveBeenCalledWith('B');
    expect([sidebarRow.classList.contains('active'), rowB.classList.contains('active')]).toEqual([false, true]);
    expect(entryOf(entries, 'A').element.classList.contains('visible')).toBe(false);
    expect(entryOf(entries, 'B').element.classList.contains('visible')).toBe(true);
    expect(fns.showTerminalHeader).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'B' }));
    expect(fns.rememberProjectSession).toHaveBeenCalledWith({ id: 'p' }, 'B');
    expect(fns.saveProjectsUi).toHaveBeenCalledTimes(1);
    expect(fns.refreshProjectDrawers).toHaveBeenCalledTimes(1);
    expect(tileState.focusedId).toBe('B');
    expect(entryOf(entries, 'B').terminal.focus).toHaveBeenCalledTimes(1);
  });

  it('the drawers of the sidebar are drawn again when the page has other sessions, or another order of them, not when a divider moves', () => {
    drawn(['A', 'B', 'C'], row(leaf('A'), row(leaf('B'), leaf('C'))));
    const drawnAgain = (change: () => void): number => {
      fns.refreshProjectDrawers.mockClear();
      change();
      return fns.refreshProjectDrawers.mock.calls.length;
    };
    const inOrder = row(leaf('B'), row(leaf('A'), leaf('C')));
    expect(
      drawnAgain(() => {
        tileStore().set('L1', inOrder, 'main');
      }),
    ).toBe(1);
    expect(
      drawnAgain(() => {
        tileStore().set('L1', { ...inOrder, ratio: 0.7 }, 'main');
      }),
    ).toBe(0);
    expect(
      drawnAgain(() => {
        removeFromSplit('B');
      }),
    ).toBeGreaterThan(0);
  });

  it('focus without the terminal, for the pane that is in focus already, and for a project the helpers do not know', () => {
    const entries = drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    app.activeSessionId = 'A';
    entryOf(entries, 'A').terminal.focus.mockClear();
    expect(focusTilePane('A', { focusTerminal: false })).toBe(true);
    expect(entryOf(entries, 'A').terminal.focus).not.toHaveBeenCalled();
    expect(fns.setActiveSession).not.toHaveBeenCalled();
    fns.projectForSession.mockReturnValue(null);
    focusTilePane('B');
    expect(fns.rememberProjectSession).not.toHaveBeenCalled();
    fns.projectForSession.mockReturnValue({ project: 1 });
    delete helperTable.saveProjectsUi;
    focusTilePane('A');
    focusTilePane('B');
    expect(fns.rememberProjectSession).toHaveBeenCalledWith(1, 'B');
    delete helperTable.rememberProjectSession;
    focusTilePane('A');
    delete helperTable.projectForSession;
    focusTilePane('B');
    expect(fns.rememberProjectSession).toHaveBeenCalledTimes(2);
  });

  it('a pane without a live terminal, a pane that is not in the layout, or a blocked view cannot take the focus', () => {
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    openSessions.delete('B');
    expect(focusTilePane('B')).toBe(false);
    expect(focusTilePane('Nobody')).toBe(false);
    addSession('C');
    expect(focusTilePane('C')).toBe(false);
    app.gridViewActive = true;
    expect(focusTilePane('A')).toBe(false);
  });

  it("a focus on a layout whose terminal is not shown just takes the focus, and a pane that left the app uses its terminal's session", () => {
    const entries = drawn(['A', 'B'], row(leaf('A'), leaf('B')), { visible: 'none' });
    sessionMap().delete('B');
    Reflect.deleteProperty(entryOf(entries, 'B'), 'session');
    expect(focusTilePane('B', { focusTerminal: false })).toBe(true);
    expect(fns.showTerminalHeader).toHaveBeenCalledWith(undefined);
  });

  it('Maximize fills the layout with a pane, and again puts it back', () => {
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    expect(toggleTileZoom('B')).toBe(true);
    expect(tileState.zoomedId).toBe('B');
    expect(shownPane(paneOf('B'), 'max').className).toContain('active');
    expect(tileState.focusedId).toBe('B');
    expect(toggleTileZoom('B')).toBe(true);
    expect(tileState.zoomedId).toBeNull();
    expect(toggleTileZoom('Nobody')).toBe(false);
    app.gridViewActive = true;
    expect(toggleTileZoom('A')).toBe(false);
    view.unmountTileView();
    app.gridViewActive = false;
    expect(toggleTileZoom('A')).toBe(false);
  });

  it('tileSiblingIds: the subtree beside a session, wherever it is', () => {
    const tree = row(col(leaf('A'), leaf('B')), row(leaf('C'), { cards: true }));
    expect(tileSiblingIds(tree, 'A')).toEqual(['B']);
    expect(tileSiblingIds(tree, 'B')).toEqual(['A']);
    expect(tileSiblingIds(tree, 'C')).toEqual([]);
    expect(tileSiblingIds(tree, 'Z')).toEqual([]);
    expect(tileSiblingIds(leaf('A'), 'A')).toEqual([]);
    expect(tileSiblingIds(null, 'A')).toEqual([]);
    expect(tileSiblingIds(row({ cards: true }, leaf('C')), 'C')).toEqual([]);
  });

  it('tileFocusAfter: the live pane beside it first, else any live one, else none', () => {
    const tree = row(col(leaf('A'), leaf('B')), leaf('C'));
    addSession('A');
    addSession('B');
    addSession('C');
    expect(tileFocusAfter(tree, 'A')).toBe('B');
    openSessions.delete('B');
    expect(tileFocusAfter(tree, 'A')).toBe('C');
    openSessions.delete('C');
    expect(tileFocusAfter(tree, 'A')).toBeNull();
    expect(tileFocusAfter(null, 'A')).toBeNull();
  });

  it('knows whether the keys are in the layout, and puts them back outside it', () => {
    expect(tileKeysInLayout()).toBe(true);
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    const outside = document.createElement('input');
    document.body.append(outside);
    outside.focus();
    expect(tileKeysInLayout()).toBe(false);
    const inside = document.createElement('input');
    paneOf('A').append(inside);
    inside.focus();
    expect(tileKeysInLayout()).toBe(true);
    keepTileKeysAway(outside);
    expect(document.activeElement).toBe(outside);
    inside.focus();
    keepTileKeysAway(null);
    expect(document.activeElement).toBe(inside);
    const gone = document.createElement('input');
    keepTileKeysAway(gone);
    expect(document.activeElement).toBe(inside);
  });
});

describe('Remove from split', () => {
  it('takes a session out, and the live pane beside it takes the focus when it was in focus on screen', () => {
    drawn(['A', 'B', 'C'], row(leaf('A'), row(leaf('B'), leaf('C'))));
    expect(takeOutOfSplit('B', { onScreen: true, focused: true })).toBe(true);
    expect(tileStore().layoutOf('A', 'main')?.tree).toEqual(row(leaf('A'), leaf('C')));
    expect(fns.showSession).toHaveBeenCalledWith('C');
    expect(tileState.panes.has('B')).toBe(false);
  });

  it('takes the keys back out of the layout when they were not in it', () => {
    drawn(['A', 'B', 'C'], row(leaf('A'), row(leaf('B'), leaf('C'))));
    const away = document.createElement('input');
    document.body.append(away);
    away.focus();
    takeOutOfSplit('B', { onScreen: true, focused: true, keys: false });
    expect(fns.showSession).toHaveBeenCalledWith('C');
    expect(document.activeElement).toBe(away);
  });

  it('draws the layout again when nothing was on screen, and focuses the terminal of the active session when the keys were in the layout', () => {
    const entries = drawn(['A', 'B', 'C'], row(leaf('A'), row(leaf('B'), leaf('C'))));
    tileState.zoomedId = 'B';
    app.activeSessionId = 'A';
    entryOf(entries, 'A').terminal.focus.mockClear();
    expect(takeOutOfSplit('B', { onScreen: true, focused: false })).toBe(true);
    expect(tileState.zoomedId).toBeNull();
    expect(fns.showSession).not.toHaveBeenCalled();
    expect(entryOf(entries, 'A').terminal.focus).toHaveBeenCalledTimes(1);
    expect(takeOutOfSplit('C', { onScreen: false, focused: false })).toBe(true);
    expect(tileState.mount).toBeNull();
  });

  it('a session in no layout, in a layout that is not on screen, or while blocked changes only the store', () => {
    expect(takeOutOfSplit('Z', { onScreen: true, focused: true })).toBe(false);
    addSession('A');
    addSession('B');
    addSession('C');
    tileStore().set('L9', row(leaf('A'), row(leaf('B'), leaf('C'))), 'main');
    expect(takeOutOfSplit('B', { onScreen: true, focused: true })).toBe(true);
    expect(fns.showSession).not.toHaveBeenCalled();
    drawn(['X', 'Y', 'Z2'], row(leaf('X'), row(leaf('Y'), leaf('Z2'))));
    app.gridViewActive = true;
    expect(takeOutOfSplit('Y', { onScreen: true, focused: true })).toBe(true);
    expect(tileState.panes.has('Y')).toBe(true);
  });

  it("follows a session that was re-keyed, and the menu's Remove takes it out with what is on screen", () => {
    drawn(['A', 'B', 'C'], row(leaf('A'), row(leaf('B'), leaf('C'))));
    tileState.rekeys.set('Bold', 'B');
    expect(removeFromSplit('Bold')).toBe(true);
    expect(tileStore().layoutOf('A', 'main')?.tree).toEqual(row(leaf('A'), leaf('C')));
    expect(removeFromSplit('A')).toBe(true);
    expect(fns.showSession).toHaveBeenCalledWith('C');
  });
});
