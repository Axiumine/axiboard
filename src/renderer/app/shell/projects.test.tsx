// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project lists of the sidebar: dedup across the caches, the raw terminals saved in the local storage, loadProjects
// and the pending sessions it re-injects. Collaborators are doubles; state is the real one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { terminalEntry } from '../../../../testing/apptest-entry';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { byId, callsOf } from '../../../../testing/must';

const doubles = vi.hoisted(() => ({
  persistTerminalSession: vi.fn(),
  persistedTerminalSessions: vi.fn(),
  hydrateProjectTasks: vi.fn(),
  loadSchedules: vi.fn(),
  pollActiveSessions: vi.fn(),
  refreshSidebar: vi.fn(),
  renderDefaultStatus: vi.fn(),
  openRawTerminalSession: vi.fn(),
  injectPendingIntoTree: vi.fn<(session: AppSession) => void>(),
  dedupTree: vi.fn(),
  treeTaskPaths: vi.fn(),
}));

vi.mock('../../terminal/terminal-manager', () => ({
  persistTerminalSession: doubles.persistTerminalSession,
  persistedTerminalSessions: doubles.persistedTerminalSessions,
}));
vi.mock('../../views/task-runner/task-runner', () => ({ hydrateProjectTasks: doubles.hydrateProjectTasks }));
vi.mock('../../views/schedules/schedules-model', () => ({ loadSchedules: doubles.loadSchedules }));
vi.mock('./running', () => ({ pollActiveSessions: doubles.pollActiveSessions }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar }));
vi.mock('./status-bar', () => ({ renderDefaultStatus: doubles.renderDefaultStatus }));
vi.mock('../../views/dialogs/session-launch', () => ({ openRawTerminalSession: doubles.openRawTerminalSession }));
vi.mock('../../views/projects/project-trees', () => ({
  injectPendingIntoTree: doubles.injectPendingIntoTree,
  dedupTree: doubles.dedupTree,
  treeTaskPaths: doubles.treeTaskPaths,
}));

import * as projects from './projects';
import { app, ELEMENT_IDS, openSessions, pendingSessions, sessionMap } from './state';
import type { AppProject, AppSession } from './state';
import * as sessionLaunch from '../../views/dialogs/session-launch';
import * as schedules from '../../views/schedules/schedules-model';
import * as taskRunner from '../../views/task-runner/task-runner';
import * as sidebar from './sidebar-controls';
import * as statusBar from './status-bar';
import { setListsPage } from './seams';

setListsPage({ sessionLaunch, schedules, taskRunner, sidebar, statusBar });

const api = {
  getProjects: vi.fn(),
  getProjectTree: vi.fn(),
  getActiveTerminals: vi.fn(),
};

const session = (sessionId: string, extra: Record<string, unknown> = {}): AppSession => ({ sessionId, ...extra });
const project = (projectPath: string, sessions: AppSession[]): AppProject => ({ projectPath, folder: projectPath, sessions });

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  doubles.persistedTerminalSessions.mockReturnValue([]);
  doubles.pollActiveSessions.mockResolvedValue(undefined);
  doubles.hydrateProjectTasks.mockResolvedValue(undefined);
  doubles.loadSchedules.mockResolvedValue([]);
  api.getProjects.mockResolvedValue([]);
  api.getProjectTree.mockResolvedValue({ projects: [] });
  api.getActiveTerminals.mockResolvedValue([]);
  setApi(api);
  for (const id of Object.values(ELEMENT_IDS)) {
    const node = document.createElement('div');
    node.id = id;
    document.body.append(node);
  }
  app.cachedProjects = [];
  app.cachedAllProjects = [];
});

afterEach(() => {
  document.body.innerHTML = '';
  openSessions.clear();
  pendingSessions.clear();
  sessionMap().clear();
  dropApi();
});

describe('dedup', () => {
  it('shares one object per session between the caches, updated from the newest row', () => {
    const first = session('a', { name: 'old', extra: 1 });
    projects.dedup([project('/p', [first, session('b')])]);
    expect(sessionMap().get('a')).toBe(first);
    const second = session('a', { name: 'new' });
    const list = [project('/p', [second])];
    projects.dedup(list);
    expect(list[0]?.sessions[0]).toBe(first);
    expect(first).toMatchObject({ name: 'new', extra: 1 });
    expect(sessionMap().size).toBe(2);
  });
});

describe('the saved raw terminals', () => {
  it('get their rows back: in a new project, in a known one, once each', () => {
    const known = project('/known', []);
    app.cachedProjects = [known];
    const savedA = session('t1', { projectPath: '/known', type: 'terminal' });
    const savedB = session('t2', { projectPath: '/new', type: 'terminal' });
    doubles.persistedTerminalSessions.mockReturnValue([savedA, savedB]);
    projects.injectPersistedTerminalRows();

    expect(known.sessions).toEqual([savedA]);
    expect(app.cachedProjects.map((p) => p.projectPath)).toEqual(['/new', '/known']);
    expect(app.cachedAllProjects.map((p) => p.projectPath)).toEqual(['/new', '/known']);
    expect(app.cachedAllProjects[1]?.sessions).toEqual([savedA]);
    expect(pendingSessions.get('t2')).toMatchObject({ projectPath: '/new', folder: '-new', restored: true });
    expect(sessionMap().get('t1')).toBe(savedA);
    expect(doubles.injectPendingIntoTree).toHaveBeenCalledTimes(2);

    projects.injectPersistedTerminalRows();
    expect(known.sessions).toHaveLength(1);
    expect(doubles.injectPendingIntoTree).toHaveBeenCalledTimes(2);
  });

  it('keep the row of the session map, updated from the saved descriptor, and do not repeat a row a cache has', () => {
    const live = session('t1', { projectPath: '/known', name: 'live' });
    sessionMap().set('t1', live);
    app.cachedProjects = [project('/known', [live])];
    doubles.persistedTerminalSessions.mockReturnValue([session('t1', { projectPath: '/known', note: 'saved' })]);
    projects.injectPersistedTerminalRows();
    expect(sessionMap().get('t1')).toBe(live);
    expect(live).toMatchObject({ name: 'live', note: 'saved' });
    expect(app.cachedProjects[0]?.sessions).toEqual([live]);
  });

  it('are reopened as hidden shells, the ones that are not open, then the active list is polled', async () => {
    const open = session('t1', { projectPath: '/p' });
    const closed = session('t2', { projectPath: '/p' });
    const mapped = session('t3', { projectPath: '/p', fromMap: true });
    sessionMap().set('t3', mapped);
    openSessions.set('t1', terminalEntry());
    doubles.persistedTerminalSessions.mockReturnValue([open, closed, session('t3')]);
    doubles.openRawTerminalSession.mockResolvedValue(undefined);
    await projects.restorePersistedTerminalProcesses();
    expect(callsOf(doubles.openRawTerminalSession)).toEqual([
      [closed, { show: false }],
      [mapped, { show: false }],
    ]);
    expect(doubles.pollActiveSessions).toHaveBeenCalledTimes(1);
  });

  it('that cannot be reopened is reported, and the others are reopened and the list is polled all the same', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = session('t1', { projectPath: '/p' });
    const second = session('t2', { projectPath: '/p' });
    doubles.persistedTerminalSessions.mockReturnValue([first, second]);
    doubles.openRawTerminalSession.mockRejectedValueOnce(new Error('no pty')).mockResolvedValue(undefined);
    await expect(projects.restorePersistedTerminalProcesses()).resolves.toBeUndefined();
    expect(callsOf(doubles.openRawTerminalSession)).toEqual([
      [first, { show: false }],
      [second, { show: false }],
    ]);
    expect(consoleError).toHaveBeenCalledWith('[page] step (restore terminal t1)', expect.objectContaining({ message: 'no pty' }));
    expect(doubles.pollActiveSessions).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it('are left alone when there is none to reopen', async () => {
    await projects.restorePersistedTerminalProcesses();
    expect(doubles.openRawTerminalSession).not.toHaveBeenCalled();
    expect(doubles.pollActiveSessions).not.toHaveBeenCalled();
  });
});

describe('loadProjects', () => {
  const status = () => byId('loading-status');

  it('says it is loading while the caches are empty, fills every cache and draws the sidebar', async () => {
    const real = session('a');
    api.getProjects.mockImplementation((all: boolean) => Promise.resolve([project('/p', all ? [real, session('b')] : [real])]));
    api.getProjectTree.mockImplementation((all: boolean) => Promise.resolve({ projects: [{ all }] }));
    doubles.treeTaskPaths.mockReturnValue(['/p']);
    let during = '';
    doubles.loadSchedules.mockImplementation(() => {
      during = `${status().textContent}|${status().className}|${status().style.display}`;
      return Promise.resolve([]);
    });

    await projects.loadProjects({ resort: true, reason: 'why' });

    expect(during).toBe('Loading…|active|');
    expect(status().style.display).toBe('none');
    expect(status().className).toBe('');
    expect(app.cachedProjects[0]?.sessions).toHaveLength(1);
    expect(app.cachedAllProjects[0]?.sessions).toHaveLength(2);
    expect(app.cachedProjectTree).toEqual({ projects: [{ all: false }] });
    expect(app.cachedProjectTreeAll).toEqual({ projects: [{ all: true }] });
    expect(doubles.dedupTree).toHaveBeenCalledTimes(2);
    expect(doubles.hydrateProjectTasks).toHaveBeenCalledWith([app.cachedProjects, app.cachedAllProjects], ['/p']);
    expect(doubles.pollActiveSessions).toHaveBeenCalled();
    expect(doubles.refreshSidebar).toHaveBeenCalledWith({ resort: true, reason: 'why' });
    expect(doubles.renderDefaultStatus).toHaveBeenCalled();
  });

  it('keeps quiet when it reloads a filled cache, with the default reason and the trees empty on an error', async () => {
    app.cachedProjects = [project('/p', [])];
    status().textContent = 'untouched';
    api.getProjectTree.mockRejectedValue(new Error('no tree'));
    await projects.loadProjects();
    expect(status().textContent).toBe('untouched');
    expect(app.cachedProjectTree).toEqual({ projects: [] });
    expect(app.cachedProjectTreeAll).toEqual({ projects: [] });
    expect(doubles.refreshSidebar).toHaveBeenCalledWith({ resort: false, reason: 'project' });
  });

  it('falls back to empty trees when main answers none', async () => {
    api.getProjectTree.mockResolvedValue(null);
    await projects.loadProjects();
    expect(app.cachedProjectTree).toEqual({ projects: [] });
    expect(app.cachedProjectTreeAll).toEqual({ projects: [] });
  });

  it('drops a pending session that now has a row, and puts the others back in every cache', async () => {
    const now = session('done');
    const waiting = session('wait', { projectPath: '/known' });
    const lonely = session('lonely', { projectPath: '/lonely' });
    pendingSessions.set('done', { session: now, projectPath: '/known', folder: 'f' });
    pendingSessions.set('wait', { session: waiting, projectPath: '/known', folder: 'f' });
    pendingSessions.set('lonely', { session: lonely, projectPath: '/lonely', folder: 'l' });
    const holder = project('/known', [waiting]);
    api.getProjects.mockImplementation((all: boolean) => Promise.resolve(all ? [project('/known', [session('x')]), project('/other', [now])] : [holder]));
    await projects.loadProjects();

    expect(pendingSessions.has('done')).toBe(false);
    expect(pendingSessions.has('wait')).toBe(true);
    const known = app.cachedProjects.find((p) => p.projectPath === '/known');
    expect(known?.sessions.filter((s) => s.sessionId === 'wait')).toHaveLength(1);
    expect(app.cachedAllProjects.find((p) => p.projectPath === '/known')?.sessions.map((s) => s.sessionId)).toEqual(['wait', 'x']);
    expect(app.cachedAllProjects.find((p) => p.projectPath === '/lonely')).toMatchObject({ folder: 'l', sessions: [lonely] });
    expect(doubles.injectPendingIntoTree.mock.calls.map((call) => call[0].sessionId)).toEqual(['wait', 'lonely']);
  });

  it('adopts the plain terminals main runs: the ones it knows a row of, not the ones already tracked', async () => {
    const adopted = session('term1', { projectPath: '/p' });
    const skipped = session('term2', { projectPath: '/p' });
    api.getProjects.mockResolvedValue([project('/p', [adopted])]);
    pendingSessions.set('term2', { session: skipped, projectPath: '/p', folder: 'x' });
    api.getActiveTerminals.mockResolvedValue([
      { sessionId: 'term1', projectPath: '/p', projectId: 'pid', trackId: 'tid' },
      { sessionId: 'term2', projectPath: '/p' },
      { sessionId: 'unknown', projectPath: '/p' },
    ]);
    await projects.loadProjects();

    expect(adopted).toMatchObject({ projectId: 'pid', trackId: 'tid' });
    expect(doubles.persistTerminalSession).toHaveBeenCalledTimes(1);
    expect(doubles.persistTerminalSession).toHaveBeenCalledWith(adopted);
    expect(pendingSessions.get('term1')).toEqual({ session: adopted, projectPath: '/p', folder: '-p' });
    expect(sessionMap().get('term1')).toBe(adopted);
    expect(pendingSessions.has('unknown')).toBe(false);
  });

  it('does not set the project and track of a terminal that has none', async () => {
    const plain = session('term3', { projectPath: '/p' });
    api.getProjects.mockResolvedValue([project('/p', [plain])]);
    api.getActiveTerminals.mockResolvedValue([{ sessionId: 'term3', projectPath: '/p' }]);
    await projects.loadProjects();
    expect(plain.projectId).toBeUndefined();
    expect(plain.trackId).toBeUndefined();
    expect(pendingSessions.has('term3')).toBe(true);
  });

  it('goes on when main cannot list the active terminals, and brings the saved raw terminals back', async () => {
    api.getActiveTerminals.mockRejectedValue(new Error('no main'));
    doubles.persistedTerminalSessions.mockReturnValue([session('saved', { projectPath: '/s' })]);
    await projects.loadProjects();
    expect(pendingSessions.get('saved')).toMatchObject({ restored: true });
    expect(doubles.refreshSidebar).toHaveBeenCalled();
  });
});

describe('startProjects', () => {
  it("has nothing to run: the shared map is the state's", () => {
    expect(() => projects.startProjects()).not.toThrow();
    expect(Object.keys(projects.globals)).toEqual(['dedup', 'restorePersistedTerminalProcesses', 'loadProjects']);
  });
});
