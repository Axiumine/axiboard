// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting and opening sessions: a new session as a pending row and a terminal, the terminal header, the archive
// prompt, a resume, the wrappers of both and the refit on resize. Their collaborators are doubles; state and the
// replaceable chains are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writableEntry } from '../../../../testing/apptest-entry';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { byId, callsOf, must } from '../../../../testing/must';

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
  readLaunchSpecs: vi.fn(),
  alertOnTarget: vi.fn(),
  confirmOnTarget: vi.fn(),
  listenOnBothWindows: vi.fn<typeof import('../../views/sidebar/page-lookups').listenOnBothWindows>(),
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
vi.mock('../../views/split/session-split', () => ({ rememberLaunchSpec: doubles.rememberLaunchSpec, readLaunchSpecs: doubles.readLaunchSpecs }));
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

/** A terminal entry the double of createTerminalEntry hands out. */
const entryDouble = () => writableEntry({ closed: false });

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  doubles.pollActiveSessions.mockResolvedValue(undefined);
  doubles.loadProjects.mockResolvedValue(undefined);
  doubles.readLaunchSpecs.mockReturnValue({});
  setApi(api);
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
  dropApi();
});

describe('an agent session that fails to start', () => {
  const failed = { sessionId: 'f1', projectPath: '/p' } as AppSession;

  /** createTerminalEntry as the real one: the entry is the session's from the moment it is made. */
  function registered() {
    const entry = entryDouble();
    doubles.createTerminalEntry.mockImplementation((made: { sessionId: string }) => {
      openSessions.set(made.sessionId, entry);
      return entry;
    });
    return entry;
  }

  beforeEach(() => {
    api.openTerminal.mockResolvedValue({ ok: false, error: 'no CLI' });
    doubles.resolveDefaultSessionOptions.mockResolvedValue({});
  });

  it('is shown to the one who launched it, with the reason in it, and its row is drawn again', async () => {
    const entry = registered();
    expect(await open.launchNewSession({ projectPath: '/p' })).toBeUndefined();
    const [id] = [...openSessions.keys()];
    expect(entry.terminal.write).toHaveBeenCalledWith('\r\nError: no CLI\r\n');
    expect(callsOf(doubles.showSession)).toEqual([[id]]);
    // Once for the pending row, once more for its start that failed.
    expect(doubles.refreshSidebar).toHaveBeenCalledTimes(2);
  });

  it('does not take the screen when it was launched unseen', async () => {
    registered();
    await open.launchNewSession({ projectPath: '/p' }, null, { focus: false });
    expect(doubles.showSession).not.toHaveBeenCalled();
    expect(doubles.refreshSidebar).toHaveBeenCalledTimes(2);
  });

  it('is not shown when its row was closed while it started', async () => {
    registered();
    api.openTerminal.mockImplementation(() => {
      openSessions.clear();
      return Promise.resolve({ ok: false, error: 'no CLI' });
    });
    await open.launchNewSession({ projectPath: '/p' });
    expect(doubles.showSession).not.toHaveBeenCalled();
  });

  it('is shown when a resume of it fails, but not when the one who asked says the reason itself', async () => {
    registered();
    expect(await open.openSession(failed)).toEqual({ ok: false, error: 'no CLI' });
    expect(callsOf(doubles.showSession)).toEqual([['f1']]);
    openSessions.clear();
    doubles.showSession.mockClear();
    await open.openSession(failed, null, { showFailure: false });
    expect(doubles.showSession).not.toHaveBeenCalled();
    // It has no pending row: nothing counted it as running, and there is nothing to draw again.
    expect(doubles.refreshSidebar).not.toHaveBeenCalled();
  });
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
    const session = must(sessionMap().get(must(id)));
    expect(session).toMatchObject({
      summary: 'New session', runtime: 'codex', projectPath: '/p', projectId: 'pid', trackId: 'tid', scheduleId: 's1',
    });
    expect(typeof session.scheduledAt).toBe('string');
    expect(existing.sessions[0]).toBe(session);
    expect(app.cachedAllProjects[0]).toMatchObject({ projectPath: '/p', sessions: [session] });
    expect(pendingSessions.get(must(id))).toMatchObject({ projectPath: '/p', folder: '-p' });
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
    const session = must(sessionMap().get(must(id)));
    expect(session).toMatchObject({ runtime: 'claude', projectId: 'x', trackId: null });
    expect(session.scheduleId).toBeUndefined();

    const background = await open.launchNewSession({ projectPath: '/plain' }, undefined, { focus: false });
    expect(sessionMap().get(must(background))).toMatchObject({ runtime: 'claude' });
    expect(sessionMap().get(must(background))?.projectId).toBeUndefined();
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
    expect(sessionMap().get(must(id))).toBeDefined();
    expect(open.sessionOpeners().launchNewSession).toBeTypeOf('function');
  });
});

describe('showTerminalHeader', () => {
  const session = { sessionId: 's1', name: 'My name', projectPath: '/p' } as AppSession;
  const shell = () => byId('terminal-header-shell');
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

  it('shows no name for a session that has no name, title or summary', async () => {
    api.getEffectiveSettings.mockResolvedValue({});
    await open.showTerminalHeader({ sessionId: 's3', projectPath: '/p' });
    expect(document.getElementById('terminal-header-name')?.textContent).toBe('');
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

describe('the archive', () => {
  it('lets a session that is not archived through', async () => {
    expect(await open.unarchiveSessionBeforeOpen({ sessionId: 'a' })).toBe(true);
    expect(doubles.confirmOnTarget).not.toHaveBeenCalled();
  });

  it('asks before it takes an archived session out, and stops on a no', async () => {
    doubles.confirmOnTarget.mockReturnValue(false);
    expect(await open.unarchiveSessionBeforeOpen({ sessionId: 'a', archived: 1, name: '' })).toBe(false);
    expect(doubles.confirmOnTarget).toHaveBeenCalledWith('“This session” is archived.\n\nUnarchive it and open it?');
    expect(api.archiveSession).not.toHaveBeenCalled();
  });

  it('unarchives on a yes, and loads the projects again', async () => {
    doubles.confirmOnTarget.mockReturnValue(true);
    api.archiveSession.mockResolvedValue(null);
    const session = { sessionId: 'a', archived: 1, summary: 'Old one' } as AppSession;
    expect(await open.unarchiveSessionBeforeOpen(session)).toBe(true);
    expect(doubles.confirmOnTarget).toHaveBeenCalledWith('“Old one” is archived.\n\nUnarchive it and open it?');
    expect(api.archiveSession).toHaveBeenCalledWith('a', 0);
    expect(session.archived).toBe(0);
    expect(doubles.loadProjects).toHaveBeenCalled();
  });

  it('says why when main cannot unarchive', async () => {
    api.archiveSession.mockResolvedValue({ error: 'locked' });
    const session = { sessionId: 'a', archived: 1 } as AppSession;
    expect(await open.unarchiveSession(session)).toBe(false);
    expect(doubles.alertOnTarget).toHaveBeenCalledWith('locked');
    expect(session.archived).toBe(1);
    expect(doubles.loadProjects).not.toHaveBeenCalled();
  });
});

describe('openSession', () => {
  const base = { sessionId: 'r1', projectPath: '/p' } as AppSession;

  it('stops when the user keeps an archived session closed', async () => {
    doubles.confirmOnTarget.mockReturnValue(false);
    expect(await open.openSession({ ...base, archived: 1 })).toBeUndefined();
    expect(api.openTerminal).not.toHaveBeenCalled();
  });

  it('shows a terminal that is already open and alive', async () => {
    openSessions.set('r1', entryDouble());
    expect(await open.openSession(base)).toBeUndefined();
    expect(doubles.showSession).toHaveBeenCalledWith('r1');
    expect(api.openTerminal).not.toHaveBeenCalled();
  });

  it('drops a closed terminal and starts the session again, with its runtime', async () => {
    openSessions.set('r1', { ...entryDouble(), closed: true });
    const entry = entryDouble();
    doubles.createTerminalEntry.mockReturnValue(entry);
    doubles.resolveDefaultSessionOptions.mockResolvedValue({ model: 'm' });
    api.openTerminal.mockResolvedValue({ ok: true, ideLost: true, mcpActive: 0 });
    pendingSessions.set('r1', { session: base, projectPath: '/p', exited: true });

    expect(await open.openSession({ ...base, runtime: 'codex' })).toBeUndefined();
    expect(doubles.destroySession).toHaveBeenCalledWith('r1', { forgetPersisted: true, preserveHistory: true });
    expect(doubles.resolveDefaultSessionOptions).toHaveBeenCalledWith({ projectPath: '/p' });
    expect(api.openTerminal).toHaveBeenCalledWith('r1', '/p', false, { model: 'm', runtime: 'codex' });
    expect(doubles.endTerminalReplay).toHaveBeenCalledWith(entry, { ok: true, ideLost: true, mcpActive: 0 });
    expect(doubles.setSessionMcpActive).toHaveBeenCalledWith('r1', false);
    expect(ideLostSessions.has('r1')).toBe(true);
    expect(must(pendingSessions.get('r1')).exited).toBe(false);
    expect(doubles.showSession).toHaveBeenCalledWith('r1');
    expect(doubles.pollActiveSessions).toHaveBeenCalled();
  });

  it('uses the options it is given, clears the ide-lost mark and works without a pending entry', async () => {
    ideLostSessions.add('r1');
    doubles.createTerminalEntry.mockReturnValue(entryDouble());
    api.openTerminal.mockResolvedValue({ ok: true });
    await open.openSession(base, { effort: 'high' });
    expect(doubles.resolveDefaultSessionOptions).not.toHaveBeenCalled();
    expect(api.openTerminal).toHaveBeenCalledWith('r1', '/p', false, { effort: 'high' });
    expect(ideLostSessions.has('r1')).toBe(false);
  });

  it('returns main\'s answer, with the error in the terminal, when the session cannot start', async () => {
    const entry = entryDouble();
    doubles.createTerminalEntry.mockReturnValue(entry);
    doubles.resolveDefaultSessionOptions.mockResolvedValue({});
    api.openTerminal.mockResolvedValue({ ok: false, error: 'gone' });
    expect(await open.openSession(base)).toEqual({ ok: false, error: 'gone' });
    expect(entry.terminal.write).toHaveBeenCalledWith('\r\nError: gone\r\n');
    expect(entry.closed).toBe(true);
    expect(doubles.showSession).not.toHaveBeenCalled();
  });

  it('a start that throws, in the options or in main, closes the terminal with the error and returns it, so a click starts again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const entry = entryDouble();
    doubles.createTerminalEntry.mockReturnValue(entry);
    doubles.resolveDefaultSessionOptions.mockRejectedValue(new Error('no settings'));
    expect(await open.openSession(base)).toEqual({ ok: false, error: 'no settings' });
    expect(entry.terminal.write).toHaveBeenCalledWith('\r\nError: no settings\r\n');
    expect(entry.closed).toBe(true);
    expect(doubles.endTerminalReplay).toHaveBeenCalledWith(entry, { ok: false, error: 'no settings' });
    expect(doubles.showSession).not.toHaveBeenCalled();
    doubles.resolveDefaultSessionOptions.mockResolvedValue({});
    api.openTerminal.mockRejectedValue('not an error object');
    expect(await open.openSession(base)).toEqual({ ok: false, error: 'not an error object' });
    expect(consoleError).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });

  it('opens a raw terminal session through the launch dialogs, closed or new', async () => {
    const raw = { sessionId: 't1', projectPath: '/p', type: 'terminal' } as AppSession;
    await open.openSession(raw);
    expect(doubles.openRawTerminalSession).toHaveBeenCalledWith(raw);
    expect(doubles.createTerminalEntry).not.toHaveBeenCalled();

    openSessions.set('t1', { ...entryDouble(), closed: true });
    await open.openSession(raw);
    expect(doubles.destroySession).toHaveBeenCalledWith('t1', { forgetPersisted: false, preserveHistory: true });
    expect(doubles.openRawTerminalSession).toHaveBeenCalledTimes(2);
    expect(doubles.pollActiveSessions).toHaveBeenCalledTimes(2);
  });

  it('goes through the wrappers', async () => {
    const seen: string[] = [];
    open.wrapOpenSession(current => async (session, options) => { seen.push(session.sessionId); return current(session, options); });
    openSessions.set('w1', entryDouble());
    await open.openSession({ sessionId: 'w1', projectPath: '/p' });
    expect(seen).toEqual(['w1']);
    expect(open.sessionOpeners().openSession).toBeTypeOf('function');
    expect(Object.keys(open.globals).sort((a, b) => a.localeCompare(b))).toEqual(['openNewSession', 'showTerminalHeader', 'unarchiveSession']);
  });
});

describe('startOpenSession', () => {
  function resizeHandler(): () => void {
    open.startOpenSession();
    expect(doubles.listenOnBothWindows).toHaveBeenCalledWith('window', 'resize', expect.any(Function));
    const listener = must(doubles.listenOnBothWindows.mock.lastCall?.[2]);
    return () => listener(new Event('resize'));
  }

  it('refits every terminal in the grid', () => {
    const a = entryDouble();
    const b = entryDouble();
    openSessions.set('a', a);
    openSessions.set('b', b);
    app.gridViewActive = true;
    resizeHandler()();
    expect(callsOf(doubles.fitAndScroll).map((call) => call[0])).toEqual([a, b]);
    expect(doubles.safeFit).not.toHaveBeenCalled();
  });

  it('refits the active terminal, when it is open', () => {
    vi.useFakeTimers();
    const a = entryDouble();
    openSessions.set('a', a);
    app.activeSessionId = 'a';
    const handler = resizeHandler();
    handler();
    expect(doubles.safeFit).toHaveBeenCalledWith(a);
    app.activeSessionId = 'gone';
    vi.advanceTimersByTime(100);
    handler();
    app.activeSessionId = null;
    vi.advanceTimersByTime(100);
    handler();
    expect(doubles.safeFit).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('refits at most once in a tenth of a second while the window is dragged, and once more at the end of it', () => {
    vi.useFakeTimers();
    const a = entryDouble();
    openSessions.set('a', a);
    app.activeSessionId = 'a';
    const handler = resizeHandler();
    for (let frame = 0; frame < 5; frame++) {
      handler();
      vi.advanceTimersByTime(16);
    }
    expect(doubles.safeFit).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    expect(doubles.safeFit).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    expect(doubles.safeFit).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
