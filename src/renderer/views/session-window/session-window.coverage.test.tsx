// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session in a window of its own (?sessionWindow=<id>): holding the terminal's replies during a replay, the ids a session
// changed to, the layouts left from before, opening the window's session, the starts relayed to the main window, adopting a
// session moved here and leaving one. The page's other modules are stand-ins.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const stubs = vi.hoisted(() => {
  history.replaceState(null, '', '/?sessionWindow=s1');
  return {
    openSession: vi.fn(),
    wrapLaunchNewSession: vi.fn(),
    wrapOpenRawTerminalSession: vi.fn(),
    wrapShowSession: vi.fn(),
    wrapNavigateSession: vi.fn(),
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
vi.mock('../dialogs/session-launch', () => ({ wrapOpenRawTerminalSession: stubs.wrapOpenRawTerminalSession }));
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
import { sessionWindow } from '../../app/shell/window-mode';
import { keepOpen } from '../../../../testing/open-session-fake';
import { unchecked } from '../../../../testing/stand-in';

type Fn = ReturnType<typeof vi.fn>;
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

test('the window knows its session from the address, and the shell is told', () => {
  expect(sw.SESSION_WINDOW).toEqual({ sessionId: 's1' });
  expect(sessionWindow()).toEqual({ sessionId: 's1' });
});

test('a terminal answers and takes input, unless it reads a replay or stands for a session shown elsewhere', () => {
  const e = entry('a');
  sw.muteTerminalInput(e);
  expect(e.terminal.options.disableStdin).toBe(false);
  e.replaying = true;
  sw.muteTerminalInput(e);
  expect(e.terminal.options.disableStdin).toBe(true);
  e.replaying = false;
  e.shadow = true;
  sw.muteTerminalInput(e);
  expect(e.terminal.options.disableStdin).toBe(true);
});

test('a terminal that cannot be muted is reported with its session', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const broken = unchecked<sw.ReplayEntry>({ session: { sessionId: 'a' }, terminal: null });
  sw.muteTerminalInput(broken);
  expect(warn).toHaveBeenCalledWith('[session window] Could not set whether the terminal of', 'a', 'answers:', expect.any(TypeError));
  sw.muteTerminalInput(unchecked({ terminal: null }));
  expect(warn).toHaveBeenLastCalledWith('[session window] Could not set whether the terminal of', undefined, 'answers:', expect.any(TypeError));
});

test('replies are held for a replay and let go after the hold time if none ends it', () => {
  const e = entry('a');
  sw.holdTerminalReplies(e);
  expect(e.replaying).toBe(true);
  expect(e.terminal.options.disableStdin).toBe(true);
  vi.advanceTimersByTime(sw.REPLAY_HOLD_MS - 1);
  expect(e.replaying).toBe(true);
  vi.advanceTimersByTime(1);
  expect(e.replaying).toBe(false);
  expect(e.replayTimer).toBe(0);
  expect(e.terminal.options.disableStdin).toBe(false);
  sw.holdTerminalReplies(e);
  sw.holdTerminalReplies(e);
  sw.releaseTerminalReplies(e);
  vi.advanceTimersByTime(sw.REPLAY_HOLD_MS);
  expect(e.replaying).toBe(false);
});

test('a terminal made for a live session is about to get its replay; one for an unknown session is not', () => {
  const none = entry(null);
  sw.beginTerminalReplay(none);
  sw.beginTerminalReplay(null);
  sw.beginTerminalReplay(undefined);
  expect(none.replaying).toBeUndefined();
  const idle = entry('a');
  sw.beginTerminalReplay(idle);
  expect(idle.replaying).toBeUndefined();
  sw.replayExpected.add('a');
  sw.beginTerminalReplay(idle);
  expect(idle.replaying).toBe(true);
  const running = entry('b');
  app.activePtyIds = new Set(['b']);
  sw.beginTerminalReplay(running);
  expect(running.replaying).toBe(true);
  sw.releaseTerminalReplies(idle);
  sw.releaseTerminalReplies(running);
});

test('after open-terminal answers, a session that was started answers at once and a reattached one waits for its replay', () => {
  const started = entry('a', { replaying: true });
  sw.endTerminalReplay(started, { ok: true });
  expect(started.replaying).toBe(false);
  const reattached = entry('b', { replaying: true });
  sw.endTerminalReplay(reattached, { reattached: true });
  expect(reattached.replaying).toBe(true);
  const noAnswer = entry('c', { replaying: true });
  sw.endTerminalReplay(noAnswer, null);
  expect(noAnswer.replaying).toBe(false);
  const idle = entry('d');
  sw.endTerminalReplay(idle, { ok: true });
  sw.endTerminalReplay(null, undefined);
  expect(idle.replaying).toBeUndefined();
});

test('when the whole replay came the buffer is written and the terminal answers once xterm has read it', () => {
  sw.onTerminalReplayed('nobody');
  const idle = entry('a');
  keepOpen('a', idle);
  sw.onTerminalReplayed('a');
  expect(stubs.flushTerminalBuffer).not.toHaveBeenCalled();
  const live = entry('b', { replaying: true });
  keepOpen('b', live);
  sw.onTerminalReplayed('b');
  expect(stubs.flushTerminalBuffer).toHaveBeenCalledWith('b');
  expect(live.terminal.write).toHaveBeenCalledWith('', expect.any(Function));
  expect(live.replaying).toBe(false);
});

test('the ids a session changed to are read from storage, whatever is there', () => {
  expect(sw.readSessionRekeys()).toEqual([]);
  localStorage.setItem(sw.SESSION_REKEYS_KEY, '{not json');
  expect(sw.readSessionRekeys()).toEqual([]);
  localStorage.setItem(sw.SESSION_REKEYS_KEY, '{"a":"b"}');
  expect(sw.readSessionRekeys()).toEqual([]);
  localStorage.setItem(sw.SESSION_REKEYS_KEY, JSON.stringify([['a', 'b'], ['c'], [1, 2], 'x', ['d', 5]]));
  expect(sw.readSessionRekeys()).toEqual([['a', 'b']]);
});

test('a change of id is remembered, once per old id, the last twenty', () => {
  sw.rememberSessionRekey('a', 'a');
  sw.rememberSessionRekey('', 'b');
  sw.rememberSessionRekey('a', '');
  sw.rememberSessionRekey(1, 'b');
  sw.rememberSessionRekey('a', 2);
  expect(localStorage.getItem(sw.SESSION_REKEYS_KEY)).toBeNull();
  sw.rememberSessionRekey('a', 'b');
  sw.rememberSessionRekey('a', 'c');
  expect(sw.readSessionRekeys()).toEqual([['a', 'c']]);
  for (let i = 0; i < 25; i++) sw.rememberSessionRekey(`o${i}`, `n${i}`);
  const kept = sw.readSessionRekeys();
  expect(kept).toHaveLength(sw.SESSION_REKEYS_MAX);
  expect(kept.at(-1)).toEqual(['o24', 'n24']);
});

test('a storage that is full does not stop a change of id', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  expect(() => sw.rememberSessionRekey('a', 'b')).not.toThrow();
});

test('the id a session has now follows the changes heard of, up to eight hops', () => {
  expect(sw.currentSessionId('x')).toBe('x');
  localStorage.setItem(
    sw.SESSION_REKEYS_KEY,
    JSON.stringify([
      ['a', 'b'],
      ['b', 'c'],
    ]),
  );
  expect(sw.currentSessionId('a')).toBe('c');
  localStorage.setItem(
    sw.SESSION_REKEYS_KEY,
    JSON.stringify([
      ['a', 'b'],
      ['b', 'a'],
    ]),
  );
  expect(sw.currentSessionId('a')).toBe('a');
});

test('the window layouts left from before are dropped once per page, and only the stale ones', () => {
  const drop = vi.fn();
  stubs.tileStore.mockReturnValue({
    all: () => [
      { id: 'l1', scope: 'window:s1' },
      { id: 'l2', scope: 'project:p' },
    ],
    drop,
  });
  sw.dropStaleWindowLayouts((scope) => scope === 'window:s1');
  expect(drop).toHaveBeenCalledTimes(1);
  expect(drop).toHaveBeenCalledWith('l1');
  expect(sessionStorage.getItem(sw.SESSION_WINDOW_LAYOUTS_CHECKED)).toBe('1');
  sw.dropStaleWindowLayouts(() => true);
  expect(drop).toHaveBeenCalledTimes(1);
});

test('a session is opened as the lists know it, then as main describes a live one', async () => {
  const known = { sessionId: 'k' };
  sessionMap().set('k', known);
  expect(await sw.sessionToOpen('k')).toBe(known);
  const saved = { sessionId: 'p' };
  stubs.persisted = [saved];
  expect(await sw.sessionToOpen('p')).toBe(saved);

  Reflect.set(window, 'api', { getSessionStates: vi.fn().mockResolvedValue([{ sessionId: 'a', projectPath: '/p', projectId: 'pid', trackId: 't', runtime: 'codex' }, { sessionId: 'plain', type: 'terminal', projectPath: '/q' }, { sessionId: 'bare' }, { sessionId: 'gone', exited: true }]) });
  const agent = await sw.sessionToOpen('a');
  expect(agent).toMatchObject({ sessionId: 'a', summary: 'New session', projectPath: '/p', projectId: 'pid', trackId: 't', runtime: 'codex', name: null, starred: 0 });
  expect(sessionMap().get('a')).toBe(agent);
  expect(await sw.sessionToOpen('plain')).toMatchObject({ summary: 'Terminal', type: 'terminal', projectId: null, trackId: null });
  expect(await sw.sessionToOpen('bare')).toMatchObject({ runtime: 'claude' });
  expect(await sw.sessionToOpen('gone')).toBeNull();
  expect(await sw.sessionToOpen('unknown')).toBeNull();
});

test('main that cannot say which sessions run, or says nothing, leaves nothing to open', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  Reflect.set(window, 'api', { getSessionStates: vi.fn().mockRejectedValue(new Error('down')) });
  expect(await sw.sessionToOpen('a')).toBeNull();
  expect(warn).toHaveBeenCalledWith('[session window] Could not ask main which sessions run:', expect.any(Error));
  Reflect.set(window, 'api', { getSessionStates: vi.fn().mockResolvedValue(null) });
  expect(await sw.sessionToOpen('a')).toBeNull();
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
  stubs.openSession.mockImplementation(() => {
    keepOpen('new', entry('new'));
    return Promise.resolve();
  });
  const byNew = settleSpy('new');
  await sw.adoptMovedSession('old');
  expect(byNew).toHaveBeenCalledWith('new');
  sw.sessionWindowRelays.length = 0;
  const any = settleSpy(null);
  await sw.adoptMovedSession('old');
  expect(any).toHaveBeenCalledWith('new');
});

test("a launch is matched by its token, not by order; one no longer waited for takes nobody's", async () => {
  sessionMap().set('m', { sessionId: 'm' });
  stubs.openSession.mockImplementation(() => {
    keepOpen('m', entry('m'));
    return Promise.resolve();
  });
  const [first, second] = ['launch-a', 'launch-b'].map((token) => {
    const settle = vi.fn();
    sw.sessionWindowRelays.push({ id: null, token, timer: 0, settle });
    return settle;
  });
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
  stubs.openSession.mockImplementation(() => {
    keepOpen('m', entry('m', { closed: true }));
    return Promise.resolve();
  });
  const settle = settleSpy('m');
  await sw.adoptMovedSession('m');
  expect(settle).toHaveBeenCalledWith(null);
});

test('a moved session nobody waits for goes beside the session in focus', async () => {
  sessionMap().set('m', { sessionId: 'm' });
  stubs.openSession.mockImplementation(() => {
    keepOpen('m', entry('m'));
    return Promise.resolve();
  });
  await sw.adoptMovedSession('m');
  expect(stubs.placeTileSplit).not.toHaveBeenCalled();
  app.activeSessionId = 'focus';
  await sw.adoptMovedSession('m');
  expect(stubs.placeTileSplit).toHaveBeenCalledWith('focus', 'm');
  stubs.placeTileSplit.mockClear();
  stubs.openSession.mockImplementation(() => {
    openSessions.delete('m');
    return Promise.resolve();
  });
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
