// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting and opening sessions: a new session as a pending row and a terminal, the terminal header, the archive
// prompt, a resume, the wrappers of both and the refit on resize. Their collaborators are doubles; state and the
// replaceable chains are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const doubles = vi.hoisted(() => ({
  createTerminalEntry: vi.fn(),
  destroySession: vi.fn(),
  fitAndScroll: vi.fn(),
  safeFit: vi.fn(),
  showSession: vi.fn(),
  setSessionMcpActive: vi.fn(),
  openRawTerminalSession: vi.fn(),
  resolveDefaultSessionOptions: vi.fn(),
  injectPendingIntoTree: vi.fn(),
  endTerminalReplay: vi.fn(),
  refreshSidebar: vi.fn(),
  pollActiveSessions: vi.fn(),
  updateTerminalHeader: vi.fn(),
  loadProjects: vi.fn(),
  rememberLaunchSpec: vi.fn(),
  alertOnTarget: vi.fn(),
  confirmOnTarget: vi.fn(),
  listenOnBothWindows: vi.fn(),
}));

vi.mock('../../terminal/terminal-manager', () => ({
  createTerminalEntry: doubles.createTerminalEntry,
  destroySession: doubles.destroySession,
  fitAndScroll: doubles.fitAndScroll,
  safeFit: doubles.safeFit,
  showSession: doubles.showSession,
}));
vi.mock('../../views/files/file-panel', () => ({ setSessionMcpActive: doubles.setSessionMcpActive }));
vi.mock('../../views/dialogs/session-launch', () => ({
  openRawTerminalSession: doubles.openRawTerminalSession,
  resolveDefaultSessionOptions: doubles.resolveDefaultSessionOptions,
}));
vi.mock('../../views/projects/helpers-island', () => ({ projectHelpers: () => ({ injectPendingIntoTree: doubles.injectPendingIntoTree }) }));
vi.mock('../../views/session-window/session-window', () => ({ endTerminalReplay: doubles.endTerminalReplay }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar }));
vi.mock('./running', () => ({ pollActiveSessions: doubles.pollActiveSessions, updateTerminalHeader: doubles.updateTerminalHeader }));
vi.mock('./projects', () => ({ loadProjects: doubles.loadProjects }));
vi.mock('../../views/split/session-split', () => ({ rememberLaunchSpec: doubles.rememberLaunchSpec }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: doubles.alertOnTarget, confirmOnTarget: doubles.confirmOnTarget }));
vi.mock('../../views/sidebar/page-lookups', async importOriginal => ({
  ...(await importOriginal<typeof import('../../views/sidebar/page-lookups')>()),
  listenOnBothWindows: doubles.listenOnBothWindows,
}));

import * as open from './open-session';
import { app, ELEMENT_IDS, ideLostSessions, openSessions, pendingSessions, sessionMap } from './state';
import type { AppSession } from './state';

const api = {
  openTerminal: vi.fn(),
  getEffectiveSettings: vi.fn(),
  getShellProfiles: vi.fn(),
  archiveSession: vi.fn(),
};

/** The value, which a test knows is there. */
function some<T>(value: T | undefined): T {
  expect(value).toBeDefined();
  return value as T;
}

/** A terminal entry the double of createTerminalEntry hands out. */
function entryDouble() {
  return { terminal: { write: vi.fn() }, closed: false };
}

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  doubles.pollActiveSessions.mockResolvedValue(undefined);
  doubles.loadProjects.mockResolvedValue(undefined);
  (window as unknown as { api: unknown }).api = api;
  for (const id of Object.values(ELEMENT_IDS)) {
    const node = document.createElement('div');
    node.id = id;
    document.body.append(node);
  }
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  app.gridViewActive = false;
  app.activeSessionId = null;
});

afterEach(() => {
  document.body.innerHTML = '';
  openSessions.clear();
  pendingSessions.clear();
  ideLostSessions.clear();
  sessionMap().clear();
  delete (window as unknown as { api?: unknown }).api;
});

describe('launchNewSession', () => {
  it('shows a pending row at once, opens the terminal and shows the new session', async () => {
    const entry = entryDouble();
    doubles.createTerminalEntry.mockReturnValue(entry);
    api.openTerminal.mockResolvedValue({ ok: true, mcpActive: 1 });
    const existing = { folder: 'f', projectPath: '/p', sessions: [] as AppSession[] };
    app.cachedProjects = [existing];
    const id = await open.launchNewSession({ projectPath: '/p', projectId: 'pid', trackId: 'tid' }, { runtime: 'codex', scheduleId: 's1' });

    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const session = some(sessionMap().get(some(id)));
    expect(session).toMatchObject({
      summary: 'New session', runtime: 'codex', projectPath: '/p', projectId: 'pid', trackId: 'tid', scheduleId: 's1',
    });
    expect(typeof session.scheduledAt).toBe('string');
    expect(existing.sessions[0]).toBe(session);
    expect(app.cachedAllProjects[0]).toMatchObject({ projectPath: '/p', sessions: [session] });
    expect(pendingSessions.get(some(id))).toMatchObject({ projectPath: '/p', folder: '-p' });
    expect(doubles.rememberLaunchSpec).toHaveBeenCalledWith(id, { projectPath: '/p', projectId: 'pid', trackId: 'tid' }, {
      runtime: 'codex', scheduleId: 's1', projectId: 'pid', trackId: 'tid',
    });
    expect(doubles.injectPendingIntoTree).toHaveBeenCalledWith(session);
    expect(doubles.refreshSidebar).toHaveBeenCalled();
    expect(api.openTerminal).toHaveBeenCalledWith(id, '/p', true, expect.objectContaining({ runtime: 'codex', projectId: 'pid' }));
    expect(doubles.setSessionMcpActive).toHaveBeenCalledWith(id, true);
    expect(doubles.showSession).toHaveBeenCalledWith(id);
    expect(doubles.pollActiveSessions).toHaveBeenCalled();
  });

  it('files a session of a plain folder under claude, with no options, and does not take focus when told not to', async () => {
    doubles.createTerminalEntry.mockReturnValue(entryDouble());
    api.openTerminal.mockResolvedValue({ ok: true });
    const id = await open.openNewSession({ projectPath: '/q', projectId: 'x' });
    const session = some(sessionMap().get(some(id)));
    expect(session).toMatchObject({ runtime: 'claude', projectId: 'x', trackId: null });
    expect(session.scheduleId).toBeUndefined();

    const background = await open.launchNewSession({ projectPath: '/plain' }, undefined, { focus: false });
    expect(sessionMap().get(some(background))).toMatchObject({ runtime: 'claude' });
    expect(sessionMap().get(some(background))?.projectId).toBeUndefined();
    expect(api.openTerminal).toHaveBeenLastCalledWith(background, '/plain', true, null);
    expect(doubles.showSession).toHaveBeenCalledTimes(1);
    expect(doubles.setSessionMcpActive).toHaveBeenLastCalledWith(background, false);
  });

  it('writes the error in the terminal and closes it when main cannot start the session', async () => {
    const entry = entryDouble();
    doubles.createTerminalEntry.mockReturnValue(entry);
    api.openTerminal.mockResolvedValue({ ok: false, error: 'no cli' });
    const id = await open.launchNewSession({ projectPath: '/p' });
    expect(id).toBeUndefined();
    expect(entry.terminal.write).toHaveBeenCalledWith('\r\nError: no cli\r\n');
    expect(entry.closed).toBe(true);
    expect(doubles.showSession).not.toHaveBeenCalled();
  });

  it('a start that throws is reported, with the error in the terminal, which is closed, as for a start that failed', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const entry = entryDouble();
    doubles.createTerminalEntry.mockReturnValue(entry);
    api.openTerminal.mockRejectedValue(new Error('channel closed'));
    expect(await open.launchNewSession({ projectPath: '/p' })).toBeUndefined();
    expect(entry.terminal.write).toHaveBeenCalledWith('\r\nError: channel closed\r\n');
    expect(entry.closed).toBe(true);
    expect(doubles.showSession).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith('[page] step (open the terminal)', expect.objectContaining({ message: 'channel closed' }));
    consoleError.mockRestore();
  });

  it('goes through the wrappers, the last one wrapped first', async () => {
    const calls: string[] = [];
    open.wrapLaunchNewSession(current => async (...args) => { calls.push('wrapped'); return current(...args); });
    doubles.createTerminalEntry.mockReturnValue(entryDouble());
    api.openTerminal.mockResolvedValue({ ok: true });
    const id = await open.launchNewSession({ projectPath: '/w' });
    expect(calls).toEqual(['wrapped']);
    expect(sessionMap().get(some(id))).toBeDefined();
    expect(open.sessionOpeners().launchNewSession).toBeTypeOf('function');
  });
});

describe('showTerminalHeader', () => {
  const session = { sessionId: 's1', name: 'My name', projectPath: '/p' } as AppSession;
  const shell = () => document.getElementById('terminal-header-shell') as HTMLElement;
  const FIVE_MINUTES = 5 * 60_000;
  // The header keeps the shells it was told for a while, across tests: each test starts an hour after the one before.
  let hour = 0;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(++hour * 3_600_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('names the session and hides the shell when the profile is auto', async () => {
    api.getEffectiveSettings.mockResolvedValue({});
    await open.showTerminalHeader(session);
    expect(document.getElementById('terminal-header-name')?.textContent).toBe('My name');
    expect(document.getElementById('terminal-header-id')?.textContent).toBe('s1');
    expect(shell().style.display).toBe('none');
    expect(doubles.updateTerminalHeader).toHaveBeenCalled();
    expect(api.getShellProfiles).not.toHaveBeenCalled();
  });

  it('shows the name of the profile, or its id when the profile is gone', async () => {
    api.getEffectiveSettings.mockResolvedValue({ shellProfile: 'zsh' });
    api.getShellProfiles.mockResolvedValue([{ id: 'zsh', name: 'Zsh' }]);
    await open.showTerminalHeader({ ...session, name: null, aiTitle: 'Title' });
    expect(shell().textContent).toBe('Zsh');
    expect(shell().style.display).toBe('');
    api.getShellProfiles.mockResolvedValue([]);
    vi.setSystemTime(Date.now() + FIVE_MINUTES);
    await open.showTerminalHeader({ sessionId: 's2', summary: 'Summary', projectPath: '/p' });
    expect(shell().textContent).toBe('zsh');
    expect(document.getElementById('terminal-header-name')?.textContent).toBe('Summary');
  });

  it('asks main for the shells once, however many sessions are shown, and again after five minutes', async () => {
    api.getEffectiveSettings.mockResolvedValue({ shellProfile: 'zsh' });
    api.getShellProfiles.mockResolvedValue([{ id: 'zsh', name: 'Zsh' }]);
    await Promise.all([open.showTerminalHeader(session), open.showTerminalHeader(session)]);
    await open.showTerminalHeader(session);
    vi.setSystemTime(Date.now() + FIVE_MINUTES - 1);
    await open.showTerminalHeader(session);
    expect(api.getShellProfiles).toHaveBeenCalledTimes(1);
    expect(shell().textContent).toBe('Zsh');
    vi.setSystemTime(Date.now() + 1);
    await open.showTerminalHeader(session);
    expect(api.getShellProfiles).toHaveBeenCalledTimes(2);
  });

  it('asks again at the next header when the shells could not be read', async () => {
    api.getEffectiveSettings.mockResolvedValue({ shellProfile: 'zsh' });
    api.getShellProfiles.mockRejectedValueOnce(new Error('boom')).mockResolvedValue([{ id: 'zsh', name: 'Zsh' }]);
    await open.showTerminalHeader(session);
    expect(shell().style.display).toBe('none');
    await open.showTerminalHeader(session);
    expect(api.getShellProfiles).toHaveBeenCalledTimes(2);
    expect(shell().textContent).toBe('Zsh');
  });

  it('hides the shell when the settings cannot be read', async () => {
    api.getEffectiveSettings.mockRejectedValue(new Error('boom'));
    shell().style.display = '';
    await open.showTerminalHeader(session);
    expect(shell().style.display).toBe('none');
  });
});
