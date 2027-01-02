// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions list asks of the page: each entry reads the shell's state or calls the module that owns the function.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const m = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    app: {
      activePtyIds: new Set<string>(),
      activeSessionId: null as string | null,
      searchMatchIds: null as Set<string> | null,
      sessionListPrefs: {},
      visibleSessionCount: 0,
      sessionMaxAgeDays: 0,
      cachedProjects: [] as unknown[],
      cachedAllProjects: [] as unknown[],
      sortedOrder: [] as unknown[],
    },
    sessionMapValue: new Map<string, unknown>(),
    elValue: {},
    settings: null as null | { openSettingsViewer: ReturnType<typeof vi.fn> },
    helpers: {
      currentLaunchIndex: vi.fn(() => 'launch-index'),
      projectRootLabel: fn(),
      projectFolderMode: fn(),
      projectForSession: fn(),
      launchChipHtml: fn(),
      launchMenuItems: fn(),
      sessionActivity: vi.fn(() => 'running'),
      trackTagHtml: vi.fn(() => 'track-tag'),
    },
    withRevealCalls: [] as string[],
    core: { getExpandedSlugs: vi.fn(() => new Set(['x'])), saveExpandedSlugs: fn() },
    activity: { clearUnread: fn(), markUnread: fn() },
    projects: { loadProjects: vi.fn(() => 'loaded') },
    running: { confirmAndStopSession: fn(), dismissSession: fn(), isDismissibleSession: fn(), pollActiveSessions: vi.fn(() => 'polled') },
    controls: { leaveOutOfSearch: fn(), refreshSidebar: fn() },
    state: {
      attentionSessions: new Set(['att']),
      openSessions: new Map([['o', {}]]),
      pendingSessions: new Map([['p', {}]]),
      responseReadySessions: new Set(['rr']),
      sessionBusyState: new Map([['b', true]]),
      sessionSubagentState: new Map([['s', true]]),
    },
    statusBar: { paintSessionMemory: fn(), sessionMemoryElement: vi.fn(() => 'memory-element') },
    terminal: { forgetTerminalHistory: fn() },
    menu: { showContextMenu: fn() },
    dialogs: { showContinueDialog: fn(), showResumeSessionDialog: fn() },
    popover: { showNewSessionPopover: fn() },
    launch: { forkSession: fn() },
    stopped: { selectSession: fn() },
    move: { showMovePopover: fn() },
    schedules: { decorateScheduleButton: fn(), scheduleChipHtml: fn(), schedulesForFolder: vi.fn(() => ['schedule']), showFolderScheduleMenu: fn() },
    runner: { createProjectTaskButton: fn(), showTaskPopover: fn() },
    viewer: { showJsonlViewer: fn() },
  };
});

vi.mock('../../../app/shell/core', () => m.core);
vi.mock('../../../app/shell/activity', () => m.activity);
vi.mock('../../../app/shell/projects', () => m.projects);
vi.mock('../../../app/shell/running', () => m.running);
vi.mock('../../../app/shell/sidebar-controls', () => m.controls);
vi.mock('../../../app/shell/state', () => ({ ...m.state, app: m.app, el: () => m.elValue, sessionMap: () => m.sessionMapValue }));
vi.mock('../../../app/shell/status-bar', () => m.statusBar);
vi.mock('../../../terminal/terminal-manager', () => m.terminal);
vi.mock('../../../ui/context-menu', () => m.menu);
vi.mock('../../dialogs/dialogs', () => m.dialogs);
vi.mock('../../dialogs/new-session-popover', () => m.popover);
vi.mock('../../dialogs/session-launch', () => m.launch);
vi.mock('../../settings/SettingsPanel', () => ({ settingsMain: () => m.settings }));
vi.mock('../../stopped-session/stopped-session', () => m.stopped);
vi.mock('../../project-page/move-popover', () => m.move);
const grouped = vi.hoisted(() => ({ mode: undefined as string | undefined }));
vi.mock('../../projects/helpers-island', () => ({ projectHelpers: () => m.helpers, projectsUiIfAny: () => (grouped.mode ? { groupMode: grouped.mode } : null) }));
vi.mock('../../projects/drawers-model', () => ({
  groupAllSessions: (sessions: unknown[], mode: string, trackName: (session: unknown) => string) => sessions.map((session) => ({ title: `${mode}: ${trackName(session)}`, sessions: [session] })),
}));
vi.mock('../../schedules/schedule-menus', () => m.schedules);
vi.mock('../../schedules/schedules-model', () => m.schedules);
vi.mock('../../task-runner/task-runner', () => m.runner);
vi.mock('../../transcript/viewer', () => m.viewer);
vi.mock('../reveal', () => ({
  withReveal:
    (name: string, fn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => {
      m.withRevealCalls.push(name);
      return fn(...args);
    },
}));

import { env } from './env';
import { timeOf } from '../../../ui/utils';
import { unchecked } from '../../../../../testing/stand-in';

beforeEach(() => {
  m.withRevealCalls.length = 0;
  m.settings = null;
  Object.assign(m.app, {
    activePtyIds: new Set(['pty']),
    activeSessionId: 'active',
    searchMatchIds: null,
    sessionListPrefs: { order: 'recent' },
    visibleSessionCount: 7,
    sessionMaxAgeDays: 3,
    hideSidebarMessageCount: true,
    cachedProjects: ['shown'],
    cachedAllProjects: ['all'],
    sortedOrder: [],
  });
});

describe('the state of the shell', () => {
  test('each entry reads what the shell holds when it is asked', () => {
    expect(env.activePtyIds).toBe(m.app.activePtyIds);
    expect(env.pendingSessions).toBe(m.state.pendingSessions);
    expect(env.attentionSessions).toBe(m.state.attentionSessions);
    expect(env.responseReadySessions).toBe(m.state.responseReadySessions);
    expect(env.sessionBusyState).toBe(m.state.sessionBusyState);
    expect(env.sessionSubagentState).toBe(m.state.sessionSubagentState);
    expect(env.sessionMap).toBe(m.sessionMapValue);
    expect(env.openSessions).toBe(m.state.openSessions);
    expect(env.activeSessionId).toBe('active');
    expect(env.searchMatchIds).toBeNull();
    expect(env.sessionListPrefs).toBe(m.app.sessionListPrefs);
    expect(env.visibleSessionCount).toBe(7);
    expect(env.sessionMaxAgeDays).toBe(3);
    expect(env.hideSidebarMessageCount).toBe(true);
    expect(env.cachedProjects).toBe(m.app.cachedProjects);
    expect(env.cachedAllProjects).toBe(m.app.cachedAllProjects);
    expect(env.sidebarContent).toBe(m.elValue);
  });

  test('a change of the shell shows at once', () => {
    m.app.activeSessionId = 'other';
    expect(env.activeSessionId).toBe('other');
  });

  test("the sorted order is the shell's, and can be assigned", () => {
    const order = [{ projectPath: '/p', itemIds: ['si-a'] }];
    env.sortedOrder = order;
    expect(m.app.sortedOrder).toBe(order);
    expect(env.sortedOrder).toBe(order);
  });
});

describe("the shell's functions", () => {
  test("slugs, refresh, unread marks, loading and polling are the shell's calls", () => {
    expect([...env.getExpandedSlugs()]).toEqual(['x']);
    env.saveExpandedSlugs();
    expect(m.core.saveExpandedSlugs).toHaveBeenCalledOnce();
    env.refreshSidebar({ resort: true, reason: 'why' });
    expect(m.controls.refreshSidebar).toHaveBeenCalledWith({ resort: true, reason: 'why' });
    env.leaveOutOfSearch({ sessionId: 's' });
    expect(m.controls.leaveOutOfSearch).toHaveBeenCalledWith({ sessionId: 's' });
    env.markUnread('a');
    env.clearUnread('b');
    expect(m.activity.markUnread).toHaveBeenCalledWith('a');
    expect(m.activity.clearUnread).toHaveBeenCalledWith('b');
    expect(env.loadProjects()).toBe('loaded');
    expect(env.pollActiveSessions()).toBe('polled');
    expect(env.sessionMemoryElement('s')).toBe('memory-element');
    expect(m.statusBar.sessionMemoryElement).toHaveBeenCalledWith('s');
    const element = document.createElement('span');
    env.paintSessionMemory(element);
    expect(m.statusBar.paintSessionMemory).toHaveBeenCalledWith(element);
    env.forgetTerminalHistory('s');
    expect(m.terminal.forgetTerminalHistory).toHaveBeenCalledWith('s');
  });
});

describe('the dialogs, viewers and menus a row opens', () => {
  const session = { sessionId: 's' };
  const folder = { projectPath: '/p', sessions: [] };
  const anchor = document.createElement('button');

  test('each call goes to the module that owns it, with its arguments', () => {
    env.selectSession(session);
    expect(m.stopped.selectSession).toHaveBeenCalledWith(session);
    env.confirmAndStopSession('s');
    expect(m.running.confirmAndStopSession).toHaveBeenCalledWith('s');
    env.showNewSessionPopover(folder, anchor);
    expect(m.popover.showNewSessionPopover).toHaveBeenCalledWith(folder, anchor);
    env.showTaskPopover(folder, anchor);
    expect(m.runner.showTaskPopover).toHaveBeenCalledWith(folder, anchor);
    env.showFolderScheduleMenu('/p', anchor);
    expect(m.schedules.showFolderScheduleMenu).toHaveBeenCalledWith('/p', anchor);
    env.showResumeSessionDialog(session);
    expect(m.dialogs.showResumeSessionDialog).toHaveBeenCalledWith(session);
    env.showMovePopover(session, anchor);
    expect(m.move.showMovePopover).toHaveBeenCalledWith(session, anchor);
    env.dismissSession('s');
    expect(m.running.dismissSession).toHaveBeenCalledWith('s');
    const items = [{ label: 'x' }];
    env.showContextMenu(items, { anchor });
    expect(m.menu.showContextMenu).toHaveBeenCalledWith(items, { anchor });
    env.createProjectTaskButton(folder, true);
    expect(m.runner.createProjectTaskButton).toHaveBeenCalledWith(folder, true);
    const button = document.createElement('button');
    env.decorateScheduleButton(button, ['a']);
    expect(m.schedules.decorateScheduleButton).toHaveBeenCalledWith(button, ['a']);
    expect(env.schedulesForFolder('/p')).toEqual(['schedule']);
    expect(env.currentLaunchIndex()).toBe('launch-index');
  });

  test('the openers from the detached sidebar bring the main window forward first', () => {
    env.showJsonlViewer(session);
    expect(m.viewer.showJsonlViewer).toHaveBeenCalledWith(session);
    env.forkSession(session, folder);
    expect(m.launch.forkSession).toHaveBeenCalledWith(session, folder);
    env.showContinueDialog(session);
    expect(m.dialogs.showContinueDialog).toHaveBeenCalledWith('s', undefined, undefined);
    expect(m.withRevealCalls).toEqual(['showJsonlViewer', 'forkSession', 'showContinueDialog']);
  });

  test('the settings open through the Settings controller of the main window', () => {
    m.settings = { openSettingsViewer: vi.fn(() => 'opened') };
    expect(env.openSettingsViewer('project', '/p')).toBe('opened');
    expect(m.settings.openSettingsViewer).toHaveBeenCalledWith('project', '/p');
  });

  test('outside the main window there is no settings to open', () => {
    expect(() => env.openSettingsViewer('project', '/p')).toThrow(new ReferenceError('openSettingsViewer is not defined'));
  });
});

test("the functions the legacy code guarded are the page's own, read when used", () => {
  expect(env.projectRootLabel).toBe(m.helpers.projectRootLabel);
  expect(env.projectFolderMode).toBe(m.helpers.projectFolderMode);
  expect(env.projectForSession).toBe(m.helpers.projectForSession);
  expect(env.isDismissibleSession).toBe(m.running.isDismissibleSession);
  expect(env.scheduleChipHtml).toBe(m.schedules.scheduleChipHtml);
  expect(env.launchChipHtml).toBe(m.helpers.launchChipHtml);
  expect(env.launchMenuItems).toBe(m.helpers.launchMenuItems);
});

test("a row says what its session is doing and its track, from the projects' helpers", () => {
  const project = { tracks: [{ id: 't1', name: 'Checkout' }] };
  m.helpers.projectForSession.mockReturnValue({ project });
  expect(env.sessionActivity(unchecked<never>({ sessionId: 'a' }))).toBe('running');
  expect(env.trackTagHtml(unchecked<never>({ sessionId: 'a', trackId: 't1' }))).toBe('track-tag');
  expect(m.helpers.trackTagHtml).toHaveBeenCalledWith(project, project.tracks[0]);
  expect(env.trackTagHtml(unchecked<never>({ sessionId: 'b' }))).toBe('');
  m.helpers.projectForSession.mockReturnValue(null);
  expect(env.trackTagHtml(unchecked<never>({ sessionId: 'c', trackId: 't1' }))).toBe('');
});

test('a session time reads as the Date constructor does: null is the epoch, none is invalid', () => {
  expect(timeOf('2026-01-02T03:04:05.000Z').toISOString()).toBe('2026-01-02T03:04:05.000Z');
  expect(timeOf(null).getTime()).toBe(0);
  expect(timeOf(undefined).getTime()).toBeNaN();
});

test('the grouping chosen names the track of each session; a list of folders is by time already', () => {
  expect(env.grouping('flat')).toBeNull();
  grouped.mode = 'time';
  expect(env.grouping('folder')).toBeNull();
  expect(env.grouping('flat')).not.toBeNull();
  grouped.mode = 'track';
  m.helpers.projectForSession.mockReturnValueOnce({ project: { tracks: [{ id: 't1', name: 'Checkout' }] } });
  const titles = env
    .grouping('worktree')?.(unchecked<never>([{ sessionId: 'a', trackId: 't1' }, { sessionId: 'b' }]))
    .map((group) => group.title);
  expect(titles).toEqual(['track: Checkout', 'track: General']);
  grouped.mode = undefined;
});
