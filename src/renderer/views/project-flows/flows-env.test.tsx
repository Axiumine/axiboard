// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's environment of the project flows: each name goes to the module that defines it, with the arguments it was
// called with and the answer it gave, looked up when used (the project helpers only exist once the page installs them).
import { describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => {
  const echo = (name: string) => vi.fn((...args: unknown[]) => ({ name, args }));
  return {
    loadProjects: echo('loadProjects'),
    pollActiveSessions: echo('pollActiveSessions'),
    forgetPersistedTerminalSession: echo('forgetPersistedTerminalSession'),
    forgetTerminalHistory: echo('forgetTerminalHistory'),
    persistTerminalSession: echo('persistTerminalSession'),
    showPromptDialog: echo('showPromptDialog'),
    gitGraphOpenDialog: echo('gitGraphOpenDialog'),
    leaveProjectViews: echo('leaveProjectViews'),
    shortPathLabel: echo('shortPathLabel'),
    pathBasename: echo('pathBasename'),
    renderProjectList: echo('renderProjectList'),
    lastAttachedFolder: echo('lastAttachedFolder'),
    schedulesForProject: echo('schedulesForProject'),
    isSessionRunning: echo('isSessionRunning'),
    helpers: {
      saveProjectsUi: echo('saveProjectsUi'),
      projectSessionsAll: echo('projectSessionsAll'),
      taskPseudoProject: echo('taskPseudoProject'),
      sessionTitle: echo('sessionTitle'),
      projectBranchName: echo('projectBranchName'),
      groupState: echo('groupState'),
      currentProjectTree: echo('currentProjectTree'),
    },
    ui: { selectedProjectId: 'p1' },
    placeholder: { id: 'placeholder' },
    sessions: new Map([['s1', { sessionId: 's1' }]]),
    pty: new Set(['s1']),
    busy: new Map([['s1', true]]),
    app: { activePtyIds: null as unknown as Set<string> },
  };
});
h.app.activePtyIds = h.pty;

vi.mock('../../app/shell/projects', () => ({ loadProjects: h.loadProjects }));
vi.mock('../../app/shell/running', () => ({ pollActiveSessions: h.pollActiveSessions }));
vi.mock('../../app/shell/state', () => ({ app: h.app, el: (name: string) => (name === 'placeholder' ? h.placeholder : null), sessionBusyState: h.busy, sessionMap: () => h.sessions }));
vi.mock('../../terminal/terminal-manager', () => ({
  forgetPersistedTerminalSession: h.forgetPersistedTerminalSession,
  forgetTerminalHistory: h.forgetTerminalHistory,
  persistTerminalSession: h.persistTerminalSession,
}));
vi.mock('../../ui/icons', () => ({ PICONS: { clock: (size: number) => `clock${size}` } }));
vi.mock('../../ui/prompt-dialog', () => ({ showPromptDialog: h.showPromptDialog }));
vi.mock('../git-graph/dialogs/dialogs', () => ({ gitGraphOpenDialog: h.gitGraphOpenDialog }));
vi.mock('../project-page/routing', () => ({ leaveProjectViews: h.leaveProjectViews }));
vi.mock('../project-page/settings', () => ({ shortPathLabel: h.shortPathLabel }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => h.helpers, projectsUi: () => h.ui }));
vi.mock('../projects/helpers', () => ({ pathBasename: h.pathBasename }));
vi.mock('../projects/list-render', () => ({ renderProjectList: h.renderProjectList }));
vi.mock('../projects/menus-items', () => ({ lastAttachedFolder: h.lastAttachedFolder }));
vi.mock('../schedules/schedules-model', () => ({ schedulesForProject: h.schedulesForProject }));
vi.mock('../sidebar/sessions/model', () => ({ isSessionRunning: h.isSessionRunning }));

import { pageFlowsEnv } from './flows-env';

describe('pageFlowsEnv', () => {
  test('the functions of the shell, the dialogs and the lists forward their arguments and give back the answer', () => {
    const project = { id: 'p1', name: 'Alpha' };
    expect(pageFlowsEnv.loadProjects()).toEqual({ name: 'loadProjects', args: [] });
    expect(pageFlowsEnv.pollActiveSessions()).toEqual({ name: 'pollActiveSessions', args: [] });
    expect(pageFlowsEnv.showPromptDialog({ title: 'T' })).toEqual({ name: 'showPromptDialog', args: [{ title: 'T' }] });
    const dialog = { title: 'D', bodyHtml: '' };
    expect(pageFlowsEnv.gitGraphOpenDialog(dialog)).toEqual({ name: 'gitGraphOpenDialog', args: [dialog] });
    pageFlowsEnv.leaveProjectViews();
    expect(h.leaveProjectViews).toHaveBeenCalledWith();
    pageFlowsEnv.renderProjectList();
    expect(h.renderProjectList).toHaveBeenCalledWith();
    expect(pageFlowsEnv.isSessionRunning('s1')).toEqual({ name: 'isSessionRunning', args: ['s1'] });
    expect(pageFlowsEnv.pathBasename('/demo/alpha')).toEqual({ name: 'pathBasename', args: ['/demo/alpha'] });
    expect(pageFlowsEnv.shortPathLabel('/demo/alpha')).toEqual({ name: 'shortPathLabel', args: ['/demo/alpha'] });
    expect(pageFlowsEnv.lastAttachedFolder(project)).toEqual({ name: 'lastAttachedFolder', args: [project] });
    expect(pageFlowsEnv.schedulesForProject(project)).toEqual({ name: 'schedulesForProject', args: [project] });
  });

  test('the terminal functions forward their arguments', () => {
    pageFlowsEnv.forgetTerminalHistory('s1');
    expect(h.forgetTerminalHistory).toHaveBeenCalledWith('s1');
    pageFlowsEnv.forgetPersistedTerminalSession('s1');
    expect(h.forgetPersistedTerminalSession).toHaveBeenCalledWith('s1');
    const session = { sessionId: 's1' };
    pageFlowsEnv.persistTerminalSession(session);
    expect(h.persistTerminalSession).toHaveBeenCalledWith(session);
  });

  test('the project helpers are looked up each time they are used', () => {
    const project = { id: 'p1', name: 'Alpha' };
    pageFlowsEnv.saveProjectsUi();
    expect(h.helpers.saveProjectsUi).toHaveBeenCalledWith();
    expect(pageFlowsEnv.projectSessionsAll(project)).toEqual({ name: 'projectSessionsAll', args: [project] });
    expect(pageFlowsEnv.sessionTitle({ sessionId: 's1' })).toEqual({ name: 'sessionTitle', args: [{ sessionId: 's1' }] });
    expect(pageFlowsEnv.projectBranchName(project)).toEqual({ name: 'projectBranchName', args: [project] });
    expect(pageFlowsEnv.groupState([])).toEqual({ name: 'groupState', args: [[]] });
    expect(pageFlowsEnv.currentProjectTree()).toEqual({ name: 'currentProjectTree', args: [] });
    expect(pageFlowsEnv.taskPseudoProject).toBe(h.helpers.taskPseudoProject);
  });

  test('the state is read when asked for', () => {
    expect(pageFlowsEnv.projectsUi).toBe(h.ui);
    expect(pageFlowsEnv.placeholder).toMatchObject({ id: 'placeholder' });
    expect(pageFlowsEnv.sessionMap).toBe(h.sessions);
    expect(pageFlowsEnv.activePtyIds).toBe(h.pty);
    expect(pageFlowsEnv.sessionBusyState).toBe(h.busy);
    expect(pageFlowsEnv.PICONS.clock(14)).toBe('clock14');
  });
});
