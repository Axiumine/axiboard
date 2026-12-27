// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager in the main window: its host over the shell's state, the viewer set up on the page, and the islands that open it.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, resetTaskManagerPage, sessionOwner, taskOwner, usage } from './controller.scenarios';
import type { SessionInfo } from './types';

const shell = vi.hoisted(() => ({
  sessionMap: new Map<string, SessionInfo>(),
  pendingSessions: new Map<string, { session?: SessionInfo }>(),
  openSessions: new Map<string, unknown>(),
  activePtyIds: new Set<string>(),
  activeSessionId: null as string | null,
  gridViewActive: false,
  setActiveSession: vi.fn(),
  refreshSidebar: vi.fn(),
  selectSession: vi.fn(),
  showSession: vi.fn(),
  showTaskLog: vi.fn(),
  hideProjectChrome: vi.fn(),
  noteScreen: vi.fn(),
  reopenCoveredOverview: vi.fn(() => false),
}));

vi.mock('./legacy', async () => ({
  ...(await import('./controller.scenarios')).legacyModule,
  appGlobals: () => shell,
}));
vi.mock('../../ui/overlay-target', async () => (await import('./controller.scenarios')).overlayModule);
const withReveal = vi.hoisted(() =>
  vi.fn((_name: string, fn: () => void) => () => {
    fn();
  }),
);
vi.mock('../sidebar/reveal', () => ({ withReveal }));

import { mainWindowHost, ProcessViewerBody, setupProcessViewer } from './ProcessViewer';
import { must } from '../../../../testing/must';

const openOwners: ((owner: unknown) => void)[] = [];
const off = vi.fn();

beforeEach(() => {
  resetTaskManagerPage();
  vi.useFakeTimers();
  shell.sessionMap = new Map();
  shell.pendingSessions = new Map();
  shell.openSessions = new Map();
  shell.activePtyIds = new Set();
  shell.activeSessionId = null;
  shell.gridViewActive = false;
  for (const fn of [shell.setActiveSession, shell.refreshSidebar, shell.selectSession, shell.showSession, shell.showTaskLog, shell.hideProjectChrome, shell.noteScreen, off]) fn.mockClear();
  openOwners.length = 0;
  Object.assign(window.api, {
    onTaskManagerOpenOwner: vi.fn((listener: (owner: unknown) => void) => {
      openOwners.push(listener);
      return off;
    }),
  });
  document.body.insertAdjacentHTML('beforeend', '<span id="process-viewer-status"></span><button id="process-viewer-refresh"></button><button id="process-viewer-close"></button><div id="process-viewer-body"></div>');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('mainWindowHost', () => {
  test("a session is known from the shell's list, or from one that is starting", () => {
    const host = mainWindowHost();
    const known = { name: 'Known' };
    const starting = { name: 'Starting' };
    shell.sessionMap.set('a', known);
    shell.pendingSessions.set('b', { session: starting });
    shell.pendingSessions.set('c', {});
    expect(host.standalone).toBe(false);
    expect(host.sessionFor('a')).toBe(known);
    expect(host.sessionFor('b')).toBe(starting);
    expect(host.sessionFor('c')).toBeNull();
    expect(host.sessionFor('none')).toBeNull();
  });

  test('a task opens its output, a session opens by the shell, one with only a terminal shows the terminal, another nothing', () => {
    const host = mainWindowHost();
    host.openOwner({ kind: 'task', projectPath: '/work/a', label: 'build' });
    expect(shell.showTaskLog).toHaveBeenCalledWith('/work/a', 'build');
    const known = { name: 'Known' };
    shell.sessionMap.set('a', known);
    host.openOwner({ kind: 'session', id: 'a' });
    expect(shell.selectSession).toHaveBeenCalledWith(known);
    shell.openSessions.set('b', {});
    host.openOwner({ kind: 'session', id: 'b' });
    expect(shell.showSession).toHaveBeenCalledWith('b');
    host.openOwner({ kind: 'session', id: 'none' });
    expect(shell.showSession).toHaveBeenCalledTimes(1);
    expect(shell.selectSession).toHaveBeenCalledTimes(1);
  });

  test('a session asked to stop leaves the running ones, and the active session is closed unless the grid shows', () => {
    const host = mainWindowHost();
    shell.activePtyIds.add('a');
    shell.activeSessionId = 'a';
    host.stopRequested(sessionOwner('a'));
    expect(shell.activePtyIds.has('a')).toBe(false);
    expect(shell.setActiveSession).toHaveBeenCalledWith(null);
    shell.activeSessionId = 'b';
    host.stopRequested(sessionOwner('a'));
    shell.activeSessionId = 'a';
    shell.gridViewActive = true;
    host.stopRequested(sessionOwner('a'));
    expect(shell.setActiveSession).toHaveBeenCalledTimes(1);
    host.stopRequested(taskOwner('/work/a', 'build'));
    expect(shell.setActiveSession).toHaveBeenCalledTimes(1);
  });

  test('a session that stopped redraws the sidebar, a task does not', () => {
    const host = mainWindowHost();
    host.stopped(taskOwner('/work/a', 'build'));
    expect(shell.refreshSidebar).not.toHaveBeenCalled();
    host.stopped(sessionOwner('a'));
    expect(shell.refreshSidebar).toHaveBeenCalledOnce();
  });

  test('a session that was killed leaves the running ones and redraws the sidebar, a task does not', () => {
    const host = mainWindowHost();
    shell.activePtyIds.add('a');
    host.forceStopped(taskOwner('/work/a', 'build'));
    expect(shell.activePtyIds.has('a')).toBe(true);
    host.forceStopped(sessionOwner('a'));
    expect(shell.activePtyIds.has('a')).toBe(false);
    expect(shell.refreshSidebar).toHaveBeenCalledOnce();
  });
});

describe('setupProcessViewer', () => {
  test("makes the controller on the page, closes it from the close button and from the Task Manager's own window", () => {
    document.getElementById('process-viewer')?.setAttribute('style', 'display: flex');
    const { controller, dispose } = setupProcessViewer();
    expect(controller.isOpen()).toBe(true);
    must(document.getElementById('process-viewer-close')).click();
    expect(document.getElementById('process-viewer')?.style.display).toBe('none');
    shell.sessionMap.set('a', { name: 'A' });
    openOwners[0]?.({ kind: 'session', id: 'a' });
    expect(shell.selectSession).toHaveBeenCalledWith({ name: 'A' });
    dispose();
    expect(off).toHaveBeenCalledOnce();
    must(document.getElementById('process-viewer-close')).click();
    expect(shell.reopenCoveredOverview).toHaveBeenCalledTimes(1);
  });

  test('a page without the close button, or a preload without the subscription, is still set up', () => {
    document.getElementById('process-viewer-close')?.remove();
    (window.api as { onTaskManagerOpenOwner?: unknown }).onTaskManagerOpenOwner = undefined;
    const { dispose } = setupProcessViewer();
    expect(() => {
      dispose();
    }).not.toThrow();
  });

  test('a subscription that gives no way back is left as it is', () => {
    (window.api as { onTaskManagerOpenOwner?: unknown }).onTaskManagerOpenOwner = vi.fn();
    const { dispose } = setupProcessViewer();
    expect(() => {
      dispose();
    }).not.toThrow();
  });
});

describe('ProcessViewerBody', () => {
  test("draws the controller's snapshot", async () => {
    api.getProcessUsage.mockResolvedValue(usage([sessionOwner('a', { found: true })]));
    document.getElementById('process-viewer')?.setAttribute('style', 'display: flex');
    const { controller, dispose } = setupProcessViewer();
    const { container } = render(<ProcessViewerBody controller={controller} />);
    expect(container.innerHTML).toBe('');
    await act(async () => {
      controller.openViewer();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(container.querySelector('.pm-owner')).not.toBeNull();
    dispose();
  });
});
