// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session whose turn is over and that waits for something else than the user, as main says it to the window (ipc.ts,
// activity.ts): it has not finished, so it is not unread, until it awaits nothing more and has not gone back to work.
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setApiProxy } from '../../../../testing/apptest-window';
import { must } from '../../../../testing/must';

const mocks = vi.hoisted(() => ({ updateProjectStatusDots: vi.fn(), hideSessionHoverPreview: vi.fn(), pollActiveSessions: vi.fn() }));
vi.mock('../../views/project-page/routing', () => ({ refreshProjectViews: vi.fn() }));
vi.mock('./core', () => ({ setActiveSession: vi.fn() }));
vi.mock('./running', () => ({ pollActiveSessions: mocks.pollActiveSessions }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: vi.fn() }));
vi.mock('./projects', () => ({ loadProjects: vi.fn(() => Promise.resolve()) }));
vi.mock('../../terminal/terminal-manager', () => ({ destroySession: vi.fn(), rekeyTerminalHistory: vi.fn(), wasIntentionalExit: () => false }));
vi.mock('../../terminal/terminal-output', () => ({ receiveTerminalOutput: vi.fn(), moveTerminalOutput: vi.fn() }));
vi.mock('../../views/files/file-panel', () => ({ rekeyFilePanelState: vi.fn() }));
vi.mock('../../views/grid/grid-view', () => ({ gridCards: () => new Map() }));
vi.mock('../../views/projects/helpers-island', () => ({ projectHelpers: () => ({ updateProjectStatusDots: mocks.updateProjectStatusDots, hideSessionHoverPreview: mocks.hideSessionHoverPreview }) }));

import { setSessionAwaiting } from '../../state/session-awaiting';
import * as routing from '../../views/project-page/routing';
import { setActivityPage } from './seams';
import { clearAttention } from './activity';
import { isAwaitingNow, useAwaitingNow } from './awaiting-now';
import { startIpc } from './ipc';
import { app, attentionSessions, responseReadySessions, sessionBusyState, sessionSubagentState } from './state';

type Callback = (...args: unknown[]) => unknown;
const callbacks = new Map<string, Callback>();
let states: unknown[] = [];
const fire = (name: string, ...args: unknown[]): void => {
  act(() => {
    must(callbacks.get(name))(...args);
  });
};

const forSession = (sessionId: string) => ({ since: 1, until: 600_000, for: [{ kind: 'session' as const, sessionId }] });
const ON_B = forSession('b');
const BACKGROUND = { count: 1, since: 1 };
const IDS = ['a', 'a2', 'b'];

beforeEach(() => {
  document.body.innerHTML = '<div class="session-item" data-session-id="a"></div><div class="pane-session" data-session-id="a"></div><div id="terminal-header-pty-title"></div><div id="terminal-header-name"></div>';
  callbacks.clear();
  vi.clearAllMocks();
  states = [];
  setApiProxy((name) => {
    if (name === 'getSessionStates') return () => Promise.resolve(states);
    if (name === 'publishSessionNotices') return () => {};
    return (callback: Callback) => {
      callbacks.set(name, callback);
    };
  });
  setActivityPage({ routing });
  app.activeSessionId = null;
  app.windowOnScreen = true;
  app.remoteViewing = new Set();
  startIpc();
});

afterEach(() => {
  for (const id of IDS) setSessionAwaiting(id, null, null);
  for (const marks of [attentionSessions, responseReadySessions, sessionBusyState, sessionSubagentState]) marks.clear();
});

const isUnread = (): boolean => responseReadySessions.has('a');
const rows = (): boolean[] => [...document.querySelectorAll('[data-session-id="a"]')].map((row) => row.classList.contains('session-awaiting'));

/** A turn of `a` in which it calls wait_for_sessions, which goes on when the turn is over. */
function endsItsTurnAwaiting(): void {
  fire('onCliBusyState', 'a', true);
  fire('onSessionAwaiting', 'a', ON_B, null);
  fire('onCliBusyState', 'a', false);
}

test('a turn that ends with something awaited leaves the session read, whatever its CLI says next', () => {
  endsItsTurnAwaiting();
  expect([isUnread(), isAwaitingNow('a'), rows()]).toEqual([false, true, [true, true]]);
  fire('onTerminalNotification', 'a', 'Claude is waiting for your input', 'idle');
  expect(isUnread()).toBe(false);
  expect(mocks.updateProjectStatusDots).toHaveBeenCalled();
});

test('it is unread once it awaits nothing more and has not gone back to work', () => {
  endsItsTurnAwaiting();
  fire('onSessionAwaiting', 'a', null, null);
  expect([isUnread(), isAwaitingNow('a'), rows()]).toEqual([true, false, [false, false]]);
});

test('the end of an answer to the user leaves it unread, though it goes on awaiting, and so does the end of all', () => {
  endsItsTurnAwaiting();
  const isAnswering = (answering: boolean) => fire('onSessionAwaiting', 'a', { ...ON_B, answering }, null);
  isAnswering(true);
  fire('onCliBusyState', 'a', true);
  fire('onCliBusyState', 'a', false);
  expect([isUnread(), isAwaitingNow('a')]).toEqual([true, true]);
  responseReadySessions.clear();
  // A turn too quick for a busy state is said by the notice alone.
  fire('onTerminalNotification', 'a', 'Claude is waiting for your input', 'idle');
  expect(isUnread()).toBe(true);
  responseReadySessions.clear();
  // The next turn answers nobody.
  fire('onCliBusyState', 'a', true);
  isAnswering(false);
  fire('onCliBusyState', 'a', false);
  expect(isUnread()).toBe(false);
  fire('onSessionAwaiting', 'a', null, null);
  expect(isUnread()).toBe(true);
});

test('one that went back to work, or that the user looks at, is not', () => {
  endsItsTurnAwaiting();
  fire('onCliBusyState', 'a', true);
  fire('onSessionAwaiting', 'a', null, null);
  expect(isUnread()).toBe(false);
  endsItsTurnAwaiting();
  app.activeSessionId = 'a';
  fire('onSessionAwaiting', 'a', null, null);
  expect(isUnread()).toBe(false);
});

test('what runs in the background holds nothing back: the session has finished', () => {
  fire('onCliBusyState', 'a', true);
  fire('onSessionAwaiting', 'a', null, BACKGROUND);
  fire('onCliBusyState', 'a', false);
  expect([isUnread(), rows()]).toEqual([true, [false, false]]);
  responseReadySessions.clear();
  fire('onSessionAwaiting', 'a', null, null);
  expect(isUnread()).toBe(false);
});

test('a process that ends takes it away, and that is no turn that ended', () => {
  endsItsTurnAwaiting();
  fire('onProcessExited', 'a', 1, null, false);
  // Main says it too, after the end.
  fire('onSessionAwaiting', 'a', null, null);
  expect([isUnread(), rows()]).toEqual([false, [false, false]]);
});

test('it moves with a detection and a fork', () => {
  endsItsTurnAwaiting();
  fire('onSessionDetected', 'a', 'a2');
  fire('onSessionAwaiting', 'a', null, null);
  expect([isAwaitingNow('a'), isAwaitingNow('a2'), isUnread()]).toEqual([false, true, false]);
  fire('onSessionForked', 'unknown', 'b');
  expect(isAwaitingNow('b')).toBe(false);
});

test('a window that loads finds what is awaited, unless an event said something newer', async () => {
  const newer = forSession('c');
  states = [{ sessionId: 'a', awaiting: ON_B }, { sessionId: 'a2', background: BACKGROUND }, { sessionId: 'b', awaiting: ON_B }, { sessionId: 'none' }];
  startIpc();
  fire('onSessionAwaiting', 'b', newer, null);
  await act(async () => {});
  const known = (id: string) => renderHook(() => useAwaitingNow(id)).result.current;
  expect([known('a'), known('a2'), known('b'), known('none')]).toEqual([{ awaiting: ON_B, background: null }, { awaiting: null, background: BACKGROUND }, { awaiting: newer, background: null }, undefined]);
  expect(rows()).toEqual([true, true]);
});

test('work, a subagent at work and a question hide it, and the marks are told of each', () => {
  const { result } = renderHook(() => useAwaitingNow(() => 'a'));
  const isShown = (): boolean => !!result.current?.awaiting;
  endsItsTurnAwaiting();
  expect(isShown()).toBe(true);
  fire('onCliSubagentState', 'a', true);
  expect([isShown(), isAwaitingNow('a')]).toEqual([false, false]);
  fire('onCliSubagentState', 'a', false);
  expect(isShown()).toBe(true);
  fire('onTerminalNotification', 'a', 'Needs permission', 'attention');
  expect([isShown(), isAwaitingNow('a')]).toEqual([false, false]);
  act(() => {
    clearAttention('a');
  });
  expect(isShown()).toBe(true);
  fire('onCliBusyState', 'a', true);
  expect(isShown()).toBe(false);
});
