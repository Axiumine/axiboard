// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// env.ts: what the project helpers read of the rest of the page. Every module it reaches is a set of spies that answer with their own
// name and the arguments they got (state is a marker of its own), so each property is proven to read, or to call, the module that
// defines it, at the time it is used.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const world = vi.hoisted(() => {
  const spy = (name: string) => vi.fn((...args: unknown[]) => ({ name, args }));
  const table = (...names: string[]): Record<string, ReturnType<typeof spy>> => Object.fromEntries(names.map((name) => [name, spy(name)]));
  const app = {
    cachedProjectTree: { marker: 'tree' },
    cachedProjectTreeAll: { marker: 'treeAll' },
    showArchived: true,
    hideSidebarMessageCount: true,
    searchMatchIds: new Set(['m']),
    activeSessionId: 's1',
    activePtyIds: new Set(['pty']),
  };
  const state = {
    attentionSessions: new Set(['a']),
    responseReadySessions: new Set(['r']),
    sessionBusyState: new Map([['b', true]]),
    sessionSubagentState: new Map([['c', true]]),
    openSessions: new Map([['o', {}]]),
    tasksByPath: new Map([['t', {}]]),
    sessions: new Map([['s', {}]]),
    bridge: { bringTo: vi.fn() },
    ui: { marker: 'ui' },
    projectWindow: vi.fn(() => null),
    sessionWindow: vi.fn(() => null),
  };
  const values = {
    noteScreen: vi.fn(),
    stoppedSessionShown: vi.fn(),
    schedulesForProject: vi.fn(),
    scheduleChipHtml: vi.fn(),
    refreshSessionsBar: vi.fn(),
    isDismissibleSession: vi.fn(),
    renderJsonlText: vi.fn(),
    PICONS: { marker: 'icons' },
  };
  return { spy, table, app, state, values };
});

vi.mock('../../app/nav/note-screen', () => ({ noteScreen: world.values.noteScreen }));
vi.mock('../../app/shell/projects', () => world.table('loadProjects'));
vi.mock('../../app/shell/running', () => ({ ...world.table('confirmAndStopSession', 'dismissSession', 'pollActiveSessions'), isDismissibleSession: world.values.isDismissibleSession }));
vi.mock('../../app/shell/state', () => ({
  app: world.app,
  attentionSessions: world.state.attentionSessions,
  openSessions: world.state.openSessions,
  responseReadySessions: world.state.responseReadySessions,
  sessionBusyState: world.state.sessionBusyState,
  sessionMap: () => world.state.sessions,
  sessionSubagentState: world.state.sessionSubagentState,
  projectWindow: world.state.projectWindow,
  sessionWindow: world.state.sessionWindow,
}));
vi.mock('../../app/shell/status-bar', () => world.table('paintSessionMemory', 'sessionMemoryElement'));
vi.mock('../../app/shell/activity', () => world.table('sessionEventTime'));
vi.mock('../../../../shared/src/snooze', () => world.table('projectWokeAt'));
vi.mock('../../terminal/terminal-manager', () => world.table('forgetTerminalHistory', 'showSession'));
vi.mock('../../ui/icons', () => ({ PICONS: world.values.PICONS }));
vi.mock('../../ui/context-menu', () => world.table('showContextMenu'));
vi.mock('../files/files-view', () => world.table('openFileInWindow'));
vi.mock('../project-page/routing', () => world.table('refreshProjectViews'));
vi.mock('../schedules/schedules-model', () => ({ schedulesForProject: world.values.schedulesForProject, scheduleChipHtml: world.values.scheduleChipHtml }));
vi.mock('../sessions-tab/sessions-tab', () => ({ refreshSessionsBar: world.values.refreshSessionsBar }));
vi.mock('../sidebar/sessions/actions', () => world.table('toggleSessionStar'));
vi.mock('../sidebar/sessions/model', () => world.table('isSessionRunning', 'sessionStarColor', 'starIconSvg'));
vi.mock('../sidebar/two-windows', () => ({ currentSidebarBridge: () => world.state.bridge }));
vi.mock('../stopped-session/stopped-session', () => ({ ...world.table('selectSession', 'showStoppedSession'), stoppedSessionShown: world.values.stoppedSessionShown }));
vi.mock('../task-runner/task-runner', () => ({ tasksByPath: world.state.tasksByPath }));
vi.mock('../transcript/text', () => ({ renderJsonlText: world.values.renderJsonlText }));
vi.mock('../dialogs/session-launch', () => world.table('resolveDefaultSessionOptions'));
vi.mock('../project-flows/island', () => ({ projectFlows: () => world.table('projectSnoozedKey') }));
vi.mock('./helpers-island', () => ({ projectsUi: () => world.state.ui }));
vi.mock('./list-rows', () => world.table('applyProjectSubline', 'syncProjectSide'));
vi.mock('./drawers-render', () => world.table('refreshProjectDrawers'));
vi.mock('./list-render', () => world.table('renderProjectList'));
vi.mock('./menus-items', () => world.table('forkSessionInPlace', 'sessionMenuItems', 'showNewSessionMenu'));
vi.mock('../../app/shell/open-session', () => world.table('launchNewSession'));

import { noteScreenOfThisWindow, pageHelpersEnv } from './env';
import { unchecked } from '../../../../testing/stand-in';
import { fieldsOf } from '../../../common/unknown-values';

const env = fieldsOf(pageHelpersEnv);
const descriptors = Object.entries(Object.getOwnPropertyDescriptors(pageHelpersEnv));
const reads = descriptors.filter(([, descriptor]) => descriptor.get !== undefined).map(([name]) => name);
const calls = descriptors.filter(([name, descriptor]) => descriptor.get === undefined && typeof env[name] === 'function').map(([name]) => name);

/** What each property that is read stands for in the page. */
const expectedReads: Record<string, unknown> = {
  cachedProjectTree: world.app.cachedProjectTree,
  cachedProjectTreeAll: world.app.cachedProjectTreeAll,
  showArchived: true,
  hideSidebarMessageCount: true,
  searchMatchIds: world.app.searchMatchIds,
  activeSessionId: 's1',
  activePtyIds: world.app.activePtyIds,
  attentionSessions: world.state.attentionSessions,
  responseReadySessions: world.state.responseReadySessions,
  sessionBusyState: world.state.sessionBusyState,
  sessionSubagentState: world.state.sessionSubagentState,
  openSessions: world.state.openSessions,
  tasksByPath: world.state.tasksByPath,
  sidebarBridge: world.state.bridge,
  projectsUi: world.state.ui,
  PICONS: world.values.PICONS,
  sessionMap: world.state.sessions,
  noteScreen: world.values.noteScreen,
  stoppedSessionShown: world.values.stoppedSessionShown,
  schedulesForProject: world.values.schedulesForProject,
  scheduleChipHtml: world.values.scheduleChipHtml,
  refreshSessionsBar: world.values.refreshSessionsBar,
  isDismissibleSession: world.values.isDismissibleSession,
  renderJsonlText: world.values.renderJsonlText,
};

beforeEach(() => {
  world.state.projectWindow.mockReturnValue(null);
  world.state.sessionWindow.mockReturnValue(null);
});

describe('pageHelpersEnv', () => {
  test('has the properties the tests expect', () => {
    expect(reads.toSorted((a, b) => a.localeCompare(b))).toEqual(Object.keys(expectedReads).toSorted((a, b) => a.localeCompare(b)));
    expect(calls.length).toBeGreaterThan(20);
  });

  test.each(Object.entries(expectedReads))('%s is read from the page when it is used', (name, expected) => {
    expect(env[name]).toBe(expected);
  });

  test.each(calls.filter((name) => name !== 'forgetTerminalHistory'))('%s calls the function of its name with the arguments it declares', (name) => {
    const call = unchecked<(...args: unknown[]) => unknown>(env[name]);
    const given = ['first', 2, 'third'].slice(0, call.length);
    expect(call(...given)).toEqual({ name, args: given });
  });

  test('forgetTerminalHistory forgets the history of the session and answers nothing', async () => {
    const { forgetTerminalHistory } = await import('../../terminal/terminal-manager');
    expect(pageHelpersEnv.forgetTerminalHistory('s1')).toBeUndefined();
    expect(forgetTerminalHistory).toHaveBeenCalledWith('s1');
  });
});

describe('noteScreenOfThisWindow', () => {
  test("is the mouse's back button in the main window only", () => {
    expect(noteScreenOfThisWindow()).toBe(world.values.noteScreen);
    world.state.projectWindow.mockReturnValue(unchecked({ projectId: 'p' }));
    expect(noteScreenOfThisWindow()).toBeUndefined();
    world.state.projectWindow.mockReturnValue(null);
    world.state.sessionWindow.mockReturnValue(unchecked({ sessionId: 's' }));
    expect(noteScreenOfThisWindow()).toBeUndefined();
  });
});
