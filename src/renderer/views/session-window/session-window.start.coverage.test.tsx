// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session in a window of its own (?sessionWindow=<id>), second half: opening the window's session and its chrome, the
// starts relayed to the main window, adopting a session moved here, leaving one and what the page installs.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const stubs = vi.hoisted(() => {
  history.replaceState(null, '', '/?sessionWindow=s1');
  return {
    openSession: vi.fn(),
    wrapLaunchNewSession: vi.fn<(wrap: (current: unknown) => unknown) => void>(),
    wrapOpenRawTerminalSession: vi.fn<(wrap: (open: unknown) => (session: { sessionId: string }) => Promise<unknown>) => void>(),
    startFailedElsewhere: vi.fn(),
    wrapShowSession: vi.fn<(wrap: (current: unknown) => (id: string) => unknown) => void>(),
    wrapNavigateSession: vi.fn<(wrap: (current: unknown) => () => unknown) => void>(),
    destroySession: vi.fn(),
    flushTerminalBuffer: vi.fn(),
    persisted: [] as { sessionId: string }[],
    showSession: vi.fn(),
    setupWindowPin: vi.fn(),
    placeTileSplit: vi.fn(),
    removeFromSplit: vi.fn(),
    tileViewState: vi.fn(),
    tileStore: vi.fn(),
  };
});

vi.mock('../../app/shell/open-session', () => ({ openSession: stubs.openSession, wrapLaunchNewSession: stubs.wrapLaunchNewSession }));
vi.mock('../dialogs/session-launch', () => ({ wrapOpenRawTerminalSession: stubs.wrapOpenRawTerminalSession, startFailedElsewhere: stubs.startFailedElsewhere }));
vi.mock('../../terminal/terminal-manager', () => ({
  destroySession: stubs.destroySession,
  flushTerminalBuffer: stubs.flushTerminalBuffer,
  persistedTerminalSessions: () => stubs.persisted,
  showSession: stubs.showSession,
  wrapShowSession: stubs.wrapShowSession,
}));
vi.mock('../grid/grid-view', () => ({ wrapNavigateSession: stubs.wrapNavigateSession }));
vi.mock('../../ui/tool-window', () => ({ setupWindowPin: stubs.setupWindowPin }));
vi.mock('../tiles/tile-view', () => ({
  placeTileSplit: stubs.placeTileSplit,
  removeFromSplit: stubs.removeFromSplit,
  tileCurrentId: (id: string) => id,
  tileStore: stubs.tileStore,
  tileViewState: stubs.tileViewState,
}));

import * as sw from './session-window';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import { callArg, must, byId, instance } from '../../../../testing/must';
import { keepOpen } from '../../../../testing/open-session-fake';
import { unchecked } from '../../../../testing/stand-in';

type Fn = ReturnType<typeof vi.fn>;
interface Api { [name: string]: Fn }
function entry(id: string | null, extra: Record<string, unknown> = {}): sw.ReplayEntry & { terminal: { write: Fn } } {
  return {
    ...(id ? { session: { sessionId: id } } : {}),
    terminal: { options: {}, write: vi.fn((_data: string, done?: () => void) => done?.()) },
    ...extra,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const fn of Object.values(stubs)) if (typeof fn === 'function') (fn as Fn).mockReset();
  stubs.persisted = [];
  stubs.tileViewState.mockReturnValue({ tileState: undefined });
  stubs.tileStore.mockReturnValue({ all: () => [], drop: vi.fn() });
  openSessions.clear();
  sessionMap().clear();
  app.activePtyIds = new Set<string>();
  app.activeSessionId = null;
  sw.replayExpected.clear();
  sw.sessionWindowQuiet.clear();
  sw.sessionWindowRelays.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = '';
  document.body.className = '';
  document.title = '';
  Reflect.set(window, 'api', {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'api');
});

test('the window opens its own session under the id it has now, with its own layouts scope', async () => {
  const state: { scope?: string } = {};
  const drop = vi.fn();
  stubs.tileViewState.mockReturnValue({ tileState: state });
  stubs.tileStore.mockReturnValue({ all: () => [{ id: 'mine', scope: 'window:s1' }, { id: 'theirs', scope: 'window:other' }], drop });
  localStorage.setItem(sw.SESSION_REKEYS_KEY, JSON.stringify([['s1', 's2']]));
  Reflect.set(window, 'api', { setSessionWindowViewing: vi.fn() });
  const session = { sessionId: 's2' };
  sessionMap().set('s2', session);
  await sw.startSessionWindow();
  expect(state.scope).toBe('window:s1');
  expect(drop).toHaveBeenCalledWith('mine');
  expect(drop).not.toHaveBeenCalledWith('theirs');
  expect(stubs.openSession).toHaveBeenCalledWith(session);
  expect(document.getElementById('session-window-pin')).toBeNull();
});

test('a page without the tile view starts without layouts, and a session that is gone closes the window', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const close = vi.spyOn(window, 'close').mockImplementation(() => {});
  Reflect.set(window, 'api', { getSessionStates: vi.fn().mockResolvedValue([]), setSessionWindowViewing: vi.fn() });
  await sw.startSessionWindow();
  expect(stubs.tileStore).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Nothing to open for'), 's1', expect.anything());
  expect(close).toHaveBeenCalledTimes(1);
  expect(stubs.openSession).not.toHaveBeenCalled();
});

test('the chrome: a pin in the header\'s controls, the title of the session and what the window tells main it shows', () => {
  document.body.innerHTML = '<div id="terminal-header-controls"></div><span id="terminal-header-name"> My session </span><span id="terminal-header-id"></span>';
  const viewing = vi.fn();
  Reflect.set(window, 'api', { setSessionWindowViewing: viewing });
  app.activeSessionId = 'a';
  sw.installSessionWindowChrome();
  const pin = instance(byId('session-window-pin'), HTMLButtonElement);
  expect(pin.className).toBe('tool-window-btn');
  expect(pin.parentElement?.id).toBe('terminal-header-controls');
  expect(stubs.setupWindowPin).toHaveBeenCalledWith(pin);
  expect(document.title).toBe('My session');
  expect(viewing).toHaveBeenLastCalledWith('a');

  byId('terminal-header-name').textContent = 'Renamed';
  return Promise.resolve().then(() => {
    expect(document.title).toBe('Renamed');
    byId('terminal-header-name').textContent = '  ';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(document.title).toBe('Session');
    app.activeSessionId = null;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(viewing).toHaveBeenLastCalledWith(null);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(viewing).toHaveBeenLastCalledWith(null);
  });
});

test('the chrome of a page without the header, the names or MutationObserver still follows the visibility', () => {
  const viewing = vi.fn();
  Reflect.set(window, 'api', { setSessionWindowViewing: viewing });
  vi.stubGlobal('MutationObserver', undefined);
  sw.installSessionWindowChrome();
  expect(document.getElementById('session-window-pin')).toBeNull();
  expect(document.title).toBe('Session');
  expect(viewing).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
  document.body.innerHTML = '<span id="terminal-header-name">x</span>';
  sw.installSessionWindowChrome();
  expect(document.title).toBe('x');
});

test('a start relayed to the main window resolves with the session it hands over', async () => {
  const run = vi.fn().mockResolvedValue(true);
  Reflect.set(window, 'api', { sessionWindowRun: run });
  const done = sw.relayToMainWindow('launchNewSession', [1, 2], 'want');
  await Promise.resolve();
  await Promise.resolve();
  expect(run).toHaveBeenCalledWith('launchNewSession', [1, 2]);
  expect(sw.sessionWindowRelays).toHaveLength(1);
  expect(sw.sessionWindowRelays[0]?.id).toBe('want');
  sw.sessionWindowRelays[0]?.settle('want');
  expect(await done).toBe('want');
  expect(sw.sessionWindowRelays).toHaveLength(0);
});

test('a relay settles once, and an unknown one settles nothing', async () => {
  Reflect.set(window, 'api', { sessionWindowRun: vi.fn().mockResolvedValue(true) });
  const done = sw.relayToMainWindow('x', []);
  const relay = must(sw.sessionWindowRelays.at(0));
  relay.settle('first');
  relay.settle('second');
  expect(await done).toBe('first');
});

test('the main window refusing, or failing to answer, settles the relay with none', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  Reflect.set(window, 'api', { sessionWindowRun: vi.fn().mockResolvedValue(false) });
  expect(await sw.relayToMainWindow('a', [])).toBeNull();
  expect(warn).toHaveBeenCalledWith('[session window] The main window refused a');
  Reflect.set(window, 'api', { sessionWindowRun: vi.fn().mockRejectedValue(new Error('gone')) });
  expect(await sw.relayToMainWindow('b', [])).toBeNull();
  expect(warn).toHaveBeenCalledWith('[session window] Could not ask the main window for b:', expect.any(Error));
});

test('a start the main window never hands over gives up after the relay time', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  Reflect.set(window, 'api', { sessionWindowRun: vi.fn().mockResolvedValue(true) });
  const done = sw.relayToMainWindow('slow', []);
  await vi.advanceTimersByTimeAsync(sw.SESSION_WINDOW_RELAY_MS);
  expect(await done).toBeNull();
  expect(warn).toHaveBeenCalledWith('[session window] The main window did not hand over the session of slow in time');
  expect(sw.sessionWindowRelays).toHaveLength(0);
});

test('a relay already taken away when its time comes is left alone', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  Reflect.set(window, 'api', { sessionWindowRun: vi.fn().mockResolvedValue(true) });
  void sw.relayToMainWindow('slow', []);
  sw.sessionWindowRelays.length = 0;
  await vi.advanceTimersByTimeAsync(sw.SESSION_WINDOW_RELAY_MS);
  expect(warn).not.toHaveBeenCalled();
});

const P = { projectPath: '/work/p' };
const Q = { projectPath: '/work/q' };
/** What a caller adds to a launch beyond what the session window reads, which it passes on. */
const carried = { focus: true, extra: true };

test('launching here is relayed to main and shown here unless asked not to', async () => {
  const relay = vi.spyOn(sw.sessionWindowPage.calls, 'relayToMainWindow').mockResolvedValue('new');
  // Each launch carries a token of its own, which main hands back when its start fails.
  const token = unchecked<string>(expect.stringMatching(/^launch-\d+$/));
  expect(await sw.launchFromSessionWindow(P, { a: 1 }, carried)).toBe('new');
  expect(relay).toHaveBeenCalledWith('launchNewSession', [P, { a: 1 }, { extra: true, focus: false, relayId: token }], null, token);
  expect(stubs.showSession).toHaveBeenCalledWith('new');
  stubs.showSession.mockClear();
  expect(await sw.launchFromSessionWindow(P, null, { focus: false })).toBe('new');
  expect(relay).toHaveBeenLastCalledWith('launchNewSession', [P, null, { focus: false, relayId: token }], null, token);
  expect(await sw.launchFromSessionWindow(P)).toBe('new');
  expect(relay).toHaveBeenLastCalledWith('launchNewSession', [P, null, { focus: false, relayId: token }], null, token);
  const tokens = relay.mock.calls.map(call => call[3]);
  expect(new Set(tokens).size).toBe(tokens.length);
  relay.mockResolvedValue(null);
  stubs.showSession.mockClear();
  expect(await sw.launchFromSessionWindow(P, null)).toBeUndefined();
  expect(stubs.showSession).not.toHaveBeenCalled();
});

test('a terminal that runs, or is being adopted, is reattached here; a new one is started by the main window', async () => {
  const open = vi.fn().mockResolvedValue({ ok: true });
  const wrapped = sw.terminalFromSessionWindow(open);
  await wrapped(null);
  await wrapped({ sessionId: '' });
  expect(open).toHaveBeenCalledTimes(2);
  sw.replayExpected.add('expected');
  await wrapped({ sessionId: 'expected' }, { show: false });
  app.activePtyIds = new Set(['live']);
  await wrapped({ sessionId: 'live' });
  expect(open).toHaveBeenCalledTimes(4);
  expect(open).toHaveBeenLastCalledWith({ sessionId: 'live' }, {});

  const relay = vi.spyOn(sw.sessionWindowPage.calls, 'relayToMainWindow');
  relay.mockResolvedValue(null);
  expect(await wrapped({ sessionId: 'fresh' })).toEqual({ ok: false, error: 'The main window did not start the terminal.' });
  relay.mockResolvedValue('fresh');
  expect(await wrapped({ sessionId: 'fresh' })).toEqual({ ok: true, reattached: true });
  expect(relay).toHaveBeenLastCalledWith('openRawTerminalSession', [{ sessionId: 'fresh' }, { show: false }], 'fresh');
  expect(stubs.showSession).toHaveBeenCalledWith('fresh');
  stubs.showSession.mockClear();
  await wrapped({ sessionId: 'fresh' }, { show: false });
  expect(stubs.showSession).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledTimes(4);
});

test('a start the main window could not do ends the one that waits for it at once, and says why', async () => {
  Reflect.set(window, 'api', { sessionWindowRun: vi.fn().mockResolvedValue(true) });
  const first = sw.relayToMainWindow('launchNewSession', [], null, 'launch-a');
  const terminal = sw.relayToMainWindow('openRawTerminalSession', [], 't1');
  const second = sw.relayToMainWindow('launchNewSession', [], null, 'launch-b');
  // A terminal is known by its id: only its own start ends.
  sw.relayedStartFailed('t1', 'no shell');
  expect(await terminal).toBeNull();
  expect(stubs.startFailedElsewhere).toHaveBeenLastCalledWith('t1', 'no shell');
  expect(sw.sessionWindowRelays).toHaveLength(2);
  // A launch is known by its token: the one that failed ends, not the one that was asked for before it.
  sw.relayedStartFailed('launch-b', 'claude not found');
  expect(await second).toBeNull();
  expect(stubs.startFailedElsewhere).toHaveBeenLastCalledWith('launch-b', 'claude not found');
  expect(sw.sessionWindowRelays.map(relay => relay.token)).toEqual(['launch-a']);
  // A notice that names no start ends none: the reason is shown, and every start goes on waiting.
  sw.relayedStartFailed(null, 'no name');
  expect(stubs.startFailedElsewhere).toHaveBeenLastCalledWith(null, 'no name');
  expect(sw.sessionWindowRelays).toHaveLength(1);
  // Nothing needs to have been waiting (it gave up): the reason is still shown, and the later one is left alone.
  sw.relayedStartFailed('gone', 'late');
  expect(stubs.startFailedElsewhere).toHaveBeenLastCalledWith('gone', 'late');
  expect(sw.sessionWindowRelays).toHaveLength(1);
  // The one that did not fail is handed its session as ever.
  must(sw.sessionWindowRelays[0]).settle('new');
  expect(await first).toBe('new');
});

test('a launch or a terminal that fails in the main window answers at once, not after the relay time', async () => {
  const run = vi.fn().mockResolvedValue(true);
  Reflect.set(window, 'api', { sessionWindowRun: run });
  const slow = sw.launchFromSessionWindow(P, null, { focus: true });
  const failing = sw.launchFromSessionWindow(Q, null, { focus: true });
  const terminal = sw.terminalFromSessionWindow(vi.fn<(session: { sessionId: string }) => Promise<undefined>>())({ sessionId: 't1' });
  await vi.advanceTimersByTimeAsync(0);
  // The second start fails while the first is still starting: the first is not told it failed.
  const [, , token] = unchecked<[unknown, unknown, { relayId: string }]>(callArg(run, 1, 1));
  sw.relayedStartFailed(token.relayId, 'claude not found');
  await expect(failing).resolves.toBeUndefined();
  sw.relayedStartFailed('t1', 'no shell');
  await expect(terminal).resolves.toEqual({ ok: false, error: 'The main window did not start the terminal.' });
  expect(stubs.showSession).not.toHaveBeenCalled();
  expect(sw.sessionWindowRelays).toHaveLength(1);
  must(sw.sessionWindowRelays[0]).settle('new');
  await expect(slow).resolves.toBe('new');
  expect(stubs.showSession).toHaveBeenCalledWith('new');
});

function settleSpy(id: string | null) {
  const settle = vi.fn();
  sw.sessionWindowRelays.push({ id, timer: 0, settle });
  return settle;
}

test('a session moved here is opened, quietly, and settles the start that asked for it', async () => {
  const session = { sessionId: 'm' };
  sessionMap().set('m', session);
  const other = settleSpy('other');
  const mine = settleSpy('m');
  stubs.openSession.mockImplementation(() => {
    expect(sw.replayExpected.has('m')).toBe(true);
    expect(sw.sessionWindowQuiet.has('m')).toBe(true);
    keepOpen('m', entry('m'));
    return Promise.resolve();
  });
  await sw.adoptMovedSession('m');
  expect(stubs.openSession).toHaveBeenCalledWith(session);
  expect(mine).toHaveBeenCalledWith('m');
  expect(other).not.toHaveBeenCalled();
  expect(sw.replayExpected.has('m')).toBe(false);
  expect(sw.sessionWindowQuiet.has('m')).toBe(false);
});

test('a moved session finds the start that waits for it by its new id, or the first that waits for any', async () => {
  localStorage.setItem(sw.SESSION_REKEYS_KEY, JSON.stringify([['old', 'new']]));
  sessionMap().set('new', { sessionId: 'new' });
  stubs.openSession.mockImplementation(() => { keepOpen('new', entry('new')); return Promise.resolve(); });
  const byNew = settleSpy('new');
  await sw.adoptMovedSession('old');
  expect(byNew).toHaveBeenCalledWith('new');
  sw.sessionWindowRelays.length = 0;
  const any = settleSpy(null);
  await sw.adoptMovedSession('old');
  expect(any).toHaveBeenCalledWith('new');
});

test('a launch is matched by its token, not by order; one no longer waited for takes nobody\'s', async () => {
  sessionMap().set('m', { sessionId: 'm' });
  stubs.openSession.mockImplementation(() => { keepOpen('m', entry('m')); return Promise.resolve(); });
  const [first, second] = ['launch-a', 'launch-b'].map((token) => { const settle = vi.fn(); sw.sessionWindowRelays.push({ id: null, token, timer: 0, settle }); return settle; });
  for (const token of ['launch-b', 'launch-gone']) await sw.adoptMovedSession('m', token);
  expect(second).toHaveBeenCalledWith('m');
  expect(first).not.toHaveBeenCalled();
});

test('a moved session that cannot be opened settles its start with none, or nothing waits', async () => {
  Reflect.set(window, 'api', { getSessionStates: vi.fn().mockResolvedValue([]) });
  const settle = settleSpy('m');
  await sw.adoptMovedSession('m');
  expect(settle).toHaveBeenCalledWith(null);
  expect(stubs.openSession).not.toHaveBeenCalled();
  sw.sessionWindowRelays.length = 0;
  await sw.adoptMovedSession('m');
});

test('a moved session that did not end up open settles with none', async () => {
  sessionMap().set('m', { sessionId: 'm' });
  stubs.openSession.mockImplementation(() => { keepOpen('m', entry('m', { closed: true })); return Promise.resolve(); });
  const settle = settleSpy('m');
  await sw.adoptMovedSession('m');
  expect(settle).toHaveBeenCalledWith(null);
});

test('a moved session nobody waits for goes beside the session in focus', async () => {
  sessionMap().set('m', { sessionId: 'm' });
  stubs.openSession.mockImplementation(() => { keepOpen('m', entry('m')); return Promise.resolve(); });
  await sw.adoptMovedSession('m');
  expect(stubs.placeTileSplit).not.toHaveBeenCalled();
  app.activeSessionId = 'focus';
  await sw.adoptMovedSession('m');
  expect(stubs.placeTileSplit).toHaveBeenCalledWith('focus', 'm');
  stubs.placeTileSplit.mockClear();
  stubs.openSession.mockImplementation(() => { openSessions.delete('m'); return Promise.resolve(); });
  await sw.adoptMovedSession('m');
  expect(stubs.placeTileSplit).not.toHaveBeenCalled();
});

test('a moved session that fails to open leaves no mark behind', async () => {
  sessionMap().set('m', { sessionId: 'm' });
  stubs.openSession.mockRejectedValue(new Error('boom'));
  await expect(sw.adoptMovedSession('m')).rejects.toThrow('boom');
  expect(sw.replayExpected.has('m')).toBe(false);
  expect(sw.sessionWindowQuiet.has('m')).toBe(false);
});

test('a session another window took leaves this one; the next one shows if it was in focus', () => {
  stubs.destroySession.mockImplementation((id: string) => { openSessions.delete(id); });
  sw.leaveSessionWindow('nobody');
  const gone = entry('a');
  keepOpen('a', gone);
  keepOpen('b', entry('b'));
  app.activeSessionId = 'a';
  sw.leaveSessionWindow('a');
  expect(gone.shadow).toBe(true);
  expect(gone.terminal.options.disableStdin).toBe(true);
  expect(stubs.removeFromSplit).toHaveBeenCalledWith('a');
  expect(stubs.destroySession).toHaveBeenCalledWith('a', { forgetPersisted: false, preserveHistory: true });
  expect(stubs.showSession).toHaveBeenCalledWith('b');
});

test('a session that left without being in focus, or the last one, shows nothing', () => {
  stubs.destroySession.mockImplementation((id: string) => { openSessions.delete(id); });
  keepOpen('a', entry('a'));
  keepOpen('b', entry('b'));
  app.activeSessionId = 'b';
  sw.leaveSessionWindow('a');
  expect(stubs.showSession).not.toHaveBeenCalled();
  app.activeSessionId = 'b';
  sw.leaveSessionWindow('b');
  expect(stubs.showSession).not.toHaveBeenCalled();
});

test('the page wraps its chains when ready: launch, raw terminal, show (not for a quiet id) and navigation', () => {
  sw.onSessionWindowPageReady();
  const launch = must(stubs.wrapLaunchNewSession.mock.calls[0])[0](null);
  expect(launch).toBe(sw.sessionWindowPage.calls.launchFromSessionWindow);
  const [rawWrap] = must(stubs.wrapOpenRawTerminalSession.mock.calls[0]);
  const open = vi.fn().mockResolvedValue({ ok: true });
  const raw = rawWrap(open);
  void raw({ sessionId: 'x' });
  const show = vi.fn();
  const showWrap = must(stubs.wrapShowSession.mock.calls[0])[0](show);
  sw.sessionWindowQuiet.add('quiet');
  expect(showWrap('quiet')).toBeUndefined();
  showWrap('loud');
  expect(show).toHaveBeenCalledTimes(1);
  expect(show).toHaveBeenCalledWith('loud');
  const navigate = must(stubs.wrapNavigateSession.mock.calls[0])[0](null);
  expect(navigate()).toBeUndefined();
});

test('without the preload\'s api only the body class is made', () => {
  Reflect.deleteProperty(window, 'api');
  expect(() => sw.installSessionWindow()).not.toThrow();
  expect(document.body.classList.contains('session-window')).toBe(true);
});

test('installing in a session window: the listeners of the window\'s own api and the replacements when the page is ready', async () => {
  const handlers: Partial<Record<'onTerminalReplayed' | 'onMoveSessionToWindow' | 'onRelayedStartFailed' | 'onSessionOwnerChanged' | 'onProcessExited', (...args: unknown[]) => void>> = {};
  const api: Api = {};
  for (const name of ['onTerminalReplayed', 'onMoveSessionToWindow', 'onRelayedStartFailed', 'onSessionOwnerChanged', 'onProcessExited'] as const) {
    api[name] = vi.fn((cb: (...args: unknown[]) => void) => { handlers[name] = cb; });
  }
  Reflect.set(window, 'api', api);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const close = vi.spyOn(window, 'close').mockImplementation(() => {});
  sw.installSessionWindow();

  document.dispatchEvent(new Event('DOMContentLoaded'));
  expect(stubs.wrapLaunchNewSession).toHaveBeenCalledTimes(1);

  const live = entry('r', { replaying: true });
  keepOpen('r', live);
  handlers.onTerminalReplayed?.('r');
  expect(stubs.flushTerminalBuffer).toHaveBeenCalledWith('r');
  openSessions.clear();

  sessionMap().set('m', { sessionId: 'm' });
  stubs.openSession.mockImplementation(() => { keepOpen('m', entry('m')); return Promise.resolve(); });
  handlers.onMoveSessionToWindow?.('m');
  await vi.waitFor(() => expect(stubs.openSession).toHaveBeenCalled());
  stubs.openSession.mockRejectedValue(new Error('no'));
  handlers.onMoveSessionToWindow?.('m');
  await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('[session window] Could not adopt the session', 'm', expect.any(Error)));

  const waiting = sw.relayToMainWindow('launchNewSession', [], null, 'launch-x');
  handlers.onRelayedStartFailed?.('launch-x', 'no claude');
  expect(await waiting).toBeNull();
  expect(stubs.startFailedElsewhere).toHaveBeenCalledWith('launch-x', 'no claude');

  handlers.onSessionOwnerChanged?.('m', 'terminal', true);
  expect(openSessions.get('m')?.shadow).toBeUndefined();
  handlers.onSessionOwnerChanged?.('m', 'terminal', false);
  expect(openSessions.get('m')?.shadow).toBe(true);

  handlers.onProcessExited?.('unknown');
  vi.advanceTimersByTime(1);
  expect(close).not.toHaveBeenCalled();
  handlers.onProcessExited?.('m');
  vi.advanceTimersByTime(1);
  expect(close).not.toHaveBeenCalled();
  openSessions.clear();
  keepOpen('z', entry('z'));
  handlers.onProcessExited?.('z');
  openSessions.clear();
  vi.advanceTimersByTime(1);
  expect(close).toHaveBeenCalledTimes(1);
});
