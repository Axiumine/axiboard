// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of the shell's boot (init.ts): it is read again when the projects change, and the session that was open
// is brought in sight in it. window.api and every view are stand-ins; the state is the shell's own.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { setApiProxy } from '../../../../testing/apptest-window';
import { byId, first } from '../../../../testing/must';

const mocks = vi.hoisted(() => ({
  loadProjects: vi.fn(() => Promise.resolve()),
  revealSessionInProjects: vi.fn(),
  saveExpandedSlugs: vi.fn(),
}));

vi.mock('../../views/project-page/project-window', () => ({ showProjectWindow: vi.fn() }));
vi.mock('../../views/session-window/session-window', () => ({ startSessionWindow: vi.fn(() => Promise.resolve()) }));
vi.mock('./core', () => ({ rememberedTab: () => 'sessions', saveExpandedSlugs: mocks.saveExpandedSlugs, setActiveSession: vi.fn() }));
vi.mock('../../views/task-runner/task-runner', () => ({ activeTaskView: () => null, restoreActiveTaskView: vi.fn(() => Promise.resolve()) }));
vi.mock('../../views/grid/grid-view', () => ({ showGridView: vi.fn() }));
vi.mock('../../views/overview/overview', () => ({ onAppRestored: vi.fn() }));
vi.mock('../../views/project-page/reveal', () => ({ revealSessionInProjects: mocks.revealSessionInProjects }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: vi.fn() }));
vi.mock('./projects', () => ({ loadProjects: mocks.loadProjects, restorePersistedTerminalProcesses: vi.fn(() => Promise.resolve()) }));
vi.mock('../../terminal/terminal-manager', () => ({ showSession: vi.fn(), persistedTerminalSessions: () => [] }));
vi.mock('../../views/session-window/host', () => ({ shadowSessionsInWindows: () => Promise.resolve([]) }));
vi.mock('../../views/stopped-session/stopped-session', () => ({ selectSession: vi.fn(() => Promise.resolve()) }));
vi.mock('../../views/dialogs/session-launch', () => ({ openRawTerminalSession: vi.fn(), tellTerminalFailed: vi.fn() }));
vi.mock('../../views/files/files-view', () => ({ loadFiles: vi.fn(() => Promise.resolve()) }));
vi.mock('../../views/overview/actions', () => ({ runSessionsAction: vi.fn() }));
vi.mock('./restart-session', () => ({ restartForWindow: vi.fn() }));
vi.mock('./attach-running', () => ({ attachRunningSessions: vi.fn(() => Promise.resolve()) }));
vi.mock('./running', () => ({ afterActiveSessionsPoll: vi.fn() }));
vi.mock('./open-session', () => ({ launchNewSession: vi.fn(), openSession: vi.fn() }));
vi.mock('../../views/activity/openers', () => ({ openConversation: vi.fn(), openStartedSession: vi.fn() }));
vi.mock('../page-vendors', () => ({ pageEditor: () => null }));

import { globals, revealActiveSessionInSidebar, startInit } from './init';
import { app, openSessions, sessionMap } from './state';

type Callback = (...args: unknown[]) => unknown;
const callbacks = new Map<string, Callback>();
const fire = (name: string, ...args: unknown[]) => callbacks.get(name)?.(...args);
const syncs = { AccentColor: { sync: vi.fn() }, AppTheme: { sync: vi.fn() }, AppFont: { sync: vi.fn() } };

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `
    <div id="sidebar"></div><div id="sidebar-content"></div>
    <button class="sidebar-tab" data-tab="projects"></button>`;
  callbacks.clear();
  for (const fn of Object.values(mocks)) fn.mockClear();
  setApiProxy((name) => {
    if (name === 'getSetting') return () => Promise.resolve({ sidebarWidth: 300, visibleSessionCount: 12, sessionMaxAgeDays: 7 });
    return (callback: Callback) => {
      callbacks.set(name, callback);
    };
  });
  Object.assign(window, syncs);
  app.activeTab = 'sessions';
  app.activeSessionId = null;
  app.gridViewActive = false;
  app.projectsChangedWhileAway = false;
  app.projectsChangedReason = 'sessions';
});

afterEach(() => {
  vi.useRealTimers();
  for (const name of ['AccentColor', 'AppTheme', 'AppFont']) Reflect.deleteProperty(window, name);
  openSessions.clear();
  sessionMap().clear();
  document.body.innerHTML = '';
});

describe('when the projects change', () => {
  test('after 300 ms they are read again with the reason; a burst makes one read, and a project change is the wider one', () => {
    startInit();
    mocks.loadProjects.mockClear();
    fire('onProjectsChanged', 'sessions');
    fire('onProjectsChanged', 'sessions');
    vi.advanceTimersByTime(299);
    expect(mocks.loadProjects).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(mocks.loadProjects).toHaveBeenCalledTimes(1);
    expect(mocks.loadProjects).toHaveBeenLastCalledWith({ reason: 'sessions' });
    fire('onProjectsChanged', 'sessions');
    fire('onProjectsChanged', 'project');
    vi.advanceTimersByTime(300);
    expect(mocks.loadProjects).toHaveBeenLastCalledWith({ reason: 'project' });
    expect(app.projectsChangedReason).toBe('sessions');
  });

  test('a tab that does not show the projects only notes that they changed, and cancels what was waiting', () => {
    startInit();
    mocks.loadProjects.mockClear();
    fire('onProjectsChanged', 'sessions');
    app.activeTab = 'plans';
    fire('onProjectsChanged', 'project');
    vi.advanceTimersByTime(1000);
    expect(app.projectsChangedWhileAway).toBe(true);
    expect(mocks.loadProjects).not.toHaveBeenCalled();
    app.activeTab = 'projects';
    fire('onProjectsChanged', 'sessions');
    vi.advanceTimersByTime(300);
    expect(mocks.loadProjects).toHaveBeenCalledTimes(1);
  });
});

describe('the session that was open is in sight in the sidebar', () => {
  function sidebar(html: string): void {
    const root = byId('sidebar-content');
    root.replaceChildren(...new DOMParser().parseFromString(html, 'text/html').body.children);
    root.querySelectorAll('.session-item').forEach((item) => {
      item.scrollIntoView = vi.fn();
    });
  }

  test('with no active session nothing is done, and with none in the list only the project is revealed', () => {
    revealActiveSessionInSidebar();
    expect(mocks.revealSessionInProjects).not.toHaveBeenCalled();
    app.activeSessionId = 's1';
    sidebar('');
    revealActiveSessionInSidebar();
    expect(mocks.revealSessionInProjects).toHaveBeenCalledWith('s1');
    expect(mocks.saveExpandedSlugs).not.toHaveBeenCalled();
  });

  test('its folder is opened, and so is the group of its slug, which is then remembered; the row scrolls into view', () => {
    app.activeSessionId = 's1';
    sidebar(`
      <div class="project-header collapsed" id="header"></div>
      <div class="project-sessions"><div class="slug-group collapsed" id="slug"><div class="session-item" data-session-id="s1"></div></div></div>`);
    revealActiveSessionInSidebar();
    expect(document.getElementById('header')?.classList.contains('collapsed')).toBe(false);
    expect(document.getElementById('slug')?.classList.contains('collapsed')).toBe(false);
    expect(mocks.saveExpandedSlugs).toHaveBeenCalledTimes(1);
    expect(first(document, '.session-item').scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  });

  test('a folder that is open and a row that is in no folder are left as they are', () => {
    app.activeSessionId = 's1';
    sidebar('<div class="project-header" id="header"></div><div class="project-sessions"><div class="session-item" data-session-id="s1"></div></div>');
    revealActiveSessionInSidebar();
    expect(document.getElementById('header')?.className).toBe('project-header');
    sidebar('<div class="session-item" data-session-id="s1"></div>');
    expect(() => revealActiveSessionInSidebar()).not.toThrow();
    expect(mocks.saveExpandedSlugs).not.toHaveBeenCalled();
    expect(Object.keys(globals)).toEqual(['revealActiveSessionInSidebar']);
  });
});
