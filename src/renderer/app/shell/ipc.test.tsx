// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell does with the events of the main process about sessions (ipc.ts): terminal output into the write buffers, a
// session detected or forked, a process that exited, a notification that needs the user, the busy state, the subagents, the
// window's visibility and what a paired phone sees. window.api is a stand-in that keeps each callback; the terminals, the
// sidebar and the project helpers are stand-ins too, the state is the shell's own.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  buffers: new Map<string, { chunks: string[]; syncDepth: number; rafId: number; timerId: number | ReturnType<typeof setTimeout> }>(),
  cards: new Map<string, unknown>(),
  intentional: { value: false },
  loaded: { resolve: null as null | (() => void) },
  fns: {
    flushTerminalBuffer: vi.fn(), scheduleFlush: vi.fn(), destroySession: vi.fn(), rekeyTerminalHistory: vi.fn(),
    rekeyFilePanelState: vi.fn(), setActiveSession: vi.fn(), pollActiveSessions: vi.fn(), refreshSidebar: vi.fn(),
    loadProjects: vi.fn(() => Promise.resolve()),
    rekeyProjectSessionState: vi.fn(), removeSessionFromTrees: vi.fn(), updateProjectStatusDots: vi.fn(),
    bumpSessionEvent: vi.fn(), clearNotifications: vi.fn(), clearUnread: vi.fn(), isSessionSeen: vi.fn(() => false), markUnread: vi.fn(),
    rekeySessionActivity: vi.fn(), setActivity: vi.fn(), setSubagentActivity: vi.fn(),
  },
}));

vi.mock('./activity', () => ({
  bumpSessionEvent: mocks.fns.bumpSessionEvent, clearNotifications: mocks.fns.clearNotifications, clearUnread: mocks.fns.clearUnread,
  isSessionSeen: mocks.fns.isSessionSeen, markUnread: mocks.fns.markUnread, rekeySessionActivity: mocks.fns.rekeySessionActivity,
  setActivity: mocks.fns.setActivity, setSubagentActivity: mocks.fns.setSubagentActivity,
}));
vi.mock('./core', () => ({ setActiveSession: mocks.fns.setActiveSession }));
vi.mock('./running', () => ({ pollActiveSessions: mocks.fns.pollActiveSessions }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: mocks.fns.refreshSidebar }));
vi.mock('./projects', () => ({ loadProjects: mocks.fns.loadProjects }));
vi.mock('../../terminal/terminal-manager', () => ({
  ESC_SYNC_START: '<sync-start>', ESC_SYNC_END: '<sync-end>', SYNC_BUFFER_TIMEOUT: 100,
  destroySession: mocks.fns.destroySession, flushTerminalBuffer: mocks.fns.flushTerminalBuffer, rekeyTerminalHistory: mocks.fns.rekeyTerminalHistory,
  scheduleFlush: mocks.fns.scheduleFlush, terminalWriteBuffers: mocks.buffers, wasIntentionalExit: () => mocks.intentional.value,
}));
vi.mock('../../views/files/file-panel', () => ({ rekeyFilePanelState: mocks.fns.rekeyFilePanelState }));
vi.mock('../../views/grid/grid-view', () => ({ gridCards: () => mocks.cards }));
vi.mock('../../views/projects/helpers-island', () => ({
  projectHelpers: () => ({
    rekeyProjectSessionState: mocks.fns.rekeyProjectSessionState, removeSessionFromTrees: mocks.fns.removeSessionFromTrees,
    updateProjectStatusDots: mocks.fns.updateProjectStatusDots,
  }),
}));

import { globals, startIpc } from './ipc';
import { app, attentionSessions, openSessions, pendingSessions, sessionMap, sessionSubagentState } from './state';

type Callback = (...args: unknown[]) => unknown;
const callbacks = new Map<string, Callback>();
let sessionStates: () => Promise<unknown>;
const fire = (name: string, ...args: unknown[]) => callbacks.get(name)?.(...args);

function terminal() {
  return { write: vi.fn() };
}

function page(): void {
  document.body.innerHTML = `
    <div id="terminal-header-id"></div><div id="terminal-header-name"></div><div id="terminal-header" style="display: block"></div>
    <div id="placeholder" style="display: none"></div><div id="grid-viewer-count"></div><div id="terminal-header-pty-title" style="display: none"></div>
    <div class="session-item active" data-session-id="old"></div>
    <div class="session-item" data-session-id="real-id"><span class="session-summary">A summary</span></div>
    <div class="session-item" data-session-id="s1"></div>`;
}

beforeEach(() => {
  vi.useFakeTimers();
  page();
  callbacks.clear();
  mocks.buffers.clear();
  mocks.cards.clear();
  mocks.intentional.value = false;
  for (const fn of Object.values(mocks.fns)) fn.mockClear();
  mocks.fns.loadProjects.mockImplementation(() => Promise.resolve());
  mocks.fns.isSessionSeen.mockImplementation(() => false);
  sessionStates = () => Promise.resolve([]);
  const api = new Proxy({}, {
    get: (_target, name: string) => {
      if (name === 'getSessionStates') return () => sessionStates();
      return (callback: Callback) => { callbacks.set(name, callback); };
    },
  });
  (window as unknown as { api: unknown }).api = api;
  app.activeSessionId = null;
  app.gridViewActive = false;
  app.windowOnScreen = true;
  app.remoteViewing = new Set();
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  startIpc();
});

afterEach(() => {
  vi.useRealTimers();
  for (const set of [attentionSessions]) set.clear();
  for (const map of [openSessions, pendingSessions, sessionMap(), sessionSubagentState] as Map<string, unknown>[]) map.clear();
  document.body.innerHTML = '';
});

describe('terminal output', () => {
  const open = (id: string) => openSessions.set(id, { session: { sessionId: id }, terminal: terminal() } as never);

  test('output of a session that is not open is dropped; the first chunk of an open one makes its buffer and is flushed on the next frame', () => {
    fire('onTerminalData', 'nothing', 'data');
    expect(mocks.buffers.size).toBe(0);
    open('s1');
    fire('onTerminalData', 's1', 'hello');
    const buffer = mocks.buffers.get('s1');
    expect(buffer?.chunks).toEqual(['hello']);
    expect(mocks.fns.scheduleFlush).toHaveBeenCalledWith('s1', buffer);
    fire('onTerminalData', 's1', ' world');
    expect(mocks.buffers.get('s1')).toBe(buffer);
    expect(buffer?.chunks).toEqual(['hello', ' world']);
  });

  test('inside a synchronized update it keeps buffering, with a timer so nothing is held for ever, and flushes when the update ends', () => {
    open('s1');
    fire('onTerminalData', 's1', 'a<sync-start>b');
    const buffer = mocks.buffers.get('s1');
    expect(buffer?.syncDepth).toBe(1);
    expect(mocks.fns.scheduleFlush).not.toHaveBeenCalled();
    const timer = buffer?.timerId;
    expect(timer).toBeTruthy();
    fire('onTerminalData', 's1', 'more');
    expect(buffer?.timerId).toBe(timer);
    vi.advanceTimersByTime(100);
    expect(mocks.fns.flushTerminalBuffer).toHaveBeenCalledWith('s1');
    fire('onTerminalData', 's1', 'end<sync-end>');
    expect(buffer?.syncDepth).toBe(0);
    expect(buffer?.timerId).toBe(0);
    expect(mocks.fns.scheduleFlush).toHaveBeenCalledWith('s1', buffer);
    fire('onTerminalData', 's1', '<sync-end>');
    expect(buffer?.syncDepth).toBe(0);
  });
});

describe('a session that gets its real id', () => {
  const entry = () => ({ session: { sessionId: 'temp' }, terminal: terminal() });

  test('everything that knew it by the temporary id learns the real one, and the row of the list is selected once the projects are read', async () => {
    const opened = entry();
    openSessions.set('temp', opened as never);
    pendingSessions.set('temp', { session: opened.session, projectPath: '/p' });
    sessionMap().set('temp', opened.session);
    app.activeSessionId = 'temp';
    fire('onSessionDetected', 'temp', 'real-id');
    expect(opened.session.sessionId).toBe('real-id');
    expect(mocks.fns.setActiveSession).toHaveBeenCalledWith('real-id');
    for (const fn of [mocks.fns.rekeySessionActivity, mocks.fns.rekeyTerminalHistory, mocks.fns.rekeyProjectSessionState, mocks.fns.rekeyFilePanelState]) {
      expect(fn).toHaveBeenCalledWith('temp', 'real-id');
    }
    expect(openSessions.has('temp')).toBe(false);
    expect(openSessions.get('real-id')).toBe(opened);
    expect(pendingSessions.get('real-id')).toMatchObject({ sessionId: 'real-id' });
    expect(pendingSessions.has('temp')).toBe(false);
    expect(sessionMap().get('real-id')).toBe(opened.session);
    expect(sessionMap().has('temp')).toBe(false);
    expect(document.getElementById('terminal-header-id')?.textContent).toBe('real-id');
    expect(mocks.fns.pollActiveSessions).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector('[data-session-id="old"]')?.classList.contains('active')).toBe(false);
    expect(document.querySelector('[data-session-id="real-id"]')?.classList.contains('active')).toBe(true);
  });

  test('a session that is not the active one, with no pending entry, and a row that is not in the list yet', async () => {
    const opened = entry();
    openSessions.set('temp', opened as never);
    app.activeSessionId = 'other';
    fire('onSessionDetected', 'temp', 'unlisted');
    expect(mocks.fns.setActiveSession).not.toHaveBeenCalled();
    expect(pendingSessions.size).toBe(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector('[data-session-id="old"]')?.classList.contains('active')).toBe(true);
  });

  test('a session that is not open is not re-keyed', () => {
    fire('onSessionDetected', 'nothing', 'real-id');
    expect(mocks.fns.rekeySessionActivity).not.toHaveBeenCalled();
  });
});

describe('a session that forks', () => {
  test('it takes the new id everywhere, the row is selected, and the header takes the name of its summary', async () => {
    const opened = { session: { sessionId: 'old-fork' }, terminal: terminal() };
    openSessions.set('old-fork', opened as never);
    pendingSessions.set('old-fork', { session: opened.session, projectPath: '/p' });
    app.activeSessionId = 'old-fork';
    fire('onSessionForked', 'old-fork', 'real-id');
    expect(mocks.fns.setActiveSession).toHaveBeenCalledWith('real-id');
    expect(openSessions.get('real-id')).toBe(opened);
    expect(pendingSessions.get('real-id')).toMatchObject({ sessionId: 'real-id' });
    expect(sessionMap().get('real-id')).toBe(opened.session);
    expect(document.getElementById('terminal-header-id')?.textContent).toBe('real-id');
    await vi.advanceTimersByTimeAsync(0);
    expect(document.getElementById('terminal-header-name')?.textContent).toBe('A summary');
    expect(document.querySelector('[data-session-id="real-id"]')?.classList.contains('active')).toBe(true);
  });

  test('a fork of a session that is not active, without a pending entry and with a row without summary, or without a row, or not open at all', async () => {
    openSessions.set('f1', { session: { sessionId: 'f1' }, terminal: terminal() } as never);
    fire('onSessionForked', 'f1', 's1');
    expect(mocks.fns.setActiveSession).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.getElementById('terminal-header-name')?.textContent).toBe('');
    expect(document.querySelector('[data-session-id="s1"]')?.classList.contains('active')).toBe(true);
    openSessions.set('f2', { session: { sessionId: 'f2' }, terminal: terminal() } as never);
    fire('onSessionForked', 'f2', 'no-row');
    await vi.advanceTimersByTimeAsync(0);
    mocks.fns.rekeySessionActivity.mockClear();
    fire('onSessionForked', 'not-open', 'x');
    expect(mocks.fns.rekeySessionActivity).not.toHaveBeenCalled();
  });
});

describe('a process that exits', () => {
  const entryFor = (id: string, type?: string) => {
    const opened = { session: { sessionId: id, type }, terminal: terminal(), closed: false };
    openSessions.set(id, opened as never);
    sessionMap().set(id, opened.session);
    return opened;
  };

  test('a session that died on its own stays behind a banner with the reason, its pending entry marked dead, and its subagents stopped', () => {
    const opened = entryFor('s1');
    pendingSessions.set('s1', { session: opened.session, projectPath: '/p' });
    sessionSubagentState.set('s1', true);
    fire('onProcessExited', 's1', 2, null, false);
    expect(mocks.fns.setSubagentActivity).toHaveBeenCalledWith('s1', false);
    expect(opened.closed).toBe(true);
    expect(opened.terminal.write).toHaveBeenCalledWith(expect.stringContaining('session exited (code 2)'));
    expect((pendingSessions.get('s1') as { exited?: boolean }).exited).toBe(true);
    expect(mocks.fns.destroySession).not.toHaveBeenCalled();
    expect(mocks.fns.pollActiveSessions).toHaveBeenCalledTimes(1);
    fire('onProcessExited', 's1', null, 'SIGKILL', false);
    expect(opened.terminal.write).toHaveBeenLastCalledWith(expect.stringContaining('signal SIGKILL'));
  });

  test('the banner is not written when the terminal cannot take it, nor when there is no terminal; the grid shows how many sessions are left', () => {
    const opened = entryFor('s1');
    opened.terminal.write.mockImplementation(() => { throw new Error('disposed'); });
    app.gridViewActive = true;
    mocks.cards.set('a', {});
    fire('onProcessExited', 's1', 1, null, false);
    expect(document.getElementById('grid-viewer-count')?.textContent).toBe('1 session');
    mocks.cards.set('b', {});
    fire('onProcessExited', 'unknown', 1, null, false);
    expect(document.getElementById('grid-viewer-count')?.textContent).toBe('2 sessions');
  });

  test('a session that the user ended is cleaned up: the active one clears the header, a terminal or a pending one leaves the list', () => {
    mocks.intentional.value = true;
    const opened = entryFor('s1');
    pendingSessions.set('s1', { session: opened.session, projectPath: '/p' });
    app.activeSessionId = 's1';
    app.cachedProjects = [{ projectPath: '/p', sessions: [{ sessionId: 's1' }, { sessionId: 's2' }] }] as never;
    app.cachedAllProjects = [{ projectPath: '/p', sessions: [{ sessionId: 's1' }] }] as never;
    fire('onProcessExited', 's1', 0, null, true);
    expect(mocks.fns.destroySession).toHaveBeenCalledWith('s1');
    expect(mocks.fns.setActiveSession).toHaveBeenCalledWith(null);
    expect((document.getElementById('terminal-header') as HTMLElement).style.display).toBe('none');
    expect((document.getElementById('placeholder') as HTMLElement).style.display).toBe('');
    expect(pendingSessions.has('s1')).toBe(false);
    expect(app.cachedProjects.at(0)?.sessions.map((s) => s.sessionId)).toEqual(['s2']);
    expect(app.cachedAllProjects.at(0)?.sessions).toEqual([]);
    expect(mocks.fns.removeSessionFromTrees).toHaveBeenCalledWith('s1');
    expect(sessionMap().has('s1')).toBe(false);
    expect(mocks.fns.refreshSidebar).toHaveBeenCalledTimes(1);
    expect(mocks.fns.loadProjects).toHaveBeenCalledTimes(1);
    expect(mocks.fns.pollActiveSessions).toHaveBeenCalledTimes(1);
  });

  test('a plain terminal that exits is dropped without reading the projects again; a session with data keeps its row; the grid is counted', () => {
    mocks.intentional.value = true;
    entryFor('t1', 'terminal');
    fire('onProcessExited', 't1', 0, null, false);
    expect(mocks.fns.removeSessionFromTrees).toHaveBeenCalledWith('t1');
    expect(mocks.fns.loadProjects).not.toHaveBeenCalled();
    entryFor('s2');
    app.activeSessionId = 'other';
    fire('onProcessExited', 's2', 0, null, true);
    expect(mocks.fns.removeSessionFromTrees).toHaveBeenCalledTimes(1);
    expect(mocks.fns.setActiveSession).not.toHaveBeenCalled();
    entryFor('s3');
    app.gridViewActive = true;
    fire('onProcessExited', 's3', 0, null, true);
    expect(document.getElementById('grid-viewer-count')?.textContent).toBe('0 sessions');
    mocks.cards.set('a', {});
    entryFor('s4');
    fire('onProcessExited', 's4', 0, null, true);
    expect(document.getElementById('grid-viewer-count')?.textContent).toBe('1 session');
  });
});

describe('notifications', () => {
  test('a session that needs the user and is not in sight is marked everywhere, and the header shows the message of the active one', () => {
    app.activeSessionId = 's1';
    fire('onTerminalNotification', 's1', 'Needs permission', 'attention');
    expect(attentionSessions.has('s1')).toBe(true);
    expect(mocks.fns.bumpSessionEvent).toHaveBeenCalledWith('s1');
    expect(document.querySelector('[data-session-id="s1"]')?.classList.contains('needs-attention')).toBe(true);
    expect(mocks.fns.updateProjectStatusDots).toHaveBeenCalledTimes(1);
    const title = document.getElementById('terminal-header-pty-title') as HTMLElement;
    expect(title.textContent).toBe('Needs permission');
    expect(title.style.display).toBe('');
  });

  test('a session in sight is not marked, a completed one goes idle and is unread unless it is in sight, and another kind says nothing', () => {
    mocks.fns.isSessionSeen.mockImplementation(() => true);
    fire('onTerminalNotification', 's1', 'm', 'attention');
    expect(attentionSessions.size).toBe(0);
    fire('onTerminalNotification', 's1', 'm', 'idle');
    expect(mocks.fns.setActivity).toHaveBeenCalledWith('s1', false);
    expect(mocks.fns.markUnread).not.toHaveBeenCalled();
    mocks.fns.isSessionSeen.mockImplementation(() => false);
    fire('onTerminalNotification', 's1', 'm', 'idle');
    expect(mocks.fns.markUnread).toHaveBeenCalledWith('s1');
    mocks.fns.setActivity.mockClear();
    fire('onTerminalNotification', 's1', 'm', 'info');
    expect(mocks.fns.setActivity).not.toHaveBeenCalled();
  });

  test('a page without the header of the title does not stop the notification', () => {
    document.getElementById('terminal-header-pty-title')?.remove();
    app.activeSessionId = 's1';
    expect(() => fire('onTerminalNotification', 's1', 'm', 'attention')).not.toThrow();
  });
});

describe('what a session is doing', () => {
  test('the busy state and the subagents are passed on', () => {
    fire('onCliBusyState', 's1', true);
    expect(mocks.fns.setActivity).toHaveBeenCalledWith('s1', true);
    fire('onCliSubagentState', 's1', false);
    expect(mocks.fns.setSubagentActivity).toHaveBeenCalledWith('s1', false);
  });

  test('the subagents already at work when the window loads are shown, and a main process that cannot say is not an error', async () => {
    sessionStates = () => Promise.resolve([{ sessionId: 'a', subagents: true }, { sessionId: 'b' }]);
    startIpc();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.fns.setSubagentActivity).toHaveBeenCalledWith('a', true);
    expect(mocks.fns.setSubagentActivity).not.toHaveBeenCalledWith('b', true);
    mocks.fns.setSubagentActivity.mockClear();
    sessionStates = () => Promise.resolve(null);
    startIpc();
    sessionStates = () => Promise.reject(new Error('no'));
    startIpc();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.fns.setSubagentActivity).not.toHaveBeenCalled();
  });
});

describe('seen elsewhere', () => {
  test('a window that comes back on screen sees the session it has open; one that goes away or has none open changes nothing else', () => {
    app.activeSessionId = 's1';
    fire('onWindowVisibility', false);
    expect(app.windowOnScreen).toBe(false);
    expect(mocks.fns.clearNotifications).not.toHaveBeenCalled();
    fire('onWindowVisibility', true);
    expect(app.windowOnScreen).toBe(true);
    expect(mocks.fns.clearNotifications).toHaveBeenCalledWith('s1');
    mocks.fns.clearNotifications.mockClear();
    app.activeSessionId = null;
    fire('onWindowVisibility', true);
    expect(mocks.fns.clearNotifications).not.toHaveBeenCalled();
  });

  test('a session a phone opens counts as opened, once; and a phone can mark a session as read or unread', () => {
    fire('onRemoteViewing', ['s1']);
    expect(mocks.fns.clearNotifications).toHaveBeenCalledWith('s1');
    mocks.fns.clearNotifications.mockClear();
    fire('onRemoteViewing', ['s1', 's2']);
    expect(mocks.fns.clearNotifications.mock.calls).toEqual([['s2']]);
    fire('onRemoteMarkRead', 's1', true);
    expect(mocks.fns.clearUnread).toHaveBeenCalledWith('s1');
    fire('onRemoteMarkRead', 's1', false);
    expect(mocks.fns.markUnread).toHaveBeenCalledWith('s1');
  });

  test('the module has no function of its own for the pages', () => {
    expect(globals).toEqual({});
  });
});
