// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Chat knows of a session (session-source.ts), the corners the first test leaves: a CLI without a label, a
// session only the shell's map knows, the project lookup failing, the session in focus changing, and every kind of
// notification.
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { activePtyIds, inWindow, openSessions, attentionSessions, sessionBusyState, sessions, projectForSession } = vi.hoisted(() => ({
  activePtyIds: new Set<string>(),
  inWindow: { project: null as object | null },
  openSessions: new Map<string, { session: Record<string, unknown>; closed: boolean; cwd?: string }>(),
  attentionSessions: new Set<string>(),
  sessionBusyState: new Map<string, boolean>(),
  sessions: new Map<string, Record<string, unknown>>(),
  projectForSession: vi.fn(),
}));
vi.mock('../../app/shell/state', () => ({ openSessions, attentionSessions, sessionBusyState, sessionMap: () => sessions, app: { activePtyIds }, projectWindow: () => inWindow.project }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ projectForSession }) }));

import { must } from '../../../../testing/page-doubles/cov12-dom';
import { chatEventHub } from './chat-test-events';
import { cliLabel, fileContextOf, readSessionInfo, useChatSession } from './session-source';

const hub = chatEventHub();
const { on, emit } = hub;

beforeEach(() => {
  hub.reset();
  openSessions.clear();
  attentionSessions.clear();
  sessionBusyState.clear();
  sessions.clear();
  projectForSession.mockReset();
  Object.assign(window, {
    api: {
      onCliBusyState: on('busy'),
      onTerminalNotification: on('notice'),
      onProcessExited: on('exit'),
      onSessionDetected: on('detected'),
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

type Focus = { id: string | null };

describe('cliLabel', () => {
  test('an unknown CLI is named with its first letter in capitals; no session is Claude', () => {
    expect(cliLabel({ runtime: 'aider' })).toBe('Aider');
    expect(cliLabel(null)).toBe('Claude');
    expect(cliLabel(undefined)).toBe('Claude');
  });
});

describe('readSessionInfo and fileContextOf', () => {
  test('a session only the shell map knows is read from there; its project path is the folder', () => {
    sessions.set('m1', { runtime: 'codex', projectPath: '/proj' });
    expect(readSessionInfo('m1')).toEqual({ cli: 'Codex', isShell: false, running: false, cwd: '/proj' });
  });

  test('an open terminal that has a session of its own and a closed one', () => {
    openSessions.set('o1', { session: { type: 'terminal' }, closed: true });
    expect(readSessionInfo('o1')).toEqual({ cli: 'Terminal', isShell: true, running: false, cwd: undefined });
  });

  test("in a project's own window, which has no terminals, what the main process runs is running", () => {
    activePtyIds.add('r1');
    expect(readSessionInfo('r1').running).toBe(false);
    inWindow.project = { projectId: 'p1' };
    expect([readSessionInfo('r1').running, readSessionInfo('r2').running]).toEqual([true, false]);
    inWindow.project = null;
    activePtyIds.clear();
  });

  test('a session nobody knows has no folder', () => {
    expect(readSessionInfo('none')).toEqual({ cli: 'Claude', isShell: false, running: false, cwd: undefined });
  });

  test('the file context takes the project of the session; a failing lookup or no project leaves it empty', () => {
    sessions.set('m1', { projectPath: '/proj' });
    projectForSession.mockReturnValueOnce({ project: { root: '/proj', folders: [{ path: '/a' }, { path: '/b' }] } });
    expect(fileContextOf('m1')).toEqual({ cwd: '/proj', projectRoot: '/proj', folders: ['/a', '/b'] });
    projectForSession.mockImplementationOnce(() => {
      throw new Error('no helpers yet');
    });
    expect(fileContextOf('m1')).toEqual({ cwd: '/proj', projectRoot: null, folders: [] });
    projectForSession.mockReturnValueOnce(null);
    expect(fileContextOf('m1')).toEqual({ cwd: '/proj', projectRoot: null, folders: [] });
    projectForSession.mockReturnValueOnce({ project: {} });
    expect(fileContextOf('nobody')).toEqual({ cwd: undefined, projectRoot: null, folders: [] });
  });
});

describe('useChatSession', () => {
  test('no session in focus: Claude, not running, idle', () => {
    const { result } = renderHook(() => useChatSession(null));
    expect(result.current).toEqual({ cli: 'Claude', isShell: false, running: false, cwd: undefined, activity: 'idle' });
  });

  test('the session in focus changes: the activity is read again for the new one, or idle for none', () => {
    openSessions.set('a', { session: {}, closed: false });
    openSessions.set('b', { session: {}, closed: false });
    attentionSessions.add('b');
    const first: Focus = { id: 'a' };
    const { result, rerender } = renderHook(({ id }: Focus) => useChatSession(id), { initialProps: first });
    expect(result.current.activity).toBe('idle');
    rerender({ id: 'b' });
    expect(result.current.activity).toBe('attention');
    rerender({ id: null });
    expect(result.current.activity).toBe('idle');
    rerender({ id: null });
    expect(result.current.activity).toBe('idle');
  });

  test('notifications: "idle" ends the wait, other kinds and other sessions change nothing', () => {
    openSessions.set('s1', { session: {}, closed: false });
    const { result } = renderHook(() => useChatSession('s1'));
    emit('notice', 's1', 'msg', 'attention');
    expect(result.current.activity).toBe('attention');
    emit('notice', 's1', 'msg', 'other');
    expect(result.current.activity).toBe('attention');
    emit('notice', 'elsewhere', 'msg', 'idle');
    expect(result.current.activity).toBe('attention');
    emit('notice', 's1', 'msg', 'idle');
    expect(result.current.activity).toBe('idle');
  });

  test('a question that was answered or dropped leaves what the session does', () => {
    openSessions.set('s1', { session: {}, closed: false });
    const { result } = renderHook(() => useChatSession('s1'));
    emit('notice', 's1', 'Red or blue?', 'attention');
    emit('notice', 's1', '', 'answered');
    expect(result.current.activity).toBe('idle');
    sessionBusyState.set('s1', true);
    emit('notice', 's1', 'Red or blue?', 'attention');
    emit('notice', 's1', '', 'answered');
    expect(result.current.activity).toBe('busy');
  });

  test('an exit of another session is ignored; this one goes idle and the terminal is not running', () => {
    openSessions.set('s1', { session: {}, closed: false });
    sessionBusyState.set('s1', true);
    const { result } = renderHook(() => useChatSession('s1'));
    emit('exit', 'other', 1);
    expect(result.current.activity).toBe('busy');
    emit('exit', 's1', 0);
    expect(result.current.activity).toBe('idle');
  });

  test('a session detected later, and the slow beat, draw the info again', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChatSession('late'));
    expect(result.current.running).toBe(false);
    openSessions.set('late', { session: { runtime: 'opencode' }, closed: false, cwd: '/w' });
    emit('detected');
    expect(result.current).toMatchObject({ cli: 'OpenCode', running: true, cwd: '/w' });
    must(openSessions.get('late')).closed = true;
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.running).toBe(false);
  });
});
