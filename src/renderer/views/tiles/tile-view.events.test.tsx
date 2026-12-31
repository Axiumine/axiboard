// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What happens to the split from outside: the Split and Open in new window buttons of #terminal-header, a session that gets
// another id, a process that exits, and what installTileView listens to.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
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

import { app, openSessions, sessionMap, setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/state';
import { addSession, fns, pickFirst, resetWorld } from './tile-view.scenarios';
import { installTileHeaderButtons, installTileView, onTileProcessExited, popOutFromHeader, refreshTileHeaderButtons, rekeyTile, syncTileLayout, tileHeaderSession, tileHeaderSessionAway, tileState, tileStore } from './tile-view';
import * as view from './tile-view';
import type { TileNode } from './tile-layout-model';
import { must } from '../../../../testing/must';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

const leaf = (id: string): TileNode => ({ session: id });
const row = (a: TileNode, b: TileNode): TileNode => ({ split: 'row', ratio: 0.5, a, b });

function layoutOf(ids: string[]): void {
  const [first = '', ...others] = ids;
  for (const id of ids) addSession(id, { visible: id === first });
  tileStore().set(
    'L1',
    others.reduce<TileNode>((tree, id) => row(tree, leaf(id)), leaf(first)),
    'main',
  );
  app.activeSessionId = first;
  syncTileLayout(first);
}
const button = (id: string): HTMLButtonElement => {
  const found = document.getElementById(id);
  if (!(found instanceof HTMLButtonElement)) throw new Error(`no button #${id}`);
  return found;
};
type ApiName = 'onSessionDetected' | 'onSessionForked' | 'onProcessExited' | 'onCliBusyState';
type Api = Record<ApiName, Mock<(listener: (...args: unknown[]) => void) => void>>;

beforeEach(() => {
  resetWorld(view);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'api');
  history.replaceState({}, '', '/');
});

describe('the buttons of #terminal-header', () => {
  it('installs Split, Open in new window and More beside Stop, once, hidden until a session shows', () => {
    installTileHeaderButtons();
    installTileHeaderButtons();
    const controls = must(document.getElementById('terminal-header-controls'));
    expect([...controls.children].map((child) => child.id)).toEqual(['terminal-split-btn', 'terminal-popout-btn', 'terminal-stop-btn', 'terminal-more-btn']);
    expect([button('terminal-split-btn').hidden, button('terminal-popout-btn').hidden, button('terminal-more-btn').hidden]).toEqual([true, true, true]);
    expect(button('terminal-split-btn').getAttribute('aria-label')).toBe('Split');
    expect(fns.refreshSessionsBar).toHaveBeenCalled();
  });

  it('does nothing on a page without the header controls, and goes at the end when there is no Stop button', () => {
    document.getElementById('terminal-header-controls')?.remove();
    installTileHeaderButtons();
    expect(tileState.headerSplit).toBeNull();
    const controls = document.createElement('div');
    controls.id = 'terminal-header-controls';
    document.body.append(controls);
    installTileHeaderButtons();
    expect([...controls.children].map((child) => child.id)).toEqual(['terminal-split-btn', 'terminal-popout-btn', 'terminal-more-btn']);
  });

  it("follows a task log's change of the header, and works without the header id", async () => {
    installTileHeaderButtons();
    addSession('S1');
    app.activeSessionId = 'S1';
    must(document.getElementById('terminal-header-id')).textContent = 'changed';
    await vi.waitFor(() => expect(button('terminal-split-btn').hidden).toBe(false));
    view.unmountTileView();
    tileState.headerSplit = null;
    document.getElementById('terminal-header-id')?.remove();
    document.getElementById('terminal-header-controls')?.replaceChildren();
    expect(() => installTileHeaderButtons()).not.toThrow();
  });

  it('shows what the session in the header has: Split and More, Open in new window unless archived or in a session window', () => {
    installTileHeaderButtons();
    refreshTileHeaderButtons();
    expect(button('terminal-split-btn').hidden).toBe(true);
    addSession('S1');
    app.activeSessionId = 'S1';
    refreshTileHeaderButtons();
    expect([button('terminal-split-btn').hidden, button('terminal-more-btn').hidden, button('terminal-popout-btn').hidden]).toEqual([false, false, false]);
    expect(button('terminal-popout-btn').title).toBe('Open in new window');
    const away = addSession('S2', { shadow: true });
    app.activeSessionId = 'S2';
    refreshTileHeaderButtons();
    expect(button('terminal-popout-btn').title).toBe('Show window');
    expect(button('terminal-popout-btn').getAttribute('aria-label')).toBe('Show window');
    expect(away.session).toBeDefined();
    addSession('S3', { archived: true });
    app.activeSessionId = 'S3';
    refreshTileHeaderButtons();
    expect([button('terminal-split-btn').hidden, button('terminal-popout-btn').hidden, button('terminal-more-btn').hidden]).toEqual([true, true, false]);
    app.activeSessionId = 'S1';
    setSessionWindowInfo({ sessionId: 'S1' });
    refreshTileHeaderButtons();
    expect(button('terminal-popout-btn').hidden).toBe(true);
  });

  it('refreshes the sessions bar even before the buttons are installed', () => {
    refreshTileHeaderButtons();
    expect(fns.refreshSessionsBar).toHaveBeenCalledTimes(1);
  });

  it('a session in front: the header session, nothing for a task log or no session', () => {
    expect(tileHeaderSession()).toBeNull();
    addSession('S1');
    app.activeSessionId = 'S1';
    expect(tileHeaderSession()?.sessionId).toBe('S1');
    expect(tileHeaderSessionAway()).toBe(false);
    fns.activeTaskView.mockReturnValue({ projectPath: '/p', label: 'dev' });
    expect(tileHeaderSession()).toBeNull();
    app.activeSessionId = null;
    expect(tileHeaderSessionAway()).toBe(false);
  });

  it('Split offers what a split starts, or splits straight away, and does nothing without a session', async () => {
    installTileHeaderButtons();
    button('terminal-split-btn').click();
    expect(fns.showContextMenu).not.toHaveBeenCalled();
    addSession('S1');
    app.activeSessionId = 'S1';
    fns.splitKindItems.mockReturnValue([{ label: 'Kind' }]);
    button('terminal-split-btn').click();
    expect(fns.showContextMenu).toHaveBeenCalledWith([{ label: 'Kind' }], { anchor: button('terminal-split-btn') });
    fns.splitKindItems.mockReturnValue([]);
    button('terminal-split-btn').click();
    await vi.waitFor(() => expect(fns.splitSession).toHaveBeenCalledWith('S1', { scope: 'main' }));
    fns.splitKindItems.mockImplementation((_session, start) => [{ label: 'Kind', onClick: () => start({ runtime: 'codex' }) }]);
    button('terminal-split-btn').click();
    pickFirst();
    await vi.waitFor(() => expect(fns.splitSession).toHaveBeenCalledWith('S1', { scope: 'main', kind: { runtime: 'codex' } }));
  });

  it('More opens the menu of the session, and Open in new window opens its window', () => {
    installTileHeaderButtons();
    button('terminal-more-btn').click();
    button('terminal-popout-btn').click();
    expect(fns.showContextMenu).not.toHaveBeenCalled();
    expect(fns.popOutSession).not.toHaveBeenCalled();
    addSession('S1');
    app.activeSessionId = 'S1';
    button('terminal-more-btn').click();
    expect(fns.showContextMenu).toHaveBeenCalledWith([{ label: 'Menu item' }], { anchor: button('terminal-more-btn') });
    button('terminal-popout-btn').click();
    expect(fns.popOutSession).toHaveBeenCalledWith('S1');
  });

  it('Open in new window shows the window a session has already', () => {
    popOutFromHeader();
    addSession('S1', { shadow: true });
    app.activeSessionId = 'S1';
    popOutFromHeader();
    expect(fns.showSessionWindow).toHaveBeenCalledWith('S1');
    expect(fns.popOutSession).not.toHaveBeenCalled();
  });
});

describe('rekeyTile', () => {
  it('moves the layout, the launch spec and the pane to the new id', () => {
    layoutOf(['A', 'B']);
    const pane = tileState.panes.get('B');
    tileState.focusedId = 'B';
    tileState.zoomedId = 'B';
    const entry = openSessions.get('B');
    openSessions.set('B2', must(entry));
    sessionMap().set('B2', { sessionId: 'B2' });
    rekeyTile('B', 'B2');
    expect(tileState.rekeys.get('B')).toBe('B2');
    expect(fns.rekeyLaunchSpec).toHaveBeenCalledWith('B', 'B2');
    expect(tileStore().layoutOf('B2', 'main')?.tree).toEqual(row(leaf('A'), leaf('B2')));
    expect(tileState.panes.get('B2')).toBe(pane);
    expect(tileState.panes.has('B')).toBe(false);
    expect([pane?.dataset.sessionId, tileState.focusedId, tileState.zoomedId]).toEqual(['B2', 'B2', 'B2']);
  });

  it('keeps the pane of an id that is already there, and a layout left with one session goes', () => {
    layoutOf(['A', 'B']);
    const first = tileState.panes.get('A');
    rekeyTile('B', 'A');
    expect(first?.dataset.sessionId).toBe('A');
    expect(tileState.rekeys.get('B')).toBe('A');
    expect(tileStore().all()).toEqual([]);
    expect(tileState.mount).toBeNull();
  });

  it('writes the new id into the header when another pane has the focus', () => {
    layoutOf(['A', 'B']);
    app.activeSessionId = 'A';
    addSession('Z', { open: false });
    addSession('B2'); // the shell has re-keyed the list of sessions when the layout follows
    rekeyTile('B', 'B2');
    expect(fns.showTerminalHeader).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'A' }));
  });

  it('does not touch the header when the active session is not a pane, not known, or the layout is not on screen', () => {
    layoutOf(['A', 'B']);
    app.activeSessionId = 'Outside';
    rekeyTile('A', 'A2');
    app.activeSessionId = null;
    rekeyTile('B', 'B2');
    app.activeSessionId = 'A2';
    sessionMap().delete('A2');
    openSessions.delete('A2');
    rekeyTile('B2', 'B3');
    app.gridViewActive = true;
    app.activeSessionId = 'B3';
    rekeyTile('B3', 'B4');
    expect(fns.showTerminalHeader).not.toHaveBeenCalled();
  });

  it('ignores ids that are not ids, or the same, and forgets the oldest re-keys beyond fifty', () => {
    rekeyTile('', 'x');
    rekeyTile('x', '');
    rekeyTile(7, 'x');
    rekeyTile('x', 'x');
    expect(tileState.rekeys.size).toBe(0);
    for (let i = 0; i < 52; i++) rekeyTile(`o${i}`, `n${i}`);
    expect(tileState.rekeys.size).toBe(50);
    expect(tileState.rekeys.has('o0')).toBe(false);
    expect(tileState.rekeys.has('o51')).toBe(true);
  });
});

describe('onTileProcessExited', () => {
  it('a terminal that was never a session leaves its layout, and every other scope', () => {
    layoutOf(['A', 'B', 'C']);
    sessionMap().delete('B');
    const forget = vi.spyOn(tileStore(), 'forget');
    onTileProcessExited('B', { onScreen: true, focused: false });
    expect(tileStore().layoutOf('A', 'main')?.tree).toEqual(row(leaf('A'), leaf('C')));
    expect(forget).toHaveBeenCalledWith('B');
  });

  it("in a session's window it leaves this window's layout only: the others are not its to change", () => {
    setSessionWindowInfo({ sessionId: 'A' });
    layoutOf(['A', 'B', 'C']);
    sessionMap().delete('B');
    const forget = vi.spyOn(tileStore(), 'forget');
    onTileProcessExited('B', { onScreen: true, focused: false });
    expect(forget).not.toHaveBeenCalled();
    setSessionWindowInfo(null);
  });

  it('a stopped session keeps its pane, and the live pane beside it takes the focus when it was in focus on screen', () => {
    layoutOf(['A', 'B']);
    openSessions.delete('B');
    onTileProcessExited('B', { onScreen: true, focused: true });
    expect(fns.showSession).toHaveBeenCalledWith('A');
    expect(tileState.panes.has('B')).toBe(true);
  });

  it('the keys go back where they were when they were not in the layout', () => {
    layoutOf(['A', 'B']);
    const away = document.createElement('input');
    document.body.append(away);
    away.focus();
    openSessions.delete('B');
    onTileProcessExited('B', { onScreen: true, focused: true, keys: false });
    expect(fns.showSession).toHaveBeenCalledWith('A');
    expect(document.activeElement).toBe(away);
  });

  it('changes nothing for a session of another layout, one that was not on screen or in focus, or one with no pane beside it', () => {
    layoutOf(['A', 'B']);
    addSession('X');
    addSession('Y');
    tileStore().set('L2', row(leaf('X'), leaf('Y')), 'main');
    onTileProcessExited('X', { onScreen: true, focused: true });
    onTileProcessExited('Nobody-open', { onScreen: true, focused: true });
    onTileProcessExited('B', { onScreen: false, focused: true });
    onTileProcessExited('B', { onScreen: true, focused: false });
    onTileProcessExited('B', { onScreen: true, focused: true });
    openSessions.delete('A');
    openSessions.delete('B');
    onTileProcessExited('B', { onScreen: true, focused: true });
    onTileProcessExited('', { onScreen: true, focused: true });
    onTileProcessExited(undefined, { onScreen: true, focused: true });
    expect(fns.showSession).not.toHaveBeenCalled();
  });
});

describe('installTileView', () => {
  let heard: Api;
  /** Puts a window.api with the listeners the view asks for on the page. */
  const listening = (): Api => {
    heard = { onSessionDetected: vi.fn(), onSessionForked: vi.fn(), onProcessExited: vi.fn(), onCliBusyState: vi.fn() };
    Object.assign(window, { api: heard });
    return heard;
  };
  const handler = (name: ApiName): ((...args: unknown[]) => void) => must(heard[name].mock.calls.at(-1))[0];

  it('listens to nothing on a page without the api, or in a project window', () => {
    installTileView();
    const api = listening();
    history.replaceState({}, '', '/?projectWindow=p1');
    installTileView();
    view.tileViewCalls.tileStore();
    expect(fns.registerKeys).not.toHaveBeenCalled();
    expect(api.onProcessExited).not.toHaveBeenCalled();
  });

  it('listens to the window state of the shell as well, and to a page address that cannot be read', () => {
    const api = listening();
    setProjectWindowInfo({ id: 'p' });
    installTileView();
    expect(api.onProcessExited).not.toHaveBeenCalled();
    resetWorld(view);
    vi.stubGlobal('URLSearchParams', function Broken() {
      throw new Error('no address');
    });
    installTileView();
    expect(api.onProcessExited).toHaveBeenCalledTimes(1);
  });

  it('re-keys on a detected or forked session, after the shell has dealt with the event', () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    listening();
    installTileView();
    layoutOf(['A', 'B']);
    handler('onSessionDetected')('B', 'B2');
    expect(tileState.rekeys.size).toBe(0);
    vi.advanceTimersByTime(1);
    expect(tileState.rekeys.get('B')).toBe('B2');
    handler('onSessionForked')('A', 'A2');
    vi.advanceTimersByTime(1);
    expect(tileState.rekeys.get('A')).toBe('A2');
  });

  it('reads what was on screen when a process exits, and deals with it afterwards', () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    listening();
    installTileView();
    layoutOf(['A', 'B']);
    tileState.focusedId = 'B';
    handler('onProcessExited')('B');
    openSessions.delete('B');
    vi.advanceTimersByTime(1);
    expect(fns.showSession).toHaveBeenCalledWith('A');
  });

  it('paints the pane of a session that turns busy', () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    listening();
    installTileView();
    layoutOf(['A', 'B']);
    handler('onCliBusyState')('Outside');
    handler('onCliBusyState')('B');
    app.activePtyIds.delete('B');
    vi.advanceTimersByTime(1);
    expect(tileState.panes.get('B')?.querySelector('.tile-pane-status')?.textContent).toBe('Stopped');
  });

  it('registers the focus keys, which move the focus, and puts the header buttons in when the page is loaded', () => {
    listening();
    installTileView();
    const [binding] = must(fns.registerKeys.mock.calls[0]);
    expect(binding.id).toBe('tile-view');
    layoutOf(['A', 'B']);
    const key = new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, altKey: true, cancelable: true });
    document.body.dispatchEvent(key);
    binding.handler(key);
    expect(tileState.focusedId).toBe('B');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(document.getElementById('terminal-split-btn')).not.toBeNull();
  });
});
