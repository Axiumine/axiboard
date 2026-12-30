// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A start another window asked the main window for, and the main window could not do (session-launch.ts): the window that
// asked hears why at once. Its row of a terminal stops being drawn as running, and the reason is shown where the user looks.
// The collaborators are doubles; the shell's state and the sidebar's model are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const doubles = vi.hoisted(() => ({
  refreshSidebar: vi.fn(),
  alertOnTarget: vi.fn(),
  injectPendingIntoTree: vi.fn(),
  relayedStartFailed: vi.fn(),
}));

vi.mock('../../terminal/terminal-manager', () => ({ createTerminalEntry: vi.fn(), persistTerminalSession: vi.fn(), showSession: vi.fn() }));
vi.mock('../session-window/session-window', () => ({ endTerminalReplay: vi.fn() }));
vi.mock('../../app/shell/open-session', () => ({ launchNewSession: vi.fn() }));
vi.mock('../../app/shell/running', () => ({ pollActiveSessions: vi.fn() }));
vi.mock('../../app/shell/sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: doubles.alertOnTarget }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ injectPendingIntoTree: doubles.injectPendingIntoTree }) }));

import { launchCalls, launchTerminalSession, startFailedElsewhere, tellStartFailed, tellTerminalFailed } from './session-launch';
import { app, pendingSessions, sessionMap } from '../../app/shell/state';
import { isSessionRunning } from '../sidebar/sessions/model';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { callsOf } from '../../../../testing/must';
import { wireTerminal } from '../../app/wire/terminal';

wireTerminal();

const session = { sessionId: 't1', projectPath: '/work', type: 'terminal' };

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  doubles.relayedStartFailed.mockResolvedValue(true);
  Reflect.set(window, 'api', { relayedStartFailed: doubles.relayedStartFailed });
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  app.activePtyIds = new Set<string>();
});

afterEach(() => {
  vi.restoreAllMocks();
  pendingSessions.clear();
  sessionMap().clear();
  Reflect.deleteProperty(window, 'api');
});

describe('a terminal a project window started in the main window, which could not start it', () => {
  it('is drawn as running until the window hears why, and then as not running, with the reason shown', async () => {
    // What the project window has: its own pending row, and the start relayed to the main window answers true as soon as it is sent.
    const relay = vi.spyOn(launchCalls, 'openRawTerminalSession').mockResolvedValue(unchecked(true));
    await expect(launchTerminalSession({ projectPath: '/work', projectId: 'p1' })).resolves.toBeUndefined();
    const id = must([...pendingSessions.keys()][0]);
    expect(relay).toHaveBeenCalledTimes(1);
    expect(isSessionRunning(id)).toBe(true);

    doubles.refreshSidebar.mockClear();
    startFailedElsewhere(id, 'no shell');
    expect(isSessionRunning(id)).toBe(false);
    expect(doubles.refreshSidebar).toHaveBeenCalledTimes(1);
    expect(doubles.alertOnTarget).toHaveBeenCalledWith('no shell');
    // The row stays, to be opened again (the main window starts it again); only its running dot and Stop button go.
    expect(pendingSessions.has(id)).toBe(true);
  });

  it('stops being drawn as running with no alert of its own when the main window came forward showing the failure', async () => {
    const relay = vi.spyOn(launchCalls, 'openRawTerminalSession').mockResolvedValue(unchecked(true));
    await launchTerminalSession({ projectPath: '/work', projectId: 'p1' });
    const id = must([...pendingSessions.keys()][0]);
    // What the main window tells that window for a terminal it showed (init.ts runForProjectWindow): no reason.
    doubles.relayedStartFailed.mockImplementation((_window: unknown, startId: string | null, error: string) => {
      startFailedElsewhere(startId, error);
      return Promise.resolve(true);
    });
    tellTerminalFailed(7, { sessionId: id }, { ok: false, error: 'no shell' }, true);
    expect(relay).toHaveBeenCalledWith(expect.objectContaining({ sessionId: id }), { show: true });
    expect(isSessionRunning(id)).toBe(false);
    expect(doubles.alertOnTarget).not.toHaveBeenCalled();
  });
});

describe('startFailedElsewhere', () => {
  it('marks the pending row of the terminal as ended, draws the sidebar again, and shows the reason', () => {
    pendingSessions.set('t1', { session, projectPath: '/work' });
    startFailedElsewhere('t1', 'no shell');
    expect(pendingSessions.get('t1')).toMatchObject({ exited: true });
    expect(doubles.refreshSidebar).toHaveBeenCalledTimes(1);
    expect(doubles.alertOnTarget).toHaveBeenCalledWith('no shell');
  });

  it('shows the reason and draws nothing when there is no such row, or the start made none', () => {
    startFailedElsewhere('unknown', 'no shell');
    startFailedElsewhere(null, 'claude not found');
    expect(doubles.refreshSidebar).not.toHaveBeenCalled();
    expect(callsOf(doubles.alertOnTarget)).toEqual([['no shell'], ['claude not found']]);
  });

  it('stops the row and shows no alert when the main window shows the reason itself (no reason is given)', () => {
    pendingSessions.set('t1', { session, projectPath: '/work' });
    startFailedElsewhere('t1', '');
    expect(pendingSessions.get('t1')).toMatchObject({ exited: true });
    expect(doubles.refreshSidebar).toHaveBeenCalledTimes(1);
    expect(doubles.alertOnTarget).not.toHaveBeenCalled();
  });
});

describe('tellStartFailed', () => {
  it('hands main the window, the session (or none) and the reason', () => {
    tellStartFailed(7, 't1', 'no shell');
    tellStartFailed(7, null, 'claude not found');
    expect(callsOf(doubles.relayedStartFailed)).toEqual([
      [7, 't1', 'no shell'],
      [7, null, 'claude not found'],
    ]);
  });

  it('reports a window main could not reach, and goes on', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    doubles.relayedStartFailed.mockRejectedValue(new Error('gone'));
    expect(() => tellStartFailed(7, 't1', 'no shell')).not.toThrow();
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalledWith('[page] step (tell a window that its start failed)', expect.any(Error)));
  });
});

describe('tellTerminalFailed', () => {
  it('tells the window about a terminal that did not start, with its session and the reason main gave', () => {
    tellTerminalFailed(7, session, { ok: false, error: 'no shell' });
    expect(doubles.relayedStartFailed).toHaveBeenCalledWith(7, 't1', 'no shell');
  });

  it('tells the window no reason when the terminal is shown with its failure in the window that ran it', () => {
    tellTerminalFailed(7, session, { ok: false, error: 'no shell' }, true);
    tellTerminalFailed(7, session, { ok: false }, true);
    tellTerminalFailed(7, session, { ok: true }, true);
    expect(callsOf(doubles.relayedStartFailed)).toEqual([
      [7, 't1', ''],
      [7, 't1', ''],
    ]);
  });

  it('says it did not start when main gave no reason, or the terminal has no session to name', () => {
    tellTerminalFailed(7, session, { ok: false });
    tellTerminalFailed(7, undefined, { ok: false, error: '' });
    expect(callsOf(doubles.relayedStartFailed)).toEqual([
      [7, 't1', 'The terminal did not start.'],
      [7, null, 'The terminal did not start.'],
    ]);
  });

  it('tells nothing of a terminal that started, or of an answer that is none', () => {
    tellTerminalFailed(7, session, { ok: true });
    tellTerminalFailed(7, session, undefined);
    tellTerminalFailed(7, session, null);
    expect(doubles.relayedStartFailed).not.toHaveBeenCalled();
  });
});
