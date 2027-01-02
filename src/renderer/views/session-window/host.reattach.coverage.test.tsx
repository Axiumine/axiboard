// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions in windows of their own, seen from the main window, second half: reattaching a session that comes back, the panes
// of its window, the starts a session window asks for and what main tells the page.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../../app/shell/open-session', async () => (await import('./host.scenarios')).factories.openSession());
vi.mock('../dialogs/session-launch', async () => (await import('./host.scenarios')).factories.sessionLaunch());
vi.mock('../../app/shell/projects', async () => (await import('./host.scenarios')).factories.projects());
vi.mock('../../terminal/terminal-gpu', async () => (await import('./host.scenarios')).factories.terminalGpu());
vi.mock('../../terminal/terminal-manager', async () => (await import('./host.scenarios')).factories.terminalManager());
vi.mock('../files/file-panel', async () => (await import('./host.scenarios')).factories.filePanel());
vi.mock('../overview/dock-store', async () => (await import('./host.scenarios')).factories.dock());
vi.mock('../overview/overview', async () => (await import('./host.scenarios')).factories.overview());
vi.mock('../tiles/tile-view', async () => (await import('./host.scenarios')).factories.tileView());
vi.mock('./session-window', async () => (await import('./host.scenarios')).factories.sessionWindow());

import * as host from './host';
import { app } from '../../app/shell/state';
import { setProjectWindowInfo } from '../../app/shell/window-mode';
import { api, entry, resetHostWorld, stubs } from './host.scenarios';
import { callArg } from '../../../../testing/must';
import { keepOpen } from '../../../../testing/open-session-fake';
import { unchecked } from '../../../../testing/stand-in';
import { callsOf } from '../../../../testing/must';

beforeEach(resetHostWorld);

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'api');
});

/** A start as a session window asks for it, its arguments as the test makes them, partial or wrong. */
const runFor = (name: string, args: unknown, windowId: string): Promise<void> => host.runForSessionWindow(name, unchecked(args), windowId);

function rect(width: number, height: number) {
  return { width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, toJSON: () => ({}) };
}

function reattachable(id: string, extra: Record<string, unknown> = {}) {
  const e = entry(id, extra);
  vi.spyOn(e.element, 'getBoundingClientRect').mockReturnValue(rect(400, 300));
  keepOpen(id, e);
  return e;
}

test('reattaching resets the terminal, holds its replies, reattaches with the replay and sizes the PTY to the terminal here', async () => {
  const e = reattachable('a');
  e.shadow = true;
  api().openTerminal.mockResolvedValue({ ok: true, mcpActive: true });
  const result = await host.reattachHere('a');
  expect(result).toEqual({ ok: true, mcpActive: true });
  expect(e.terminal.reset).toHaveBeenCalledTimes(1);
  expect(stubs.holdTerminalReplies).toHaveBeenCalledWith(e);
  expect(api().openTerminal).toHaveBeenCalledWith('a', undefined, false, null);
  expect(stubs.endTerminalReplay).toHaveBeenCalledWith(e, { ok: true, mcpActive: true });
  expect(e.closed).toBe(false);
  expect(e.shadow).toBe(false);
  expect(stubs.setSessionMcpActive).toHaveBeenCalledWith('a', true);
  expect(stubs.safeFit).toHaveBeenCalledWith(e);
  expect(api().resizeTerminal).toHaveBeenCalledWith('a', 80, 24);
  expect(e.reattaching).toBe(false);
});

test('a plain terminal reattaches with its kind, project and track', async () => {
  const e = reattachable('t', { session: { sessionId: 't', type: 'terminal', projectPath: '/p', projectId: 'pid', trackId: 'tid' } });
  api().openTerminal.mockResolvedValue({ ok: true });
  await host.reattachHere('t');
  expect(api().openTerminal).toHaveBeenCalledWith('t', '/p', true, { type: 'terminal', projectId: 'pid', trackId: 'tid' });
  e.session = { sessionId: 't', type: 'terminal' };
  await host.reattachHere('t');
  expect(api().openTerminal).toHaveBeenLastCalledWith('t', undefined, true, { type: 'terminal', projectId: null, trackId: null });
});

test('a terminal of a CLI the user added is opened again as that CLI, by its id', async () => {
  reattachable('t', { session: { sessionId: 't', type: 'terminal', projectPath: '/p', otherCli: { id: 'mine', name: 'Mine' } } });
  api().openTerminal.mockResolvedValue({ ok: true });
  await host.reattachHere('t');
  expect(api().openTerminal).toHaveBeenCalledWith('t', '/p', true, { type: 'terminal', projectId: null, trackId: null, otherCliId: 'mine' });
});

test('a reattach that throws says why in the terminal and leaves it closed, as one that fails', async () => {
  const e = reattachable('a');
  e.shadow = true;
  api().openTerminal.mockRejectedValue(new Error('no pty'));
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(host.reattachHere('a')).resolves.toEqual({ ok: false, error: 'no pty' });
  expect(e.terminal.write).toHaveBeenCalledWith('\r\nError: no pty\r\n');
  expect(e.closed).toBe(true);
  expect(e.shadow).toBe(false);
  expect(e.reattaching).toBe(false);
  expect(stubs.endTerminalReplay).toHaveBeenCalledWith(e, { ok: false, error: 'no pty' });
  expect(consoleError).toHaveBeenCalledTimes(1);
});

test('what the terminal still had buffered for writing is dropped before the reset', async () => {
  reattachable('a');
  const clear = vi.spyOn(window, 'clearTimeout');
  const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  stubs.terminalWriteBuffers.set('a', { timerId: 7, rafId: 9 });
  await host.reattachHere('a');
  expect(clear).toHaveBeenCalledWith(7);
  expect(cancel).toHaveBeenCalledWith(9);
  expect(stubs.terminalWriteBuffers.has('a')).toBe(false);
});

test('a terminal that is not laid out here is not fitted, and one never fitted waits for its first fit', async () => {
  const hidden = entry('h');
  vi.spyOn(hidden.element, 'getBoundingClientRect').mockReturnValue(rect(0, 0));
  keepOpen('h', hidden);
  await host.reattachHere('h');
  expect(stubs.safeFit).not.toHaveBeenCalled();
  expect(api().resizeTerminal).toHaveBeenCalledWith('h', 80, 24);

  api().resizeTerminal.mockClear();
  hidden.unfitted = true;
  await host.reattachHere('h');
  expect(api().resizeTerminal).not.toHaveBeenCalled();

  const sized = entry('s', { unfitted: true });
  vi.spyOn(sized.element, 'getBoundingClientRect').mockReturnValue(rect(10, 0));
  keepOpen('s', sized);
  await host.reattachHere('s');
  expect(api().resizeTerminal).not.toHaveBeenCalled();
  const tall = entry('u', { unfitted: true });
  vi.spyOn(tall.element, 'getBoundingClientRect').mockReturnValue(rect(0, 10));
  keepOpen('u', tall);
  await host.reattachHere('u');
  expect(api().resizeTerminal).not.toHaveBeenCalled();
});

test('a session that cannot be reattached says why in its terminal and stays closed', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const e = reattachable('a', { shadow: true });
  api().openTerminal.mockResolvedValue({ ok: false, error: 'No such session.' });
  expect(await host.reattachHere('a')).toEqual({ ok: false, error: 'No such session.' });
  expect(e.terminal.write).toHaveBeenCalledWith('\r\nError: No such session.\r\n');
  expect(e.closed).toBe(true);
  expect(e.shadow).toBe(false);
  expect(warn).toHaveBeenCalledWith('[session window] Bring back failed for', 'a', 'No such session.');

  api().openTerminal.mockResolvedValue(undefined);
  await host.reattachHere('a');
  expect(e.terminal.write).toHaveBeenLastCalledWith('\r\nError: it could not be reattached\r\n');
  expect(api().resizeTerminal).not.toHaveBeenCalled();
});

test('reattaching a session with no terminal, or one being reattached, does nothing; a failure frees it', async () => {
  expect(await host.reattachHere('nobody')).toBeNull();
  const e = reattachable('a');
  e.reattaching = true;
  expect(await host.reattachHere('a')).toBeNull();
  expect(api().openTerminal).not.toHaveBeenCalled();
  e.reattaching = false;
  e.terminal.reset.mockImplementationOnce(() => {
    throw new Error('disposed');
  });
  await expect(host.reattachHere('a')).rejects.toThrow('disposed');
  expect(e.reattaching).toBe(false);
});

const L = (id: string, scope: string, tree: unknown) => ({ id, scope, tree });
const leaf = (id: string) => ({ session: id });
const pair = (a: string, b: string) => ({ split: 'row', ratio: 0.5, a: leaf(a), b: leaf(b) });

function store(layouts: ReturnType<typeof L>[]) {
  const s = { all: () => layouts, drop: vi.fn(), set: vi.fn() };
  stubs.tileStore.mockReturnValue(s);
  return s;
}

test('the panes of a closed window come back in place of the placeholder in the layout that held its session', () => {
  const s = store([L('w1', 'window:x', pair('a', 'b')), L('m1', 'main', pair('c', 'a'))]);
  stubs.graftTile.mockReturnValue('grafted');
  expect(host.graftSessionWindowLayout('a')).toEqual(['a', 'b']);
  expect(s.drop).toHaveBeenCalledWith('w1');
  expect(stubs.graftTile).toHaveBeenCalledWith(pair('c', 'a'), 'a', pair('a', 'b'));
  expect(s.set).toHaveBeenCalledWith('m1', 'grafted', 'main');
});

test("without a layout of the main scope the panes go beside the overview's cards, else into a layout of their own", () => {
  const dock = pair('d', 'b');
  const s = store([L('w1', 'window:x', pair('a', 'b'))]);
  stubs.overviewDock.mockReturnValue(dock);
  stubs.graftTile.mockReturnValue('docked');
  host.graftSessionWindowLayout('b');
  expect(stubs.saveOverviewDock).toHaveBeenCalledWith('docked');
  expect(stubs.graftTile).toHaveBeenCalledWith(dock, 'b', pair('a', 'b'));
  expect(s.set).not.toHaveBeenCalled();

  stubs.saveOverviewDock.mockClear();
  stubs.overviewDock.mockReturnValue(pair('x', 'y'));
  stubs.newTileLayoutId.mockReturnValue('new1');
  host.graftSessionWindowLayout('a');
  expect(stubs.saveOverviewDock).not.toHaveBeenCalled();
  expect(s.set).toHaveBeenCalledWith('new1', pair('a', 'b'), 'main');

  stubs.overviewDock.mockReturnValue(null);
  host.graftSessionWindowLayout('a');
  expect(s.set).toHaveBeenCalledTimes(2);
});

test("a main layout that holds none of the window's sessions is not the one to graft into", () => {
  const s = store([L('w1', 'window:x', pair('a', 'b')), L('m1', 'main', pair('c', 'd')), L('p1', 'project:p', pair('a', 'b'))]);
  stubs.overviewDock.mockReturnValue(null);
  stubs.newTileLayoutId.mockReturnValue('new2');
  expect(host.graftSessionWindowLayout('a')).toEqual(['a', 'b']);
  expect(s.set).toHaveBeenCalledWith('new2', pair('a', 'b'), 'main');
});

test('no window layout holds the session, or the page has no tile view: nothing to graft', () => {
  store([L('m1', 'main', pair('a', 'b'))]);
  expect(host.graftSessionWindowLayout('a')).toBeNull();
  stubs.tileViewState.mockReturnValue({ tileState: stubs.tileState });
  expect(host.graftSessionWindowLayout('a')).toBeNull();
  stubs.tileViewState.mockReturnValue({ tileState: stubs.tileState, tileStore: vi.fn() });
  expect(host.graftSessionWindowLayout('a')).toBeNull();
});

test('what is on screen takes the panes that came back: the overview, the layout drawn, or the session alone', () => {
  stubs.isSessionOverviewOpen.mockReturnValue(true);
  host.showReturnedPanes(['a']);
  expect(stubs.refreshSessionOverview).toHaveBeenCalledTimes(1);

  stubs.isSessionOverviewOpen.mockReturnValue(false);
  stubs.tileState.tree = pair('a', 'b');
  host.showReturnedPanes(['b', 'z']);
  expect(stubs.refreshTileView).toHaveBeenCalledTimes(1);

  stubs.tileState.tree = pair('x', 'y');
  app.activeSessionId = 'a';
  const e = entry('a');
  e.element.classList.add('visible');
  keepOpen('a', e);
  host.showReturnedPanes(['a']);
  expect(stubs.syncTileLayout).toHaveBeenCalledWith('a');

  stubs.syncTileLayout.mockClear();
  host.showReturnedPanes(['q']);
  e.element.classList.remove('visible');
  host.showReturnedPanes(['a']);
  app.activeSessionId = 'gone';
  host.showReturnedPanes(['gone']);
  stubs.tileState.tree = null;
  host.showReturnedPanes(['a']);
  expect(stubs.syncTileLayout).not.toHaveBeenCalled();
});

test('when the window closes the session comes back with its panes', async () => {
  store([L('w1', 'window:x', pair('a', 'b'))]);
  stubs.overviewDock.mockReturnValue(null);
  stubs.newTileLayoutId.mockReturnValue('n');
  stubs.isSessionOverviewOpen.mockReturnValue(true);
  reattachable('a');
  await host.onSessionReturning('a');
  expect(stubs.refreshSessionOverview).toHaveBeenCalledTimes(1);
  expect(api().openTerminal).toHaveBeenCalledTimes(1);

  store([]);
  await host.onSessionReturning('a');
  expect(stubs.refreshSessionOverview).toHaveBeenCalledTimes(1);
  expect(api().openTerminal).toHaveBeenCalledTimes(2);
});

test('a session that changes owner: back here, to a window, or to this window again', async () => {
  store([]);
  reattachable('a');
  await host.onSessionOwnerChangedHere('a', 'returning');
  expect(api().openTerminal).toHaveBeenCalledTimes(1);

  const e = entry('b');
  keepOpen('b', e);
  expect(host.onSessionOwnerChangedHere('b', 'window')).toBeNull();
  expect(e.shadow).toBe(true);
  expect(host.onSessionOwnerChangedHere('b', 'main')).toBeNull();
  expect(e.shadow).toBe(false);
  expect(host.onSessionOwnerChangedHere('nobody', 'main')).toBeNull();
  expect(host.onSessionOwnerChangedHere('nobody', 'window')).toBeNull();
});

test('a start asked for by a session window: the session starts here unseen and moves to the window', async () => {
  stubs.launchNewSession.mockResolvedValue('new-id');
  const made = entry('new-id');
  stubs.launchNewSession.mockImplementation(() => {
    keepOpen('new-id', made);
    return Promise.resolve('new-id');
  });
  await runFor('launchNewSession', [{ id: 'p' }, { runtime: 'claude' }, { focus: true, extra: 1, relayId: 'launch-1' }], 'win1');
  expect(callsOf(stubs.launchNewSession)[0]?.slice(0, 2)).toEqual([{ id: 'p' }, { runtime: 'claude' }]);
  // The token of the start is for the window that sent it: the start itself is not given it.
  expect(callArg(stubs.launchNewSession, 0, 2)).toMatchObject({ focus: false, extra: 1 });
  expect(callArg(stubs.launchNewSession, 0, 2)).not.toHaveProperty('relayId');
  expect(callArg(stubs.launchNewSession, 0, 2)).toHaveProperty('onFailed', expect.any(Function));
  expect(made.unfitted).toBe(true);
  // With the token, so that window knows which of its launches this is.
  expect(api().moveSessionToWindow).toHaveBeenCalledWith('cur:new-id', 'win1', 'launch-1');

  stubs.launchNewSession.mockClear();
  await runFor('launchNewSession', [{ id: 'p' }], 'win1');
  expect(callsOf(stubs.launchNewSession)[0]?.slice(0, 2)).toEqual([{ id: 'p' }, undefined]);
  expect(callArg(stubs.launchNewSession, 0, 2)).toMatchObject({ focus: false });
  expect(callArg(stubs.launchNewSession, 0, 2)).toHaveProperty('onFailed', expect.any(Function));
});

test('a start that fails here is told to the window that asked for it, by its token, with its reason, and moves nothing', async () => {
  stubs.launchNewSession.mockImplementation((_project: unknown, _options: unknown, how: unknown) => {
    unchecked<{ onFailed(error: string): void }>(how).onFailed('claude not found');
    return Promise.resolve(undefined);
  });
  await runFor('launchNewSession', [{ id: 'p' }, null, { relayId: 'launch-2' }], 'win1');
  expect(stubs.tellStartFailed).toHaveBeenCalledTimes(1);
  expect(stubs.tellStartFailed).toHaveBeenCalledWith('win1', 'launch-2', 'claude not found');
  expect(api().moveSessionToWindow).not.toHaveBeenCalled();
  // One that sent no token (or a bad one) names none: the window still hears why.
  await runFor('launchNewSession', [{ id: 'p' }, null, { relayId: 7 }], 'win1');
  await runFor('launchNewSession', [{ id: 'p' }], 'win1');
  expect(callsOf(stubs.tellStartFailed).slice(1)).toEqual([
    ['win1', null, 'claude not found'],
    ['win1', null, 'claude not found'],
  ]);
  stubs.tellStartFailed.mockClear();
  stubs.launchNewSession.mockResolvedValue('new-id');
  await runFor('launchNewSession', [{ id: 'p' }], 'win1');
  expect(stubs.tellStartFailed).not.toHaveBeenCalled();
});

test('a start that gives no session, or a bad one, moves nothing', async () => {
  await runFor('launchNewSession', 'not an array', 'w');
  stubs.launchNewSession.mockResolvedValue(undefined);
  await runFor('launchNewSession', [{}], 'w');
  stubs.launchNewSession.mockResolvedValue('');
  await runFor('launchNewSession', [{}], 'w');
  await runFor('somethingElse', [{}], 'w');
  expect(api().moveSessionToWindow).not.toHaveBeenCalled();
});

test('a terminal asked for by a session window starts here, joins the lists and moves; one that did not start moves nothing', async () => {
  stubs.openRawTerminalSession.mockResolvedValue({ ok: true });
  await runFor('openRawTerminalSession', [{ sessionId: 'raw' }], 'w');
  expect(stubs.openRawTerminalSession).toHaveBeenCalledWith({ sessionId: 'raw' }, { show: false });
  expect(stubs.tellTerminalFailed).toHaveBeenCalledWith('w', { sessionId: 'raw' }, { ok: true });
  expect(stubs.loadProjects).toHaveBeenCalledTimes(1);
  expect(api().moveSessionToWindow).toHaveBeenCalledWith('cur:raw', 'w');

  api().moveSessionToWindow.mockClear();
  stubs.openRawTerminalSession.mockResolvedValue({ ok: false });
  await runFor('openRawTerminalSession', [{ sessionId: 'raw' }], 'w');
  // The window that asked hears it did not open (tellTerminalFailed decides from the answer, and says why).
  expect(stubs.tellTerminalFailed).toHaveBeenLastCalledWith('w', { sessionId: 'raw' }, { ok: false });
  await runFor('openRawTerminalSession', [null], 'w');
  await runFor('openRawTerminalSession', [{}], 'w');
  expect(api().moveSessionToWindow).not.toHaveBeenCalled();
});

test('a terminal this window already had keeps what it knows about its layout', async () => {
  const had = entry('raw');
  keepOpen('raw', had);
  stubs.openRawTerminalSession.mockResolvedValue({ ok: true });
  await runFor('openRawTerminalSession', [{ sessionId: 'raw' }], 'w');
  expect(had.unfitted).toBeUndefined();
});

test('a main window loaded again shows what is in a session window as being there, and leaves the rest', async () => {
  const sessions = [{ sessionId: 'away' }, { sessionId: 'here' }, { sessionId: 'open' }];
  const made = entry('away');
  stubs.createTerminalEntry.mockImplementation(() => {
    keepOpen('away', made);
    return made;
  });
  keepOpen('open', entry('open'));
  api().getSessionOwners = vi.fn().mockResolvedValue(['away', 'open']);
  expect(await host.shadowSessionsInWindows(sessions)).toEqual([{ sessionId: 'here' }]);
  expect(callsOf(stubs.createTerminalEntry)).toEqual([[{ sessionId: 'away' }]]);
  expect(stubs.endTerminalReplay).toHaveBeenCalledWith(made, null);
  expect(made.shadow).toBe(true);
});

test('with nothing to ask about, in another window or with no answer, every session is left', async () => {
  const sessions = [{ sessionId: 'a' }];
  api().getSessionOwners = vi.fn().mockRejectedValue(new Error('gone'));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(await host.shadowSessionsInWindows(sessions)).toBe(sessions);
  expect(warn).toHaveBeenCalled();
  expect(await host.shadowSessionsInWindows([])).toEqual([]);
  setProjectWindowInfo({});
  expect(await host.shadowSessionsInWindows(sessions)).toBe(sessions);
  expect(api().getSessionOwners).toHaveBeenCalledTimes(1);
});

test('the main window registers what main tells it, and nothing in another window', async () => {
  setProjectWindowInfo({});
  const mainApi = api();
  mainApi.onSessionOwnerChanged = vi.fn();
  host.installSessionWindowHost();
  expect(mainApi.onSessionOwnerChanged).not.toHaveBeenCalled();
  expect(stubs.dropStaleWindowLayouts).not.toHaveBeenCalled();
  setProjectWindowInfo(null);

  const handlers: Partial<Record<'onSessionOwnerChanged' | 'onSessionWindowRun' | 'onProcessExited' | 'onSessionDetected' | 'onSessionForked', (...args: unknown[]) => unknown>> = {};
  for (const name of ['onSessionOwnerChanged', 'onSessionWindowRun', 'onProcessExited', 'onSessionDetected', 'onSessionForked'] as const) {
    mainApi[name] = vi.fn((cb: (...args: unknown[]) => unknown) => {
      handlers[name] = cb;
    });
  }
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  mainApi.getSetting = vi.fn().mockResolvedValue({});
  host.installSessionWindowHost();
  await vi.waitFor(() => expect(stubs.dropStaleWindowLayouts).toHaveBeenCalled());
  const stale = unchecked<(scope: string) => boolean>(callArg(stubs.dropStaleWindowLayouts, 0, 0));
  expect(stale('window:a')).toBe(true);
  expect(stale('main')).toBe(false);

  const e = entry('a');
  keepOpen('a', e);
  await handlers.onSessionOwnerChanged?.('a', 'window');
  expect(e.shadow).toBe(true);
  e.element.remove();
  const fails = vi.spyOn(host.sessionWindowHostPage.calls, 'onSessionOwnerChangedHere').mockRejectedValue(new Error('bad'));
  await handlers.onSessionOwnerChanged?.('a', 'window');
  expect(warn).toHaveBeenCalledWith('[session window] Could not follow the session', 'a', expect.any(Error));
  fails.mockRestore();

  stubs.launchNewSession.mockResolvedValue(undefined);
  await handlers.onSessionWindowRun?.('launchNewSession', [{}], 'w');
  const runFails = vi.spyOn(host.sessionWindowHostPage.calls, 'runForSessionWindow').mockRejectedValue(new Error('no'));
  await handlers.onSessionWindowRun?.('launchNewSession', [{}], 'w');
  expect(warn).toHaveBeenCalledWith('[session window] launchNewSession for a session window failed:', expect.any(Error));
  runFails.mockRestore();

  handlers.onProcessExited?.('a');
  expect(e.shadow).toBe(false);
  handlers.onProcessExited?.('a');
  handlers.onProcessExited?.('nobody');

  handlers.onSessionDetected?.('o1', 'n1');
  handlers.onSessionForked?.('o2', 'n2');
  expect(stubs.rememberSessionRekey).toHaveBeenCalledWith('o1', 'n1');
  expect(stubs.rememberSessionRekey).toHaveBeenCalledWith('o2', 'n2');
});
