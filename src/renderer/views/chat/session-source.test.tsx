// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Chat knows of a session (session-source.ts): its CLI and whether it runs from the shell's state, and
// whether it works or waits from the events of the main process; and sendLine / sendEscape (send-line.ts).
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { openSessions, attentionSessions, sessionBusyState, sessions } = vi.hoisted(() => ({
  openSessions: new Map<string, { session: Record<string, unknown>; closed: boolean; cwd?: string }>(),
  attentionSessions: new Set<string>(),
  sessionBusyState: new Map<string, boolean>(),
  sessions: new Map<string, Record<string, unknown>>(),
}));
vi.mock('../../app/shell/state', () => ({ openSessions, attentionSessions, sessionBusyState, sessionMap: () => sessions }));
vi.mock('../projects/helpers-island', () => ({
  projectHelpers: () => ({ projectForSession: () => ({ project: { root: '/proj', folders: [{ path: '/proj/a' }] } }) }),
}));

import { sendEscape, sendLine } from './send-line';
import { cliLabel, fileContextOf, useChatSession } from './session-source';

type Listener = (...args: unknown[]) => void;
let listeners: Record<string, Listener[]>;
const on = (name: string) => vi.fn((callback: Listener) => {
  (listeners[name] ||= []).push(callback);
  return () => { listeners[name] = (listeners[name] || []).filter((l) => l !== callback); };
});
const emit = (name: string, ...args: unknown[]) => act(() => { for (const l of listeners[name] || []) l(...args); });

beforeEach(() => {
  listeners = {};
  openSessions.clear(); attentionSessions.clear(); sessionBusyState.clear(); sessions.clear();
  (window as unknown as { api: unknown }).api = {
    onCliBusyState: on('busy'), onTerminalNotification: on('notice'), onProcessExited: on('exit'), onSessionDetected: on('detected'),
    sendInput: vi.fn(),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as unknown as { api?: unknown }).api;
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
    openSessions.get('s1')!.closed = true;
    emit('exit', 's1', 0);
    expect(result.current).toMatchObject({ running: false, activity: 'idle' });
  });
});

describe('send-line', () => {
  test('sendLine types the text and presses Enter 80 ms later', async () => {
    vi.useFakeTimers();
    const api = (window as unknown as { api: { sendInput: ReturnType<typeof vi.fn> } }).api;
    const done = sendLine('s1', 'go on');
    expect(api.sendInput.mock.calls).toEqual([['s1', 'go on']]);
    await vi.advanceTimersByTimeAsync(80);
    await done;
    expect(api.sendInput.mock.calls).toEqual([['s1', 'go on'], ['s1', '\r']]);
  });

  test('sendEscape presses Escape', () => {
    sendEscape('s1');
    expect((window as unknown as { api: { sendInput: ReturnType<typeof vi.fn> } }).api.sendInput).toHaveBeenCalledWith('s1', '\u001b');
  });
});
