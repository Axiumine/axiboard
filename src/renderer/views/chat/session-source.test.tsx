// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Chat knows of a session (session-source.ts): its CLI and whether it runs from the shell's state, and
// whether it works or waits from the events of the main process; and sendLine / sendEscape (send-line.ts).
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

const { activePtyIds, inWindow, openSessions, attentionSessions, sessionBusyState, sessions } = vi.hoisted(() => ({
  activePtyIds: new Set<string>(),
  inWindow: { project: null as object | null },
  openSessions: new Map<string, { session: Record<string, unknown>; closed: boolean; cwd?: string }>(),
  attentionSessions: new Set<string>(),
  sessionBusyState: new Map<string, boolean>(),
  sessions: new Map<string, Record<string, unknown>>(),
}));
vi.mock('../../app/shell/state', () => ({ openSessions, attentionSessions, sessionBusyState, sessionMap: () => sessions, app: { activePtyIds }, projectWindow: () => inWindow.project }));
vi.mock('../projects/helpers-island', () => ({
  projectHelpers: () => ({ projectForSession: () => ({ project: { root: '/proj', folders: [{ path: '/proj/a' }] } }) }),
}));

import { chatEventHub } from './chat-test-events';
import { sendEscape, sendLine } from './send-line';
import { cliLabel, fileContextOf, useChatSession } from './session-source';
import { must } from '../../../../testing/must';

const hub = chatEventHub();
const { on, emit } = hub;
let sendInput: Mock<(id: string, data: string) => void>;

beforeEach(() => {
  hub.reset();
  sendInput = vi.fn();
  openSessions.clear();
  attentionSessions.clear();
  sessionBusyState.clear();
  sessions.clear();
  Object.assign(window, {
    api: {
      onCliBusyState: on('busy'),
      onTerminalNotification: on('notice'),
      onProcessExited: on('exit'),
      onSessionDetected: on('detected'),
      sendInput,
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('cliLabel', () => {
  test('names the CLI; sessions without one are Claude, a shell is a terminal', () => {
    expect(cliLabel({ runtime: 'codex' })).toBe('Codex');
    expect(cliLabel({ runtime: 'opencode' })).toBe('OpenCode');
    expect(cliLabel({})).toBe('Claude');
    expect(cliLabel({ type: 'terminal' })).toBe('Terminal');
  });
});

describe('useChatSession', () => {
  test('reads the CLI, the folder and whether the terminal runs', () => {
    openSessions.set('s1', { session: { runtime: 'codex', projectPath: '/proj' }, closed: false, cwd: '/proj/work' });
    const { result } = renderHook(() => useChatSession('s1'));
    expect(result.current).toMatchObject({ cli: 'Codex', isShell: false, running: true, cwd: '/proj/work', activity: 'idle' });
    expect(renderHook(() => useChatSession('gone')).result.current).toMatchObject({ cli: 'Claude', running: false });
    expect(fileContextOf('s1')).toEqual({ cwd: '/proj/work', projectRoot: '/proj', folders: ['/proj/a'] });
  });

  test('starts from what the shell knows, then follows the events of this session only', () => {
    openSessions.set('s1', { session: {}, closed: false });
    sessionBusyState.set('s1', true);
    const { result } = renderHook(() => useChatSession('s1'));
    expect(result.current.activity).toBe('busy');
    emit('notice', 's1', 'needs your permission', 'attention');
    expect(result.current.activity).toBe('attention');
    // not working again, not yet answered: it still waits
    emit('busy', 's1', false);
    expect(result.current.activity).toBe('attention');
    emit('busy', 's1', true);
    expect(result.current.activity).toBe('busy');
    emit('busy', 'other', false);
    expect(result.current.activity).toBe('busy');
    emit('busy', 's1', false);
    expect(result.current.activity).toBe('idle');
  });

  test('is idle once the terminal is gone', () => {
    openSessions.set('s1', { session: {}, closed: false });
    attentionSessions.add('s1');
    const { result } = renderHook(() => useChatSession('s1'));
    expect(result.current.activity).toBe('attention');
    must(openSessions.get('s1')).closed = true;
    emit('exit', 's1', 0);
    expect(result.current).toMatchObject({ running: false, activity: 'idle' });
  });
});

describe('send-line', () => {
  test('sendLine types the text and presses Enter 80 ms later', async () => {
    vi.useFakeTimers();
    const done = sendLine('s1', 'go on');
    expect(sendInput.mock.calls).toEqual([['s1', 'go on']]);
    await vi.advanceTimersByTimeAsync(80);
    await done;
    expect(sendInput.mock.calls).toEqual([
      ['s1', 'go on'],
      ['s1', '\r'],
    ]);
  });

  test('sendEscape presses Escape', () => {
    sendEscape('s1');
    expect(sendInput).toHaveBeenCalledWith('s1', '\u001b');
  });
});
