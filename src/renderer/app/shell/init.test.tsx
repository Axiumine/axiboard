// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The boot of the shell (init.ts): the saved settings put back and the ones changed elsewhere followed, the projects read, and
// what the user was working on restored (the tab, the task view, the raw terminals, the grid, the active session), a project
// window or a session window that starts instead, the sessions other windows ask this one to open, and the sidebar that is
// read again when the projects change. window.api and every view are stand-ins; the state is the shell's own.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { terminalEntry } from '../../../../testing/apptest-entry';
import { setApiProxy } from '../../../../testing/apptest-window';
import { byId, must } from '../../../../testing/must';

const mocks = vi.hoisted(() => ({
  editorSync: vi.fn(),
  editor: { value: true },
  taskView: { value: null as object | null },
  fns: {
    showProjectWindow: vi.fn(),
    startSessionWindow: vi.fn(() => Promise.resolve()),
    setActiveSession: vi.fn(),
    saveExpandedSlugs: vi.fn(),
    restoreActiveTaskView: vi.fn(() => Promise.resolve()),
    showGridView: vi.fn(),
    onAppRestored: vi.fn(),
    revealSessionInProjects: vi.fn(),
    refreshSidebar: vi.fn(),
    loadProjects: vi.fn(() => Promise.resolve()),
    restorePersistedTerminalProcesses: vi.fn(() => Promise.resolve()),
    showSession: vi.fn(),
    selectSession: vi.fn(() => Promise.resolve()),
    openRawTerminalSession: vi.fn(),
    tellTerminalFailed: vi.fn(),
    loadFiles: vi.fn(() => Promise.resolve()),
    launchNewSession: vi.fn(),
    openSession: vi.fn(),
    openConversation: vi.fn(),
    openStartedSession: vi.fn(),
    restartForWindow: vi.fn(),
    runSessionsAction: vi.fn(),
    rememberedTab: vi.fn(() => 'sessions'),
    attachRunningSessions: vi.fn(() => Promise.resolve()),
    afterActiveSessionsPoll: vi.fn<(listener: (ids: string[]) => void) => void>(),
  },
}));

vi.mock('../../views/project-page/project-window', () => ({ showProjectWindow: mocks.fns.showProjectWindow }));
vi.mock('../../views/session-window/session-window', () => ({ startSessionWindow: mocks.fns.startSessionWindow }));
vi.mock('./core', () => ({ rememberedTab: mocks.fns.rememberedTab, saveExpandedSlugs: mocks.fns.saveExpandedSlugs, setActiveSession: mocks.fns.setActiveSession }));
vi.mock('../../views/task-runner/task-runner', () => ({ activeTaskView: () => mocks.taskView.value, restoreActiveTaskView: mocks.fns.restoreActiveTaskView }));
vi.mock('../../views/grid/grid-view', () => ({ showGridView: mocks.fns.showGridView }));
vi.mock('../../views/overview/overview', () => ({ onAppRestored: mocks.fns.onAppRestored }));
vi.mock('../../views/project-page/reveal', () => ({ revealSessionInProjects: mocks.fns.revealSessionInProjects }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: mocks.fns.refreshSidebar }));
vi.mock('./projects', () => ({ loadProjects: mocks.fns.loadProjects, restorePersistedTerminalProcesses: mocks.fns.restorePersistedTerminalProcesses }));
vi.mock('../../terminal/terminal-manager', () => ({ showSession: mocks.fns.showSession, persistedTerminalSessions: () => [] }));
vi.mock('../../views/session-window/host', () => ({ shadowSessionsInWindows: () => Promise.resolve([]) }));
vi.mock('../../views/stopped-session/stopped-session', () => ({ selectSession: mocks.fns.selectSession }));
vi.mock('../../views/dialogs/session-launch', () => ({ openRawTerminalSession: mocks.fns.openRawTerminalSession, tellTerminalFailed: mocks.fns.tellTerminalFailed }));
vi.mock('../../views/files/files-view', () => ({ loadFiles: mocks.fns.loadFiles }));
vi.mock('../../views/overview/actions', () => ({ runSessionsAction: mocks.fns.runSessionsAction }));
vi.mock('./restart-session', () => ({ restartForWindow: mocks.fns.restartForWindow }));
vi.mock('./attach-running', () => ({ attachRunningSessions: mocks.fns.attachRunningSessions }));
vi.mock('./running', () => ({ afterActiveSessionsPoll: mocks.fns.afterActiveSessionsPoll }));
vi.mock('./open-session', () => ({ launchNewSession: mocks.fns.launchNewSession, openSession: mocks.fns.openSession }));
vi.mock('../../views/activity/openers', () => ({ openConversation: mocks.fns.openConversation, openStartedSession: mocks.fns.openStartedSession }));
vi.mock('../page-vendors', () => ({ pageEditor: () => (mocks.editor.value ? { cmEditorPrefs: { sync: mocks.editorSync } } : null) }));

import { startInit } from './init';
import { app, openSessions, sessionMap, setProjectWindowInfo, setSessionWindowInfo } from './state';

type Callback = (...args: unknown[]) => unknown;
const callbacks = new Map<string, Callback>();
const fire = (name: string, ...args: unknown[]) => callbacks.get(name)?.(...args);
const syncs = { AccentColor: { sync: vi.fn() }, AppTheme: { sync: vi.fn() }, AppFont: { sync: vi.fn() } };
let getSetting: () => Promise<unknown>;
let withFiles = true;

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `
    <div id="sidebar"></div><div id="sidebar-content"></div>
    <button class="sidebar-tab" data-tab="projects"></button>`;
  callbacks.clear();
  for (const fn of Object.values(mocks.fns)) fn.mockClear();
  for (const part of Object.values(syncs)) part.sync.mockClear();
  mocks.editorSync.mockClear();
  mocks.editor.value = true;
  mocks.taskView.value = null;
  mocks.fns.rememberedTab.mockImplementation(() => 'sessions');
  mocks.fns.loadProjects.mockImplementation(() => Promise.resolve());
  getSetting = () => Promise.resolve({ sidebarWidth: 300, visibleSessionCount: 12, sessionMaxAgeDays: 7 });
  withFiles = true;
  setApiProxy((name) => {
    if (name === 'getSetting') return () => getSetting();
    if (name === 'onOpenedFilesChanged' && !withFiles) return undefined;
    return (callback: Callback) => {
      callbacks.set(name, callback);
    };
  });
  Object.assign(window, syncs);
  app.activeTab = 'sessions';
  app.activeSessionId = null;
  app.gridViewActive = false;
  app.visibleSessionCount = 10;
  app.sessionMaxAgeDays = 3;
  app.projectsChangedWhileAway = false;
  app.projectsChangedReason = 'sessions';
});

afterEach(() => {
  vi.useRealTimers();
  for (const name of ['AccentColor', 'AppTheme', 'AppFont']) Reflect.deleteProperty(window, name);
  openSessions.clear();
  sessionMap().clear();
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  document.body.innerHTML = '';
});

describe('the saved settings', () => {
  test('the saved theme, accent, fonts and editor choices are taken, and the sidebar and the lists take their size', async () => {
    startInit();
    await flush();
    for (const part of Object.values(syncs)) expect(part.sync).toHaveBeenCalledWith({ sidebarWidth: 300, visibleSessionCount: 12, sessionMaxAgeDays: 7 });
    expect(mocks.editorSync).toHaveBeenCalledTimes(1);
    expect(byId('sidebar').style.width).toBe('300px');
    expect(app.visibleSessionCount).toBe(12);
    expect(app.sessionMaxAgeDays).toBe(7);
  });

  test('settings without a size change nothing, none at all is an empty one, and a page without the theme scripts or the editor still starts', async () => {
    getSetting = () => Promise.resolve({});
    startInit();
    await flush();
    expect(app.visibleSessionCount).toBe(10);
    expect(byId('sidebar').style.width).toBe('');
    getSetting = () => Promise.resolve(null);
    startInit();
    await flush();
    expect(syncs.AccentColor.sync).toHaveBeenLastCalledWith({});
    expect(mocks.editorSync).toHaveBeenLastCalledWith({});
    Reflect.deleteProperty(window, 'AccentColor');
    mocks.editor.value = false;
    startInit();
    await flush();
    expect(syncs.AppTheme.sync).toHaveBeenLastCalledWith({});
  });
});

describe('a setting changed elsewhere', () => {
  const changed = (settings: unknown, touched: string[] | null) => fire('onGlobalSettingsChanged', { settings, changed: touched });

  test('each setting that was touched is followed where it applies, and the sidebar is read again for the ones that change its list', () => {
    startInit();
    changed({ visibleSessionCount: 20, sessionMaxAgeDays: 14, sidebarMessageCount: false }, ['visibleSessionCount', 'sessionMaxAgeDays', 'sidebarMessageCount']);
    expect([app.visibleSessionCount, app.sessionMaxAgeDays, app.hideSidebarMessageCount]).toEqual([20, 14, true]);
    expect(mocks.fns.refreshSidebar).toHaveBeenCalledTimes(1);
    changed({ accentColor: 'red' }, ['accentColor']);
    changed({ appTheme: 'dark' }, ['appTheme']);
    changed({ uiFont: 'x' }, ['uiFont']);
    changed({ codeFont: 'y' }, ['codeFont']);
    changed({ editorPrefs: {} }, ['editorPrefs']);
    expect(syncs.AccentColor.sync).toHaveBeenCalledWith({ accentColor: 'red' });
    expect(syncs.AppTheme.sync).toHaveBeenCalledWith({ appTheme: 'dark' });
    expect(syncs.AppFont.sync).toHaveBeenCalledTimes(2);
    expect(mocks.editorSync).toHaveBeenLastCalledWith({ editorPrefs: {} });
    changed({}, ['disabledHarnesses']);
    expect(mocks.fns.refreshSidebar).toHaveBeenCalledTimes(2);
  });

  test('a touched setting without a value, an untouched one, a missing list and a page without the editor change nothing', () => {
    startInit();
    changed({ visibleSessionCount: 0, sessionMaxAgeDays: 0 }, ['visibleSessionCount', 'sessionMaxAgeDays']);
    changed({ visibleSessionCount: 99 }, ['somethingElse']);
    changed(null, null);
    expect([app.visibleSessionCount, app.sessionMaxAgeDays]).toEqual([10, 3]);
    mocks.editor.value = false;
    changed({ editorPrefs: {} }, ['editorPrefs']);
    expect(mocks.editorSync).not.toHaveBeenCalled();
  });
});

describe('the start, once the projects are read', () => {
  test('a project window shows its project and a session window starts its session; neither restores the main window', async () => {
    setProjectWindowInfo({ projectId: 'p1' });
    startInit();
    await flush();
    expect(mocks.fns.showProjectWindow).toHaveBeenCalledTimes(1);
    expect(mocks.fns.restoreActiveTaskView).not.toHaveBeenCalled();
    expect(callbacks.has('onProjectWindowRun')).toBe(false);
    setProjectWindowInfo(null);
    setSessionWindowInfo({ sessionId: 's1' });
    callbacks.clear();
    startInit();
    await flush();
    expect(mocks.fns.startSessionWindow).toHaveBeenCalledTimes(1);
    expect(mocks.fns.onAppRestored).not.toHaveBeenCalled();
  });

  test('the main window opens the tab it was last in, and the task view and the raw terminals it had', async () => {
    mocks.fns.rememberedTab.mockImplementation(() => 'projects');
    const clicked = vi.fn();
    document.querySelector('.sidebar-tab')?.addEventListener('click', clicked);
    startInit();
    await flush();
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(mocks.fns.restoreActiveTaskView).toHaveBeenCalledTimes(1);
    expect(mocks.fns.restorePersistedTerminalProcesses).toHaveBeenCalledTimes(1);
    expect(mocks.fns.onAppRestored).toHaveBeenCalledTimes(1);
    expect(mocks.fns.showGridView).not.toHaveBeenCalled();
  });

  test('the running sessions get a terminal before the grid, and each poll after it attaches the ones it finds', async () => {
    app.gridViewActive = true;
    const order: string[] = [];
    mocks.fns.attachRunningSessions.mockImplementation(() => {
      order.push('attach');
      return Promise.resolve();
    });
    mocks.fns.showGridView.mockImplementation(() => {
      order.push('grid');
    });
    startInit();
    await flush();
    expect(order).toEqual(['attach', 'grid']);
    expect(mocks.fns.afterActiveSessionsPoll).toHaveBeenCalledTimes(1);
    must(mocks.fns.afterActiveSessionsPoll.mock.lastCall?.[0])(['a', 'b']);
    expect(mocks.fns.attachRunningSessions).toHaveBeenLastCalledWith(['a', 'b']);
    mocks.fns.attachRunningSessions.mockImplementation(() => Promise.resolve());
    mocks.fns.showGridView.mockReset();
  });

  test('the tab it is on already is not clicked, and a tab that has no button is not an error', async () => {
    startInit();
    await flush();
    mocks.fns.rememberedTab.mockImplementation(() => 'plans');
    startInit();
    await flush();
    expect(mocks.fns.onAppRestored).toHaveBeenCalledTimes(2);
  });

  test('the grid comes back when it was on and no task view is, and not otherwise', async () => {
    app.gridViewActive = true;
    startInit();
    await flush();
    expect(mocks.fns.showGridView).toHaveBeenCalledTimes(1);
    mocks.taskView.value = {};
    startInit();
    await flush();
    expect(mocks.fns.showGridView).toHaveBeenCalledTimes(1);
  });

  test('the active session comes back: its terminal when it runs, its messages when it does not, nothing when it was archived or is gone', async () => {
    app.activeSessionId = 'running';
    sessionMap().set('running', { sessionId: 'running' });
    openSessions.set('running', terminalEntry());
    startInit();
    await flush();
    expect(mocks.fns.showSession).toHaveBeenCalledWith('running');
    expect(mocks.fns.revealSessionInProjects).toHaveBeenCalledWith('running');

    app.activeSessionId = 'stopped';
    sessionMap().set('stopped', { sessionId: 'stopped' });
    startInit();
    await flush();
    expect(mocks.fns.selectSession).toHaveBeenCalledWith({ sessionId: 'stopped' });

    app.activeSessionId = 'archived';
    sessionMap().set('archived', { sessionId: 'archived', archived: true });
    startInit();
    await flush();
    expect(mocks.fns.setActiveSession).toHaveBeenCalledWith(null);
    mocks.fns.setActiveSession.mockClear();

    app.activeSessionId = 'gone';
    startInit();
    await flush();
    expect(mocks.fns.setActiveSession).toHaveBeenCalledWith(null);
  });
});

describe('a step of the restore that fails', () => {
  const failed = (...names: string[]) => {
    for (const name of names) expect(console.error).toHaveBeenCalledWith(`[page] step (${name})`, expect.any(Error));
  };

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('running sessions that cannot be attached are reported, and the grid and the Overview are still restored', async () => {
    app.gridViewActive = true;
    mocks.fns.attachRunningSessions.mockImplementationOnce(() => Promise.reject(new Error('no attach')));
    startInit();
    await flush();
    failed('running sessions');
    expect(mocks.fns.showGridView).toHaveBeenCalledTimes(1);
    expect(mocks.fns.onAppRestored).toHaveBeenCalledTimes(1);
  });

  test('a terminal that cannot be opened is reported, and the grid, the active session and the Overview are still restored', async () => {
    app.gridViewActive = true;
    app.activeSessionId = 'running';
    sessionMap().set('running', { sessionId: 'running' });
    openSessions.set('running', terminalEntry());
    mocks.fns.restorePersistedTerminalProcesses.mockImplementationOnce(() => Promise.reject(new Error('no pty')));
    startInit();
    await flush();
    failed('raw terminals');
    expect(mocks.fns.showGridView).toHaveBeenCalledTimes(1);
    expect(mocks.fns.showSession).toHaveBeenCalledWith('running');
    expect(mocks.fns.onAppRestored).toHaveBeenCalledTimes(1);
  });

  test('each step that throws leaves the ones after it to run, and the Overview is told in the end', async () => {
    app.activeSessionId = 'running';
    sessionMap().set('running', { sessionId: 'running' });
    openSessions.set('running', terminalEntry());
    mocks.fns.rememberedTab.mockImplementationOnce(() => {
      throw new Error('no tab');
    });
    mocks.fns.restoreActiveTaskView.mockImplementationOnce(() => Promise.reject(new Error('no task view')));
    mocks.fns.showSession.mockImplementationOnce(() => {
      throw new Error('no terminal');
    });
    startInit();
    await flush();
    failed('last tab', 'task view', 'active session');
    expect(mocks.fns.restorePersistedTerminalProcesses).toHaveBeenCalledTimes(1);
    expect(mocks.fns.onAppRestored).toHaveBeenCalledTimes(1);
  });

  test('projects that cannot be read are reported, and what needs them is left alone: the saved front session stays saved, and the Overview is still told', async () => {
    app.gridViewActive = true;
    app.activeSessionId = 'front';
    mocks.fns.loadProjects.mockImplementationOnce(() => Promise.reject(new Error('no projects')));
    mocks.fns.onAppRestored.mockImplementationOnce(() => {
      throw new Error('no overview');
    });
    startInit();
    await flush();
    failed('load the projects', 'overview');
    expect(mocks.fns.setActiveSession).not.toHaveBeenCalled();
    expect(app.activeSessionId).toBe('front');
    expect(mocks.fns.restoreActiveTaskView).not.toHaveBeenCalled();
    expect(mocks.fns.showGridView).not.toHaveBeenCalled();
    expect(mocks.fns.selectSession).not.toHaveBeenCalled();
    expect(mocks.fns.restorePersistedTerminalProcesses).toHaveBeenCalledTimes(1);
    expect(mocks.fns.onAppRestored).toHaveBeenCalledTimes(1);
  });

  test('a project window or a session window that fails to start is reported, and neither restores the main window', async () => {
    setProjectWindowInfo({ projectId: 'p1' });
    mocks.fns.showProjectWindow.mockImplementationOnce(() => {
      throw new Error('no project window');
    });
    startInit();
    await flush();
    failed('project window');
    setProjectWindowInfo(null);
    setSessionWindowInfo({ sessionId: 's1' });
    mocks.fns.startSessionWindow.mockImplementationOnce(() => Promise.reject(new Error('no session window')));
    startInit();
    await flush();
    failed('session window');
    expect(mocks.fns.onAppRestored).not.toHaveBeenCalled();
  });
});

describe('the sessions other windows and the system ask this one to open', () => {
  test('a project window runs one of the openers by name with its arguments, and what is not an opener or has no arguments is ignored', () => {
    startInit();
    fire('onProjectWindowRun', 'openSession', ['s1', 'x']);
    fire('onProjectWindowRun', 'selectSession', [{ sessionId: 's1' }]);
    fire('onProjectWindowRun', 'showSession', ['s1']);
    fire('onProjectWindowRun', 'launchNewSession', ['p', {}]);
    fire('onProjectWindowRun', 'openRawTerminalSession', ['/tmp']);
    for (const name of ['openConversation', 'openStartedSession', 'runSessionsAction'] as const) {
      fire('onProjectWindowRun', name, ['s2']);
      expect(mocks.fns[name]).toHaveBeenCalledWith('s2');
    }
    fire('onProjectWindowRun', 'restartSession', ['s1', { isShown: true }], 42);
    expect(mocks.fns.restartForWindow).toHaveBeenCalledWith('s1', { isShown: true }, 42);
    expect(mocks.fns.openSession).toHaveBeenCalledWith('s1', 'x');
    expect(mocks.fns.selectSession).toHaveBeenCalledWith({ sessionId: 's1' });
    expect(mocks.fns.showSession).toHaveBeenCalledWith('s1');
    expect(mocks.fns.launchNewSession).toHaveBeenCalledWith('p', {});
    expect(mocks.fns.openRawTerminalSession).toHaveBeenCalledWith('/tmp');
    fire('onProjectWindowRun', 'openSession', 'not a list');
    for (const name of ['toString', 'unknown']) fire('onProjectWindowRun', name, []);
    expect(mocks.fns.openSession).toHaveBeenCalledTimes(1);
  });

  test('a raw terminal a project window asked for is told to that window when it does not start, with the answer of the start', async () => {
    startInit();
    const session = { sessionId: 't1', projectPath: '/work' };
    const failed = { ok: false, error: 'no shell' };
    mocks.fns.openRawTerminalSession.mockResolvedValueOnce(failed);
    fire('onProjectWindowRun', 'openRawTerminalSession', [session, { show: false }], 42);
    expect(mocks.fns.tellTerminalFailed).not.toHaveBeenCalled();
    await flush();
    expect(mocks.fns.tellTerminalFailed).toHaveBeenCalledTimes(1);
    expect(mocks.fns.tellTerminalFailed).toHaveBeenCalledWith(42, session, failed, false);
    // The answer is whatever the start gave, and the one who tells decides whether it failed.
    mocks.fns.openRawTerminalSession.mockReturnValueOnce({ ok: true });
    fire('onProjectWindowRun', 'openRawTerminalSession', [session, { show: false }], 43);
    await flush();
    expect(mocks.fns.tellTerminalFailed).toHaveBeenLastCalledWith(43, session, { ok: true }, false);
  });

  test('a terminal that is shown here, which it is unless the project window said not to, shows its failure here: that window is told no reason', async () => {
    startInit();
    const session = { sessionId: 't1', projectPath: '/work' };
    const failed = { ok: false, error: 'no shell' };
    // What the project window gave: show true, no options, or options that are none.
    for (const [index, args] of [[session, { show: true }], [session], [session, null], [session, {}]].entries()) {
      mocks.fns.openRawTerminalSession.mockResolvedValueOnce(failed);
      fire('onProjectWindowRun', 'openRawTerminalSession', args, 50 + index);
      await flush();
      expect(mocks.fns.tellTerminalFailed).toHaveBeenLastCalledWith(50 + index, session, failed, true);
    }
    expect(mocks.fns.tellTerminalFailed).toHaveBeenCalledTimes(4);
  });

  test('the other openers, and what is not an opener, tell no window anything', async () => {
    startInit();
    fire('onProjectWindowRun', 'launchNewSession', [{ projectPath: '/work' }, {}], 42);
    fire('onProjectWindowRun', 'openSession', ['s1'], 42);
    fire('onProjectWindowRun', 'unknown', [], 42);
    await flush();
    expect(mocks.fns.tellTerminalFailed).not.toHaveBeenCalled();
  });

  test('a notification that was clicked selects the session, or shows it when it is only open', () => {
    startInit();
    sessionMap().set('known', { sessionId: 'known' });
    fire('onOpenSessionAlert', 'known');
    expect(mocks.fns.selectSession).toHaveBeenCalledWith({ sessionId: 'known' });
    openSessions.set('open', terminalEntry());
    fire('onOpenSessionAlert', 'open');
    expect(mocks.fns.showSession).toHaveBeenCalledWith('open');
    mocks.fns.showSession.mockClear();
    fire('onOpenSessionAlert', 'neither');
    expect(mocks.fns.showSession).not.toHaveBeenCalled();
  });

  test('a file opened from the system is loaded when the Files tab is in sight, and not when another tab is', () => {
    startInit();
    app.activeTab = 'memory';
    fire('onOpenedFilesChanged');
    expect(mocks.fns.loadFiles).toHaveBeenCalledWith({ keepSearch: true });
    mocks.fns.loadFiles.mockClear();
    app.activeTab = 'sessions';
    fire('onOpenedFilesChanged');
    expect(mocks.fns.loadFiles).not.toHaveBeenCalled();
  });

  test('a main process without the alert and the files events still starts', () => {
    withFiles = false;
    expect(() => startInit()).not.toThrow();
  });
});
