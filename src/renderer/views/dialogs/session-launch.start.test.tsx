// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start of a raw terminal that does not go well: one that throws, a second call while the first is awaited, and a
// terminal taken away before main answered. The collaborators are doubles; the shell's state is the real one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const doubles = vi.hoisted(() => ({
  createTerminalEntry: vi.fn(),
  persistTerminalSession: vi.fn(),
  showSession: vi.fn(),
  refreshSidebar: vi.fn(),
  endTerminalReplay: vi.fn(),
  pollActiveSessions: vi.fn(),
}));

vi.mock('../../terminal/terminal-manager', () => ({
  createTerminalEntry: doubles.createTerminalEntry,
  persistTerminalSession: doubles.persistTerminalSession,
  showSession: doubles.showSession,
}));
vi.mock('../session-window/session-window', () => ({ endTerminalReplay: doubles.endTerminalReplay }));
vi.mock('../../app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../../app/shell/running', () => ({ pollActiveSessions: doubles.pollActiveSessions }));
vi.mock('../../app/shell/sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ injectPendingIntoTree: vi.fn() }) }));

import { launchTerminalSession, openRawTerminalSession } from './session-launch';
import { app, openSessions, pendingSessions, sessionMap } from '../../app/shell/state';
import { unchecked } from '../../../../testing/stand-in';
import { keepOpen } from '../../../../testing/open-session-fake';
import { callsOf } from '../../../../testing/must';
import * as sessionWindow from '../session-window/session-window';
import { setReplayHooks } from '../../terminal/replay-hooks';

setReplayHooks(sessionWindow);

const api = { openTerminal: vi.fn(), stopSession: vi.fn() };
const session = { sessionId: 't1', projectPath: '/work', type: 'terminal' };

interface EntryDouble {
  terminal: { write: ReturnType<typeof vi.fn> };
  closed: boolean;
}
const entryOf = (id: string) => unchecked<EntryDouble>(openSessions.get(id));

/** An answer of main that comes when the test says. */
function pending() {
  let answer!: (value: unknown) => void;
  let fail!: (error: unknown) => void;
  api.openTerminal.mockReturnValue(
    new Promise((resolve, reject) => {
      answer = resolve;
      fail = reject;
    }),
  );
  return { answer, fail };
}

/** What closing the terminal's row does (running.ts dismissSession): the terminal and the session go. */
function dismiss(id: string): void {
  openSessions.delete(id);
  sessionMap().delete(id);
}

const consoleError = vi.fn();

beforeEach(() => {
  for (const fn of [...Object.values(doubles), ...Object.values(api)]) fn.mockReset();
  // As the real one does: the entry is the session's from the moment it is made.
  doubles.createTerminalEntry.mockImplementation((made: { sessionId: string }) => {
    const entry = { terminal: { write: vi.fn() }, closed: false };
    keepOpen(made.sessionId, entry);
    return entry;
  });
  api.stopSession.mockResolvedValue({ ok: true });
  Reflect.set(window, 'api', api);
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  sessionMap().set(session.sessionId, session);
  consoleError.mockReset();
  vi.spyOn(console, 'error').mockImplementation(consoleError);
});

afterEach(() => {
  vi.restoreAllMocks();
  openSessions.clear();
  pendingSessions.clear();
  sessionMap().clear();
  Reflect.deleteProperty(window, 'api');
});

describe('a raw terminal whose start throws', () => {
  it('says why, is closed, and is started again by the next call', async () => {
    api.openTerminal.mockRejectedValueOnce(new Error('no pty')).mockResolvedValue({ ok: true });
    await expect(openRawTerminalSession(session)).resolves.toEqual({ ok: false, error: 'no pty' });
    const entry = entryOf('t1');
    expect(entry.terminal.write).toHaveBeenCalledWith('\r\nError: no pty\r\n');
    expect(entry.closed).toBe(true);
    expect(doubles.endTerminalReplay).toHaveBeenCalledWith(entry, { ok: false, error: 'no pty' });
    expect(doubles.persistTerminalSession).not.toHaveBeenCalled();
    expect(doubles.showSession).toHaveBeenCalledWith('t1');
    expect(consoleError).toHaveBeenCalledTimes(1);

    await expect(openRawTerminalSession(session)).resolves.toEqual({ ok: true });
    expect(api.openTerminal).toHaveBeenCalledTimes(2);
    expect(entry.closed).toBe(false);
    expect(doubles.showSession).toHaveBeenCalledWith('t1');
  });

  it('gives no session id to the one who launched it, and the running sessions are still asked for', async () => {
    api.openTerminal.mockRejectedValue(new Error('no pty'));
    await expect(launchTerminalSession({ projectPath: '/work' })).resolves.toBeUndefined();
    expect([...openSessions.keys()].map((id) => entryOf(id).closed)).toEqual([true]);
    expect(doubles.pollActiveSessions).toHaveBeenCalledTimes(1);
  });
});

describe('a terminal of a CLI the user added', () => {
  it('has the name of the CLI on its row, and is started by its id', async () => {
    api.openTerminal.mockResolvedValue({ ok: true });
    const otherCli = { id: 'mine', name: 'Mine' };
    const id = await launchTerminalSession({ projectPath: '/work', projectId: 'p1', otherCli });
    expect(api.openTerminal).toHaveBeenCalledWith(id, '/work', true, { type: 'terminal', projectId: 'p1', trackId: null, otherCliId: 'mine' });
    expect(pendingSessions.get(id ?? '')?.session).toMatchObject({ type: 'terminal', summary: 'Mine', otherCli });
  });

  it('a shell has no such field', async () => {
    api.openTerminal.mockResolvedValue({ ok: true });
    const id = await launchTerminalSession({ projectPath: '/work' });
    expect(pendingSessions.get(id ?? '')?.session).toMatchObject({ summary: 'Terminal' });
    expect(pendingSessions.get(id ?? '')?.session).not.toHaveProperty('otherCli');
  });
});

describe('a raw terminal whose start fails', () => {
  it('is shown to the one who asked for it, with the reason in it', async () => {
    api.openTerminal.mockResolvedValue({ ok: false, error: 'no shell' });
    await openRawTerminalSession(session);
    expect(entryOf('t1').terminal.write).toHaveBeenCalledWith('\r\nError: no shell\r\n');
    expect(callsOf(doubles.showSession)).toEqual([['t1']]);
  });

  it('stays off the screen when it was asked not to be shown, as at a restore', async () => {
    api.openTerminal.mockResolvedValue({ ok: false, error: 'no shell' });
    await openRawTerminalSession(session, { show: false });
    expect(doubles.showSession).not.toHaveBeenCalled();
  });

  it('has its row drawn again, when it is a pending one', async () => {
    api.openTerminal.mockResolvedValue({ ok: false, error: 'no shell' });
    await openRawTerminalSession(session, { show: false });
    expect(doubles.refreshSidebar).not.toHaveBeenCalled();
    pendingSessions.set('t1', { session, projectPath: '/work' });
    await openRawTerminalSession(session, { show: false });
    expect(doubles.refreshSidebar).toHaveBeenCalledTimes(1);
  });

  it('is shown once when one of two calls asked for it', async () => {
    const main = pending();
    const first = openRawTerminalSession(session, { show: false });
    const second = openRawTerminalSession(session);
    main.answer({ ok: false, error: 'no shell' });
    await Promise.all([first, second]);
    expect(callsOf(doubles.showSession)).toEqual([['t1']]);
  });
});

describe('a second call while the start is awaited', () => {
  it('waits for the same start, and shows the terminal when one of the two asked to', async () => {
    const main = pending();
    const first = openRawTerminalSession(session, { show: false });
    const second = openRawTerminalSession(session);
    main.answer({ ok: true });
    await expect(first).resolves.toEqual({ ok: true });
    await expect(second).resolves.toEqual({ ok: true });
    expect(doubles.createTerminalEntry).toHaveBeenCalledTimes(1);
    expect(api.openTerminal).toHaveBeenCalledTimes(1);
    expect(doubles.persistTerminalSession).toHaveBeenCalledTimes(1);
    expect(callsOf(doubles.showSession)).toEqual([['t1']]);
  });

  it('of a failed terminal started again, finds it live, so that a click shows it rather than start it twice', async () => {
    api.openTerminal.mockResolvedValueOnce({ ok: false, error: 'no shell' });
    await openRawTerminalSession(session);
    const main = pending();
    const again = openRawTerminalSession(session);
    expect(entryOf('t1').closed).toBe(false);
    main.answer({ ok: true });
    await again;
  });
});

describe('a terminal closed by the user while its start is awaited', () => {
  it('is not saved nor shown, and the shell that came up for it is stopped', async () => {
    const main = pending();
    const start = openRawTerminalSession(session);
    dismiss('t1');
    main.answer({ ok: true });
    await expect(start).resolves.toMatchObject({ ok: false, error: 'The terminal was closed while it started.' });
    expect(api.stopSession).toHaveBeenCalledWith('t1');
    expect(doubles.persistTerminalSession).not.toHaveBeenCalled();
    expect(doubles.showSession).not.toHaveBeenCalled();
  });

  it('has nothing written in it and nothing to stop when its start failed', async () => {
    const main = pending();
    const start = openRawTerminalSession(session);
    const entry = entryOf('t1');
    dismiss('t1');
    main.fail(new Error('no pty'));
    await expect(start).resolves.toMatchObject({ ok: false, error: 'no pty' });
    expect(entry.terminal.write).not.toHaveBeenCalled();
    expect(api.stopSession).not.toHaveBeenCalled();
    expect(doubles.showSession).not.toHaveBeenCalled();
  });

  it('that only left this window keeps its shell', async () => {
    const main = pending();
    const start = openRawTerminalSession(session);
    openSessions.delete('t1');
    main.answer({ ok: true });
    await expect(start).resolves.toMatchObject({ ok: false });
    expect(api.stopSession).not.toHaveBeenCalled();
    expect(doubles.persistTerminalSession).not.toHaveBeenCalled();
    expect(doubles.showSession).not.toHaveBeenCalled();
  });

  it('reports a stop that fails', async () => {
    api.stopSession.mockRejectedValue(new Error('gone'));
    const main = pending();
    const start = openRawTerminalSession(session);
    dismiss('t1');
    main.answer({ ok: true });
    await start;
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalledWith('[page] step (stop the closed terminal)', expect.any(Error)));
  });
});
