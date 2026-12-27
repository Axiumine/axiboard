// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running sessions with no terminal in the main window: each gets a hidden terminal that main reattaches (and never starts),
// the ones that are archived, unknown or already open are left alone, and a project window or a session window does nothing.
// Collaborators are doubles; state is the real one.
import type { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { terminalEntry } from '../../../../testing/apptest-entry';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { callsOf } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const doubles = vi.hoisted(() => ({
  createTerminalEntry: vi.fn(),
  destroySession: vi.fn(),
  setSessionMcpActive: vi.fn(),
  endTerminalReplay: vi.fn(),
  shadowSessionsInWindows: vi.fn((sessions: unknown[]) => Promise.resolve(sessions)),
}));

vi.mock('../../terminal/terminal-manager', () => ({ createTerminalEntry: doubles.createTerminalEntry, destroySession: doubles.destroySession }));
vi.mock('../../views/files/file-panel', () => ({ setSessionMcpActive: doubles.setSessionMcpActive }));
vi.mock('../../views/session-window/host', () => ({ shadowSessionsInWindows: doubles.shadowSessionsInWindows }));
vi.mock('../../views/session-window/session-window', () => ({ endTerminalReplay: doubles.endTerminalReplay }));

import { attachRunningSessions } from './attach-running';
import { app, ideLostSessions, openSessions, sessionMap, setProjectWindowInfo, setSessionWindowInfo } from './state';
import type { AppSession } from './state';

const api = { openTerminal: vi.fn() };
const session = (sessionId: string, extra: Record<string, unknown> = {}): AppSession => ({ sessionId, projectPath: '/p', ...extra });
const known = (...sessions: AppSession[]): void => {
  for (const s of sessions) sessionMap().set(s.sessionId, s);
};

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  doubles.shadowSessionsInWindows.mockImplementation((sessions: unknown[]) => Promise.resolve(sessions));
  api.openTerminal.mockReset();
  api.openTerminal.mockResolvedValue({ ok: true, reattached: true });
  // The entry createTerminalEntry makes is in openSessions, as the real one puts it.
  doubles.createTerminalEntry.mockImplementation((s: AppSession) => {
    const entry = terminalEntry({ session: s, terminal: partly<Terminal>({ write: vi.fn() }) });
    openSessions.set(s.sessionId, entry);
    return entry;
  });
  doubles.destroySession.mockImplementation((id: string) => {
    openSessions.delete(id);
  });
  setApi(api);
  app.activePtyIds = new Set();
});

afterEach(() => {
  openSessions.clear();
  sessionMap().clear();
  ideLostSessions.clear();
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  vi.restoreAllMocks();
  dropApi();
});

describe('attachRunningSessions', () => {
  it('asks main to reattach each running session that has no terminal, and says nothing else of them', async () => {
    known(session('a'), session('b', { type: 'terminal' }));
    app.activePtyIds = new Set(['a', 'b']);
    await attachRunningSessions();
    expect(callsOf(api.openTerminal)).toEqual([
      ['a', '/p', false, { reattachOnly: true }],
      ['b', '/p', false, { reattachOnly: true, type: 'terminal' }],
    ]);
    expect(doubles.endTerminalReplay).toHaveBeenCalledTimes(2);
    expect(callsOf(doubles.setSessionMcpActive)).toEqual([
      ['a', false],
      ['b', false],
    ]);
    expect(doubles.destroySession).not.toHaveBeenCalled();
    expect([...openSessions.keys()]).toEqual(['a', 'b']);
  });

  it('takes the ids it is given instead of the running ones, and marks the IDE of a session that lost it', async () => {
    known(session('a'), session('b'));
    api.openTerminal.mockResolvedValueOnce({ ok: true, mcpActive: true, ideLost: true }).mockResolvedValueOnce({ ok: true, ideLost: false });
    ideLostSessions.add('b');
    await attachRunningSessions(['a', 'b']);
    expect(callsOf(doubles.setSessionMcpActive)).toEqual([
      ['a', true],
      ['b', false],
    ]);
    expect(ideLostSessions.has('a')).toBe(true);
    expect(ideLostSessions.has('b')).toBe(false);
  });

  it('leaves alone a session that is open, archived or not known, and an id it is asking for already', async () => {
    known(session('open'), session('gone', { archived: 1 }), session('slow'));
    openSessions.set('open', terminalEntry());
    let answer: (value: unknown) => void = () => {};
    api.openTerminal.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const first = attachRunningSessions(['open', 'gone', 'unknown', 'slow']);
    await attachRunningSessions(['slow']);
    expect(api.openTerminal).toHaveBeenCalledTimes(1);
    answer({ ok: true });
    await first;
    await attachRunningSessions(['slow']);
    expect(api.openTerminal).toHaveBeenCalledTimes(1);
  });

  it('asks again for a session once the last ask is over, when it still has no terminal', async () => {
    known(session('a'));
    api.openTerminal.mockResolvedValue({ ok: false, error: 'not running' });
    await attachRunningSessions(['a']);
    await attachRunningSessions(['a']);
    expect(api.openTerminal).toHaveBeenCalledTimes(2);
  });

  it('takes the terminal of a session away when it is not running any more, without forgetting it or its history', async () => {
    known(session('a'));
    api.openTerminal.mockResolvedValue({ ok: false, error: 'not running' });
    await attachRunningSessions(['a']);
    expect(doubles.destroySession).toHaveBeenCalledWith('a', { forgetPersisted: false, preserveHistory: true });
    expect(doubles.setSessionMcpActive).not.toHaveBeenCalled();
  });

  it('says nothing of a terminal that was taken away while main answered', async () => {
    known(session('a'));
    api.openTerminal.mockImplementation(() => {
      openSessions.delete('a');
      return Promise.resolve({ ok: false });
    });
    await attachRunningSessions(['a']);
    expect(doubles.destroySession).not.toHaveBeenCalled();
    expect(doubles.setSessionMcpActive).not.toHaveBeenCalled();
  });

  it('reports a session that cannot be attached and goes on with the others', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    known(session('a'), session('b'));
    doubles.createTerminalEntry.mockImplementationOnce(() => {
      throw new Error('no xterm');
    });
    await attachRunningSessions(['a', 'b']);
    expect(consoleError).toHaveBeenCalledWith('[page] step (attach running session a)', expect.objectContaining({ message: 'no xterm' }));
    expect(api.openTerminal).toHaveBeenCalledTimes(1);
  });

  it('answers a start that throws as one that failed: the terminal is taken away', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    known(session('a'));
    api.openTerminal.mockRejectedValue(new Error('ipc'));
    await attachRunningSessions(['a']);
    expect(doubles.destroySession).toHaveBeenCalledWith('a', { forgetPersisted: false, preserveHistory: true });
  });

  it('attaches a few at a time', async () => {
    const ids = Array.from({ length: 13 }, (_, i) => `s${i}`);
    known(...ids.map((id) => session(id)));
    const answers: Array<(value: unknown) => void> = [];
    api.openTerminal.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    );
    const done = attachRunningSessions(ids);
    await vi.waitFor(() => expect(answers).toHaveLength(6));
    expect(api.openTerminal).toHaveBeenCalledTimes(6);
    answers.splice(0).forEach((answer) => answer({ ok: true }));
    await vi.waitFor(() => expect(answers).toHaveLength(6));
    answers.splice(0).forEach((answer) => answer({ ok: true }));
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers[0]?.({ ok: true });
    await done;
    expect(api.openTerminal).toHaveBeenCalledTimes(13);
  });

  it('leaves a session whose terminal was made while it waited its turn', async () => {
    const ids = Array.from({ length: 7 }, (_, i) => `s${i}`);
    known(...ids.map((id) => session(id)));
    const answers: Array<(value: unknown) => void> = [];
    api.openTerminal.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    );
    const done = attachRunningSessions(ids);
    await vi.waitFor(() => expect(answers).toHaveLength(6));
    openSessions.set('s6', terminalEntry());
    answers.splice(0).forEach((answer) => answer({ ok: true }));
    await done;
    expect(api.openTerminal).toHaveBeenCalledTimes(6);
    expect(doubles.createTerminalEntry).toHaveBeenCalledTimes(6);
  });

  it('does not reattach a session that is in a window of its own, and asks about it again the next time', async () => {
    known(session('a'), session('b'));
    doubles.shadowSessionsInWindows.mockImplementation((sessions: unknown[]) => Promise.resolve(sessions.slice(1)));
    await attachRunningSessions(['a', 'b']);
    expect(callsOf(api.openTerminal).map(([id]) => id)).toEqual(['b']);
    await attachRunningSessions(['a']);
    expect(doubles.shadowSessionsInWindows).toHaveBeenLastCalledWith([expect.objectContaining({ sessionId: 'a' })]);
  });

  it('does nothing in a project window or a session window', async () => {
    known(session('a'));
    setProjectWindowInfo({ projectId: 'p1' });
    await attachRunningSessions(['a']);
    setProjectWindowInfo(null);
    setSessionWindowInfo({ sessionId: 'a' });
    await attachRunningSessions(['a']);
    expect(api.openTerminal).not.toHaveBeenCalled();
  });
});
