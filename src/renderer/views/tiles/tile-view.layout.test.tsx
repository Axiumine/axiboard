// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session tab's layout: when the view is on screen, the panes' menus and actions, reading a layout from the store, drawing it,
// focus and Maximize, and a pane that leaves the split.
import type { Terminal } from '@xterm/xterm';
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
vi.mock('../agent-profiles/QualityBar', () => ({ ResumeNote: () => null }));

import { app, openSessions, setProjectWindowInfo } from '../../app/shell/state';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { ICONS } from '../../ui/icons';
import { addSession, entryOf, fns, gpu, helperTable, pickFirst, resetWorld } from './tile-view.scenarios';
import {
  drawTileLayout,
  newTileLayoutId,
  paintTilePanes,
  refreshTileView,
  runTileAction,
  saveTileRatio,
  syncTileLayout,
  tileButton,
  tileCurrentId,
  tileLayoutFor,
  tilePaneFor,
  tilePaneMenuItems,
  tileSessionName,
  tileSessionOf,
  tileSplitKindItems,
  tileState,
  tileStore,
  tileViewBlocked,
  tileViewOnScreen,
  tileViewState,
} from './tile-view';
import * as view from './tile-view';
import type { FakeEntry } from './tile-view.scenarios';
import type { TileNode } from './tile-layout-model';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

const leaf = (id: string): TileNode => ({ session: id });
const row = (a: TileNode, b: TileNode, ratio = 0.5): TileNode => ({ split: 'row', ratio, a, b });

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

describe('what the view knows of the page', () => {
  it('gives the state, the store and graftTile to a window that has the tile view', () => {
    const found = tileViewState();
    expect(found.tileState).toBe(tileState);
    expect(found.tileStore).toBe(tileStore);
    expect(typeof found.graftTile).toBe('function');
    expect(tileStore()).toBe(tileStore());
    expect(view.tileViewPageVariables.tileStoreInstance.get()).toBe(tileStore());
    view.tileViewPageVariables.tileStoreInstance.set(null);
    expect(view.tileViewPageVariables.tileStoreInstance.get()).toBeNull();
  });

  it('follows an id that was re-keyed, a few hops at most', () => {
    tileState.rekeys.set('a', 'b');
    tileState.rekeys.set('b', 'c');
    expect([tileCurrentId('a'), tileCurrentId('c'), tileCurrentId('z')]).toEqual(['c', 'c', 'z']);
    for (let i = 0; i < 12; i++) tileState.rekeys.set(`h${i}`, `h${i + 1}`);
    expect(tileCurrentId('h0')).toBe('h8');
  });

  it('is blocked in a project window, in the grid and in the overview, and a layout is on screen only when it shows a terminal', () => {
    expect(tileViewBlocked()).toBe(false);
    setProjectWindowInfo({ id: 'p' });
    expect(tileViewBlocked()).toBe(true);
    setProjectWindowInfo(null);
    app.gridViewActive = true;
    expect(tileViewBlocked()).toBe(true);
    app.gridViewActive = false;
    fns.isSessionOverviewOpen.mockReturnValue(true);
    expect(tileViewBlocked()).toBe(true);
    fns.isSessionOverviewOpen.mockReturnValue(false);
    expect(tileViewOnScreen()).toBe(false);
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    expect(tileViewOnScreen()).toBe(true);
    app.gridViewActive = true;
    expect(tileViewOnScreen()).toBe(false);
    app.gridViewActive = false;
    must(document.getElementById('terminal-area')).style.display = 'none';
    expect(tileViewOnScreen()).toBe(false);
    must(document.getElementById('terminal-area')).style.display = '';
    document.querySelector('.terminal-container.visible')?.classList.remove('visible');
    expect(tileViewOnScreen()).toBe(false);
  });

  it('finds a session in the sessions of the app or in the terminals that are open', () => {
    addSession('S1');
    addSession('S2', { row: false });
    expect(tileSessionOf('S1')?.sessionId).toBe('S1');
    expect(tileSessionOf('S2')?.sessionId).toBe('S2');
    expect(tileSessionOf('Nobody')).toBeNull();
    openSessions.set('Bare', partly<TerminalEntry>({ element: document.createElement('div'), terminal: partly<Terminal>({ focus() {}, scrollToBottom() {} }) }));
    expect(tileSessionOf('Bare')).toBeNull();
  });

  it('names a session by the project helpers, or by its own title, else by its id', () => {
    expect(tileSessionName({ sessionId: 'S1' })).toBe('Title S1');
    delete helperTable.sessionTitle;
    expect(tileSessionName({ sessionId: 'S1', name: 'Plan <b>it</b>' })).toBe('Plan it');
    expect(tileSessionName({ sessionId: 'S1', aiTitle: 'AI title' })).toBe('AI title');
    expect(tileSessionName({ sessionId: 'S1', summary: 'A summary' })).toBe('A summary');
    expect(tileSessionName({ sessionId: 'S1' })).toBe('S1');
  });

  it('makes a new layout id, with the random id when the page has one', () => {
    expect(newTileLayoutId()).toMatch(/^layout-.+/);
    vi.stubGlobal('crypto', undefined);
    expect(newTileLayoutId()).toMatch(/^layout-[0-9a-z]+$/);
    vi.stubGlobal('crypto', {});
    expect(newTileLayoutId()).toMatch(/^layout-[0-9a-z]+$/);
  });
});

describe('buttons, actions and menus', () => {
  it('tileButton is a button with a title and an icon, and a press stops there', () => {
    const onClick = vi.fn();
    const outer = vi.fn();
    const button = tileButton('tile-btn-x', 'Do it', '<svg></svg>', onClick);
    document.body.addEventListener('click', outer);
    document.body.append(button);
    button.click();
    expect([button.title, button.getAttribute('aria-label'), button.type, button.className]).toEqual(['Do it', 'Do it', 'button', 'tile-btn tile-btn-x']);
    expect(onClick).toHaveBeenCalledWith(button);
    expect(outer).not.toHaveBeenCalled();
    document.body.removeEventListener('click', outer);
  });

  it('runTileAction runs the action later and says in the log when it fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const done = vi.fn();
    runTileAction('Fine', done);
    expect(done).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    runTileAction('Split', () => {
      throw new Error('boom');
    });
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(warn).toHaveBeenNthCalledWith(1, '[tiles] Split failed:', expect.any(Error));
    warn.mockRestore();
  });

  it('lists what a split starts for a session, each item starting it later, and nothing for an unknown session', async () => {
    addSession('S1');
    expect(tileSplitKindItems('Nobody', vi.fn())).toEqual([]);
    const start = vi.fn();
    fns.splitKindItems.mockImplementation((_session, begin) => [{ label: 'Like this one', onClick: () => begin({ runtime: 'claude' }) }]);
    const items = tileSplitKindItems('S1', start);
    expect(items.map((item) => item.label)).toEqual(['Like this one']);
    items[0]?.onClick?.();
    await vi.waitFor(() => expect(start).toHaveBeenCalledWith({ runtime: 'claude' }));
  });

  it("the menu of a pane: Maximize, Remove from split, then the session's own items", () => {
    addSession('S1');
    const items = tilePaneMenuItems('S1');
    expect(items.map((item) => item.label ?? (item.sep ? '-' : ''))).toEqual(['Maximize', 'Remove from split', '-', 'Menu item']);
    expect(tilePaneMenuItems('Nobody').map((item) => item.label ?? '-')).toEqual(['Maximize', 'Remove from split', '-']);
    expect(items[0]?.onClick?.()).toBe(false);
    expect(items[1]?.onClick?.()).toBe(false);
  });

  it('a pane of the tab is made once, draggable when the sessions tab can drag', () => {
    addSession('S1');
    const made = tilePaneFor('S1');
    expect(tilePaneFor('S1')).toBe(made);
    expect(tileState.panes.get('S1')).toBe(made);
    const header = must(made.querySelector<HTMLElement>('.tile-pane-header'));
    expect(header.draggable).toBe(true);
    const drag = new Event('dragstart', { bubbles: true });
    header.dispatchEvent(drag);
    expect(fns.startSessionDrag).toHaveBeenCalledWith(drag, 'S1');
    fns.sessionsTabUnavailable.mockReturnValue(true);
    expect(must(tilePaneFor('S2').querySelector<HTMLElement>('.tile-pane-header')).draggable).toBe(false);
  });

  it('the buttons of a pane of the tab split, maximize, remove and open the menu of the session', async () => {
    addSession('S1');
    const made = tilePaneFor('S1');
    document.body.append(made);
    tileState.focusedId = 'S1';
    fns.splitKindItems.mockReturnValue([{ label: 'Kind' }]);
    shownPane(made, 'split').click();
    expect(fns.showContextMenu).toHaveBeenCalledTimes(1);
    fns.splitKindItems.mockReturnValue([]);
    shownPane(made, 'split').click();
    await vi.waitFor(() => expect(fns.splitSession).toHaveBeenCalledWith('S1', { scope: 'main' }));
    shownPane(made, 'max').click();
    shownPane(made, 'remove').click();
    shownPane(made, 'more').click();
    expect(fns.showContextMenu).toHaveBeenLastCalledWith([expect.objectContaining({ label: 'Maximize' }), expect.anything(), expect.anything(), expect.anything()], { anchor: shownPane(made, 'more') });
    fns.splitKindItems.mockImplementation((_session, begin) => [{ label: 'Kind', onClick: () => begin({ terminal: true }) }]);
    shownPane(made, 'split').click();
    pickFirst();
    await vi.waitFor(() => expect(fns.splitSession).toHaveBeenLastCalledWith('S1', { scope: 'main', kind: { terminal: true } }));
  });

  it('paintTilePanes paints every pane of the tab with its zoom', () => {
    addSession('S1');
    addSession('S2');
    tileState.panes.set('S1', tilePaneFor('S1'));
    tileState.panes.set('S2', tilePaneFor('S2'));
    tileState.zoomedId = 'S2';
    paintTilePanes();
    expect(shownPane(paneOf('S2'), 'max').className).toContain('active');
    expect(shownPane(paneOf('S1'), 'max').className).not.toContain('active');
  });
});

describe('reading a layout', () => {
  it('finds the layout of a session in the scope of the window', () => {
    addSession('A');
    addSession('B');
    expect(tileLayoutFor('A')).toBeNull();
    expect(tileLayoutFor('')).toBeNull();
    expect(tileLayoutFor(7)).toBeNull();
    tileStore().set('L1', row(leaf('A'), leaf('B')), 'main');
    expect(tileLayoutFor('A')?.id).toBe('L1');
    tileState.scope = 'window:w1';
    expect(tileLayoutFor('A')).toBeNull();
  });

  it('keeps in the store a session that is only not listed now, and draws the layout without it', () => {
    addSession('A');
    addSession('B');
    const saved = row(leaf('A'), row(leaf('X'), leaf('B'), 0.3));
    tileStore().set('L1', saved, 'main');
    const drawnLayout = tileLayoutFor('A');
    expect(drawnLayout?.tree).toEqual(row(leaf('A'), leaf('B')));
    expect(tileLayoutFor('X')).toBeNull();
    expect(tileStore().layoutOf('A', 'main')?.tree).toEqual(saved);
    addSession('X');
    expect(tileLayoutFor('A')?.tree).toEqual(saved);
  });

  it('draws again and sizes the saved layout while a session of it is not listed', () => {
    drawn(['A', 'B'], row(leaf('A'), row(leaf('X'), row(leaf('B'), leaf('Y'), 0.2), 0.3)));
    refreshTileView();
    expect([...tileState.panes.keys()]).toEqual(['A', 'B']);
    saveTileRatio([], 0.7);
    expect(tileStore().layoutOf('X', 'main')?.tree).toEqual(row(leaf('A'), row(leaf('X'), row(leaf('B'), leaf('Y'), 0.2), 0.3), 0.7));
    expect(tileState.tree).toEqual(row(leaf('A'), leaf('B'), 0.7));
  });

  it('takes the archived sessions out of it for good, and draws none with one session left to show', () => {
    addSession('A');
    addSession('B');
    addSession('C', { archived: true });
    tileStore().set('L1', row(leaf('A'), row(leaf('B'), leaf('C'))), 'main');
    expect(tileLayoutFor('A')?.tree).toEqual(row(leaf('A'), leaf('B')));
    expect(tileStore().all()).toHaveLength(1);
    tileStore().set('L2', row(leaf('X'), leaf('Y')), 'main');
    addSession('X');
    expect(tileLayoutFor('X')).toBeNull();
  });
});

describe('drawing the layout', () => {
  it('draws it in the terminal area with a pane per session, the terminals moved in, and the first pane in focus', () => {
    const entries = drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    expect(tileState.layoutId).toBe('L1');
    expect([...tileState.panes.keys()]).toEqual(['A', 'B']);
    expect(tileState.mount?.root.parentElement?.id).toBe('terminals');
    expect(entryOf(entries, 'A').element.parentElement).toBe(paneOf('A').querySelector('.tile-pane-body'));
    expect(entryOf(entries, 'B').element.classList.contains('tile-mode')).toBe(true);
    expect(tileState.focusedId).toBe('A');
    expect(fns.gpuTouch).toHaveBeenCalledWith('A');
    expect(entryOf(entries, 'A').terminal.focus).toHaveBeenCalledTimes(1);
  });

  it('keeps the layout drawn when the same session is shown again, and draws a changed one in the same root', () => {
    const entries = drawn(['A', 'B', 'C'], row(leaf('A'), leaf('B')));
    const root = tileState.mount?.root;
    syncTileLayout('B');
    expect(tileState.mount?.root).toBe(root);
    expect(tileState.focusedId).toBe('B');
    addSession('C');
    tileStore().set('L1', row(leaf('A'), row(leaf('B'), leaf('C'))), 'main');
    syncTileLayout('A');
    expect(tileState.mount?.root).toBe(root);
    expect([...tileState.panes.keys()]).toEqual(['A', 'B', 'C']);
    expect(entryOf(entries, 'A').terminal.focus).toHaveBeenCalled();
  });

  it('a pane that leaves the layout is released, and the zoom of a pane that left is gone', () => {
    drawn(['A', 'B', 'C'], row(leaf('A'), row(leaf('B'), leaf('C'))));
    tileState.zoomedId = 'C';
    tileStore().set('L1', row(leaf('A'), leaf('B')), 'main');
    syncTileLayout('A');
    expect([...tileState.panes.keys()]).toEqual(['A', 'B']);
    expect(tileState.zoomedId).toBeNull();
  });

  it('draws again in a new root when the old one left the page', () => {
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    const old = tileState.mount?.root;
    old?.remove();
    syncTileLayout('A');
    expect(tileState.mount?.root).not.toBe(old);
    expect(tileState.mount?.root.isConnected).toBe(true);
  });

  it('the panes follow the sessions at the pace of the dots timer, which ends with the view', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    expect(tileState.dotsTimer).not.toBe(0);
    app.activePtyIds.delete('B');
    vi.advanceTimersByTime(view.TILE_DOTS_MS);
    expect(paneOf('B').querySelector('.tile-pane-status')?.textContent).toBe('Stopped');
    view.unmountTileView();
    expect(tileState.dotsTimer).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a divider dragged saves the ratio of the layout', () => {
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    saveTileRatio([], 0.3);
    expect(tileStore().layoutOf('A', 'main')?.tree).toEqual(row(leaf('A'), leaf('B'), 0.3));
    expect(tileState.tree).toEqual(row(leaf('A'), leaf('B'), 0.3));
    tileState.layoutId = 'nothing';
    saveTileRatio([], 0.7);
    expect(tileState.tree).toEqual(row(leaf('A'), leaf('B'), 0.3));
  });

  it('shows a session that has no layout alone, and takes the layout down', () => {
    const entries = drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    addSession('Solo');
    syncTileLayout('Solo');
    expect(tileState.mount).toBeNull();
    expect(entryOf(entries, 'A').element.parentElement?.id).toBe('terminals');
    expect(entryOf(entries, 'A').element.classList.contains('tile-mode')).toBe(false);
    expect(fns.refreshSessionsBar).toHaveBeenCalled();
  });

  it('shows a session alone while no layout was drawn, with the keys left where they are', () => {
    addSession('Solo');
    syncTileLayout('Solo');
    expect(tileState.mount).toBeNull();
    addSession('Other');
    tileStore().set('L1', row(leaf('Solo'), leaf('Other')), 'main');
    gpu.budget = undefined;
    syncTileLayout('Solo');
    expect(tileState.layoutId).toBe('L1');
    syncTileLayout('Other');
    expect(tileState.focusedId).toBe('Other');
  });

  it('does nothing while the tile view is blocked, and follows a session that was re-keyed', () => {
    addSession('A');
    addSession('B');
    tileStore().set('L1', row(leaf('A'), leaf('B')), 'main');
    app.gridViewActive = true;
    syncTileLayout('A');
    expect(tileState.mount).toBeNull();
    app.gridViewActive = false;
    tileState.rekeys.set('old', 'A');
    syncTileLayout('old');
    expect(tileState.focusedId).toBe('A');
  });

  it('draws the layout again from the store, in focus where it was, and takes it down when it is gone', () => {
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    tileState.focusedId = 'B';
    refreshTileView();
    expect(tileState.focusedId).toBe('B');
    tileState.focusedId = 'Z';
    refreshTileView();
    expect(tileState.focusedId).toBe('A');
    tileStore().drop('L1');
    refreshTileView();
    expect(tileState.mount).toBeNull();
    refreshTileView();
    app.gridViewActive = true;
    expect(() => refreshTileView()).not.toThrow();
  });

  it('refresh focuses the first pane when none is live', () => {
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    tileState.focusedId = 'Z';
    openSessions.delete('A');
    openSessions.delete('B');
    refreshTileView();
    expect(tileState.focusedId).toBe('A');
  });

  it('draws a layout of a window scoped to itself', () => {
    tileState.scope = 'window:w1';
    addSession('A');
    addSession('B');
    tileStore().set('LW', row(leaf('A'), leaf('B')), 'window:w1');
    drawLayoutFor('A');
    expect(tileState.layoutId).toBe('LW');
  });
});

function drawLayoutFor(id: string): void {
  const layout = tileLayoutFor(id);
  if (!layout) throw new Error('no layout');
  drawTileLayout(layout, id);
}

describe('what a press in a pane and a divider dragged do', () => {
  it('a press in a pane gives it the focus, and typing in its terminal does too', () => {
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    const body = must(paneOf('B').querySelector<HTMLElement>('.tile-pane-body'));
    body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(fns.setActiveSession).toHaveBeenCalledWith('B');
    expect(tileState.focusedId).toBe('B');
    const textarea = document.createElement('textarea');
    textarea.className = 'xterm-helper-textarea';
    must(paneOf('A').querySelector<HTMLElement>('.tile-pane-body')).append(textarea);
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(tileState.focusedId).toBe('A');
  });

  it('a divider let go saves the ratio of the layout', () => {
    drawn(['A', 'B'], row(leaf('A'), leaf('B')));
    const root = must(tileState.mount?.root);
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, x: 0, y: 0, toJSON: () => ({}) });
    const divider = must(root.querySelector<HTMLElement>('.tile-divider'));
    const pointer = (type: string, clientX = 0): MouseEvent => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      return event;
    };
    divider.dispatchEvent(pointer('pointerdown'));
    divider.dispatchEvent(pointer('pointermove', 300));
    divider.dispatchEvent(pointer('pointerup', 300));
    expect(tileStore().layoutOf('A', 'main')?.tree).toEqual(row(leaf('A'), leaf('B'), 0.3));
  });

  it('a pane that is not in the layout has nothing to release', () => {
    expect(() => view.releaseTilePane('Nobody')).not.toThrow();
  });

  it('a pane has no icon for a button the icon set does not have', () => {
    const saved = ICONS.commands;
    Reflect.deleteProperty(ICONS, 'commands');
    try {
      addSession('A');
      expect(tilePaneFor('A').querySelector('.tile-btn-commands')?.innerHTML).toBe('');
    } finally {
      ICONS.commands = saved;
    }
  });
});
