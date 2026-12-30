// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Task Manager reads from its page (legacy()) and from the main window (mainWindowCalls, appGlobals).
import { afterEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  setActiveSession: vi.fn(),
  refreshSidebar: vi.fn(),
  selectSession: vi.fn(() => Promise.resolve()),
  showSession: vi.fn(),
  showTaskLog: vi.fn(() => Promise.resolve()),
  hideProjectChrome: vi.fn(),
  noteScreen: vi.fn(),
  reopenCoveredOverview: vi.fn(() => true),
}));
vi.mock('../../app/shell/core', () => ({ setActiveSession: calls.setActiveSession }));
vi.mock('../../app/shell/sidebar-controls', () => ({ refreshSidebar: calls.refreshSidebar }));
vi.mock('../stopped-session/stopped-session', () => ({ selectSession: calls.selectSession }));
vi.mock('../../terminal/terminal-manager', () => ({ showSession: calls.showSession }));
vi.mock('../task-runner/task-runner', () => ({ showTaskLog: calls.showTaskLog }));
vi.mock('../project-page/routing', () => ({ hideProjectChrome: calls.hideProjectChrome }));
vi.mock('../../app/nav/note-screen', () => ({ noteScreen: calls.noteScreen }));
vi.mock('../overview/overview', () => ({ reopenCoveredOverview: calls.reopenCoveredOverview }));

import * as UsageChart from '../../../../shared/src/usage-chart';
import { app, openSessions, pendingSessions } from '../../app/shell/state';
import { ICONS } from '../../ui/icons';
import { LAUNCH_CLIS } from '../../ui/utils';
import { appGlobals, legacy, mainWindowCalls } from './legacy';
import { callsOf } from '../../../../testing/must';

afterEach(() => {
  vi.clearAllMocks();
  app.activeSessionId = null;
  app.gridViewActive = false;
});

describe('legacy', () => {
  it('hands over the shared usage chart, the icons and the launchers of the page', () => {
    const page = legacy();
    expect(page.UsageChart).toBe(UsageChart);
    expect(page.ICONS).toBe(ICONS);
    expect(page.LAUNCH_CLIS).toBe(LAUNCH_CLIS);
    expect(page.shortProjectPath('/some/where')).toContain('where');
    expect(typeof page.harnessLabel('claude')).toBe('string');
    expect(page.cliIconClass('codex')).toBe('codex-icon');
    expect(page.harnessIcon('claude', 12, 'cls')).toContain('cls');
    expect(page.harnessLabel('codex')).toBe('Codex');
  });

  it('cleans a display name, and gives an empty text for no name', () => {
    const page = legacy();
    expect(page.cleanDisplayName('Implement the following plan:   Add <b>tests</b>  ')).toBe('Add tests');
    expect(page.cleanDisplayName(undefined)).toBe('');
    expect(page.cleanDisplayName('')).toBe('');
  });
});

describe('mainWindowCalls', () => {
  it('passes each call on to the main window function of its name', () => {
    mainWindowCalls.setActiveSession('s1');
    mainWindowCalls.setActiveSession(null);
    mainWindowCalls.refreshSidebar();
    mainWindowCalls.selectSession({ name: 'n' });
    mainWindowCalls.showSession('s2');
    mainWindowCalls.showTaskLog('/p', 'dev');
    mainWindowCalls.hideProjectChrome();
    mainWindowCalls.noteScreen();
    expect(mainWindowCalls.reopenCoveredOverview()).toBe(true);
    expect(callsOf(calls.setActiveSession)).toEqual([['s1'], [null]]);
    expect(calls.refreshSidebar).toHaveBeenCalledTimes(1);
    expect(calls.selectSession).toHaveBeenCalledWith({ name: 'n' });
    expect(calls.showSession).toHaveBeenCalledWith('s2');
    expect(calls.showTaskLog).toHaveBeenCalledWith('/p', 'dev');
    expect(calls.hideProjectChrome).toHaveBeenCalledTimes(1);
    expect(calls.noteScreen).toHaveBeenCalledTimes(1);
    expect(calls.reopenCoveredOverview).toHaveBeenCalledTimes(1);
  });
});

describe('appGlobals', () => {
  it('reads the state of the app when it is called, and carries the main window calls', () => {
    const quiet = appGlobals();
    expect([quiet.activeSessionId, quiet.gridViewActive]).toEqual([null, false]);
    app.activeSessionId = 'sess-1';
    app.gridViewActive = true;
    const busy = appGlobals();
    expect([busy.activeSessionId, busy.gridViewActive]).toEqual(['sess-1', true]);
    expect(busy.openSessions).toBe(openSessions);
    expect(busy.pendingSessions).toBe(pendingSessions);
    expect(busy.activePtyIds).toBe(app.activePtyIds);
    expect(busy.sessionMap).toBeInstanceOf(Map);
    busy.showSession('s9');
    expect(calls.showSession).toHaveBeenCalledWith('s9');
  });

  it('has no active session when the app holds none of its own', () => {
    Reflect.set(app, 'activeSessionId', undefined);
    expect(appGlobals().activeSessionId).toBeNull();
  });
});
