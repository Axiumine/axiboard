// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Putting sessions in the split: a Split beside a pane, a session dropped on a side, where a drag would drop, and the
// keys that move the focus between panes.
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

import { app, openSessions } from '../../app/shell/state';
import { addSession, fns, resetWorld } from './tile-view.scenarios';
import { TILE_ICONS, isTileFocusKey, moveTileFocus, onTileKeydown, placeTileDrop, placeTileSplit, syncTileLayout, tileDropTargetAt, tileRectOf, tileState, tileStore, tileTargetRect } from './tile-view';
import * as view from './tile-view';
import type { TileNode } from './tile-layout-model';
import { must } from '../../../../testing/must';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

const leaf = (id: string): TileNode => ({ session: id });
const row = (a: TileNode, b: TileNode): TileNode => ({ split: 'row', ratio: 0.5, a, b });

/** An element that has a place on the page, as the model takes it. */
function laidOut<T extends Element>(element: T, width: number, height: number): T {
  element.getBoundingClientRect = () => ({ left: 10, top: 20, width, height, right: 10 + width, bottom: 20 + height, x: 10, y: 20, toJSON: () => ({}) });
  return element;
}
/** Sessions A, B, C, D open in a row on screen, the first shown. */
function four(): void {
  for (const id of ['A', 'B', 'C', 'D']) addSession(id, { visible: id === 'A' });
  tileStore().set('L1', row(row(leaf('A'), leaf('B')), row(leaf('C'), leaf('D'))), 'main');
  app.activeSessionId = 'A';
  syncTileLayout('A');
}
const keyEvent = (init: KeyboardEventInit): KeyboardEvent => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });

beforeEach(() => {
  resetWorld(view);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the icons of the split', () => {
  it('draw at 12 pixels unless told another size', () => {
    for (const name of ['split', 'splitRight', 'splitDown', 'maximize', 'remove', 'more'] as const) {
      expect(TILE_ICONS[name]()).toContain('width="12"');
      expect(TILE_ICONS[name](20)).toContain('width="20"');
    }
  });
});

describe('where a split goes', () => {
  it('tileRectOf is the rect of an element that is laid out, and nothing for one that is not', () => {
    const element = document.createElement('div');
    expect(tileRectOf(undefined)).toBeUndefined();
    expect(tileRectOf(element)).toBeUndefined();
    document.body.append(element);
    expect(tileRectOf(element)).toBeUndefined();
    expect(tileRectOf(laidOut(element, 300, 200))).toEqual({ x: 10, y: 20, width: 300, height: 200 });
  });

  it('tileTargetRect is the rect of the pane, or of the terminal of a session shown alone', () => {
    const alone = addSession('Solo');
    laidOut(alone.element, 640, 480);
    expect(tileTargetRect('Solo')).toEqual({ x: 10, y: 20, width: 640, height: 480 });
    expect(tileTargetRect('Nobody')).toBeUndefined();
    const pane = laidOut(document.createElement('div'), 100, 50);
    document.body.append(pane);
    tileState.panes.set('Solo', pane);
    expect(tileTargetRect('Solo')).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });
});

describe('placeTileSplit', () => {
  it('makes a layout for a session shown alone and shows the new session in it', () => {
    laidOut(addSession('A').element, 800, 400);
    addSession('B');
    expect(placeTileSplit('A', 'B')).toBe(true);
    const layout = tileStore().layoutOf('A', 'main');
    expect(layout?.id).toMatch(/^layout-/);
    expect(layout?.tree).toEqual(row(leaf('A'), leaf('B')));
    expect(fns.showSession).toHaveBeenCalledWith('B');
  });

  it('splits the pane in the layout it is in, with the direction asked, and puts the zoom back', () => {
    four();
    tileState.zoomedId = 'A';
    addSession('E');
    expect(placeTileSplit('A', 'E', { direction: 'down' })).toBe(true);
    expect(tileStore().layoutOf('E', 'main')?.id).toBe('L1');
    expect(tileState.zoomedId).toBeNull();
    expect(fns.showSession).toHaveBeenCalledWith('E');
  });

  it('saves the split and shows no session while the Overview is open', () => {
    addSession('A');
    addSession('B');
    fns.isSessionOverviewOpen.mockReturnValue(true);
    expect(placeTileSplit('A', 'B')).toBe(true);
    expect(tileStore().layoutOf('A', 'main')?.tree).toEqual(row(leaf('A'), leaf('B')));
    expect(fns.showSession).not.toHaveBeenCalled();
  });

  it('follows ids that were re-keyed, and changes nothing for bad or equal ids', () => {
    addSession('A');
    addSession('B');
    tileState.rekeys.set('Aold', 'A');
    tileState.rekeys.set('Bold', 'B');
    expect(placeTileSplit('Aold', 'Bold')).toBe(true);
    expect(tileStore().layoutOf('B', 'main')?.tree).toEqual(row(leaf('A'), leaf('B')));
    expect(placeTileSplit('A', 'A')).toBe(false);
    expect(placeTileSplit('', 'B')).toBe(false);
    expect(placeTileSplit('A', '')).toBe(false);
  });

  it('a split in another scope is saved but not shown', () => {
    addSession('A');
    addSession('B');
    expect(placeTileSplit('A', 'B', { scope: 'window:w1' })).toBe(true);
    expect(tileStore().layoutOf('B', 'window:w1')?.tree).toEqual(row(leaf('A'), leaf('B')));
    expect(fns.showSession).not.toHaveBeenCalled();
  });

  it('a split in the scope of the window, beside a layout that is not the one drawn, keeps the zoom', () => {
    four();
    tileState.zoomedId = 'A';
    tileState.layoutId = 'other';
    addSession('E');
    placeTileSplit('A', 'E', { scope: 'main' });
    expect(tileState.zoomedId).toBe('A');
  });
});

describe('placeTileDrop', () => {
  it('puts a session on a side of a pane: in a layout of its own for a session shown alone', () => {
    addSession('A');
    addSession('B');
    expect(placeTileDrop('A', 'B', 'left')).toBe(true);
    expect(tileStore().layoutOf('A', 'main')?.tree).toEqual(row(leaf('B'), leaf('A')));
    expect(tileState.zoomedId).toBeNull();
    expect(fns.showSession).toHaveBeenCalledWith('B');
  });

  it('moves a session of the layout, and takes one from another layout', () => {
    four();
    expect(placeTileDrop('D', 'A', 'right')).toBe(true);
    expect(tileStore().layoutOf('A', 'main')?.tree).toEqual(row(leaf('B'), row(leaf('C'), row(leaf('D'), leaf('A')))));
  });

  it('does nothing for a drop on itself, on no side, on an unknown pane, or while blocked', () => {
    four();
    const before = JSON.stringify(tileStore().all());
    addSession('E');
    tileState.rekeys.set('Aold', 'A');
    expect(placeTileDrop('A', 'A', 'left')).toBe(false);
    expect(placeTileDrop('Aold', 'A', 'left')).toBe(false);
    expect(placeTileDrop('', 'A', 'left')).toBe(false);
    expect(placeTileDrop('A', '', 'left')).toBe(false);
    expect(placeTileDrop('A', 'E', 'middle')).toBe(false);
    app.gridViewActive = true;
    expect(placeTileDrop('A', 'E', 'left')).toBe(false);
    expect(JSON.stringify(tileStore().all())).toBe(before);
    expect(fns.showSession).not.toHaveBeenCalled();
  });
});

describe('where a drag would drop', () => {
  it('on a pane of the layout: its session and its rect', () => {
    four();
    const pane = laidOut(must(tileState.panes.get('B')), 200, 100);
    const inside = document.createElement('span');
    pane.append(inside);
    tileState.rekeys.set('B', 'B');
    expect(tileDropTargetAt(inside)).toEqual({ id: 'B', rect: { x: 10, y: 20, width: 200, height: 100 } });
    pane.hidden = true;
    expect(tileDropTargetAt(inside)).toBeNull();
  });

  it("on a session shown alone: the session and its terminal's rect", () => {
    const entry = addSession('Solo', { visible: true });
    laidOut(entry.element, 500, 300);
    app.activeSessionId = 'Solo';
    expect(tileDropTargetAt(entry.element)).toEqual({ id: 'Solo', rect: { x: 10, y: 20, width: 500, height: 300 } });
    expect(tileDropTargetAt(document.body)).toBeNull();
    entry.element.classList.remove('visible');
    expect(tileDropTargetAt(entry.element)).toBeNull();
    entry.element.classList.add('visible');
    document.body.append(entry.element);
    expect(tileDropTargetAt(entry.element)).toBeNull();
  });

  it('nowhere while blocked, over a layout that is not under the point, or with no session in front', () => {
    const entry = addSession('Solo', { visible: true });
    expect(tileDropTargetAt(entry.element)).toBeNull();
    app.activeSessionId = 'Solo';
    app.gridViewActive = true;
    expect(tileDropTargetAt(entry.element)).toBeNull();
    app.gridViewActive = false;
    openSessions.delete('Solo');
    expect(tileDropTargetAt(entry.element)).toBeNull();
    four();
    expect(tileDropTargetAt(must(document.getElementById('terminals')))).toBeNull();
  });
});

describe('the keys that move the focus', () => {
  it('Ctrl+Alt+Arrow, or Cmd+Alt+Arrow on a Mac, and nothing else', () => {
    expect(isTileFocusKey(keyEvent({ key: 'ArrowLeft', ctrlKey: true, altKey: true }))).toBe(true);
    expect(isTileFocusKey(keyEvent({ key: 'ArrowLeft', metaKey: true, altKey: true }))).toBe(false);
    expect(isTileFocusKey(keyEvent({ key: 'ArrowLeft', ctrlKey: true, altKey: true, metaKey: true }))).toBe(false);
    expect(isTileFocusKey(keyEvent({ key: 'ArrowLeft', ctrlKey: true }))).toBe(false);
    expect(isTileFocusKey(keyEvent({ key: 'ArrowLeft', ctrlKey: true, altKey: true, shiftKey: true }))).toBe(false);
    expect(isTileFocusKey(keyEvent({ key: 'a', ctrlKey: true, altKey: true }))).toBe(false);
    fns.platformIsMac.mockReturnValue(true);
    expect(isTileFocusKey(keyEvent({ key: 'ArrowUp', metaKey: true, altKey: true }))).toBe(true);
    expect(isTileFocusKey(keyEvent({ key: 'ArrowUp', ctrlKey: true, altKey: true }))).toBe(false);
    expect(isTileFocusKey(keyEvent({ key: 'ArrowDown', metaKey: true, ctrlKey: true, altKey: true }))).toBe(false);
  });

  it('moves to the live pane that way, passing over the stopped ones', () => {
    four();
    expect(moveTileFocus('right')).toBe(true);
    expect(tileState.focusedId).toBe('B');
    openSessions.delete('C');
    expect(moveTileFocus('right')).toBe(true);
    expect(tileState.focusedId).toBe('D');
    expect(moveTileFocus('right')).toBe(false);
    expect(moveTileFocus('left')).toBe(true);
    expect(tileState.focusedId).toBe('B');
  });

  it('gives up when the panes that way are all stopped, takes the zoom off, and does nothing without a layout', () => {
    expect(moveTileFocus('left')).toBe(false);
    four();
    openSessions.delete('B');
    openSessions.delete('C');
    openSessions.delete('D');
    expect(moveTileFocus('right')).toBe(false);
    tileState.zoomedId = 'A';
    moveTileFocus('right');
    expect(tileState.zoomedId).toBeNull();
    tileState.focusedId = null;
    expect(moveTileFocus('right')).toBe(false);
  });

  it('gives up when the panes it is told of are fewer than the leaves of the layout', () => {
    four();
    openSessions.delete('B');
    tileState.panes.delete('B');
    tileState.panes.delete('C');
    tileState.panes.delete('D');
    expect(moveTileFocus('right')).toBe(false);
    expect(tileState.focusedId).toBe('A');
  });

  it('a key pressed in the layout, or nowhere in particular, moves the focus; one from an editor beside it does not', () => {
    four();
    const down = keyEvent({ key: 'ArrowRight', ctrlKey: true, altKey: true });
    document.body.dispatchEvent(down);
    onTileKeydown(down);
    expect(down.defaultPrevented).toBe(true);
    expect(tileState.focusedId).toBe('B');
    const inLayout = keyEvent({ key: 'ArrowLeft', ctrlKey: true, altKey: true });
    must(tileState.panes.get('B')).append(Object.assign(document.createElement('input'), { id: 'inside' }));
    must(document.getElementById('inside')).dispatchEvent(inLayout);
    onTileKeydown(inLayout);
    expect(tileState.focusedId).toBe('A');
    const editor = document.createElement('textarea');
    document.body.append(editor);
    const away = keyEvent({ key: 'ArrowRight', ctrlKey: true, altKey: true });
    editor.dispatchEvent(away);
    onTileKeydown(away);
    expect(away.defaultPrevented).toBe(false);
    expect(tileState.focusedId).toBe('A');
  });

  it('ignores keys that are not the focus keys, and every key while the layout is not on screen', () => {
    four();
    const other = keyEvent({ key: 'a' });
    onTileKeydown(other);
    expect(other.defaultPrevented).toBe(false);
    app.gridViewActive = true;
    const blocked = keyEvent({ key: 'ArrowRight', ctrlKey: true, altKey: true });
    onTileKeydown(blocked);
    expect(blocked.defaultPrevented).toBe(false);
    expect(view.TILE_KEY_DIRECTIONS['ArrowDown']).toBe('down');
  });
});
