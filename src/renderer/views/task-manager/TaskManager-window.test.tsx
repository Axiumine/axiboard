// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's window of its own: its host (the names of the sessions, opening one in the main window) and the loop it starts.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ReactElement } from 'react';
import { api, GB, resetTaskManagerPage, sessionOwner, usage, usageWithout } from './controller.scenarios';
import type { Snapshot } from './controller';
import type { Owner, ProcessUsage } from './types';

vi.mock('./legacy', async () => (await import('./controller.scenarios')).legacyModule);
vi.mock('../../ui/overlay-target', async () => (await import('./controller.scenarios')).overlayModule);

import { renderTaskManagerWindow, standaloneHost, TaskManagerWindow } from './TaskManager';
import { DiskCard, MemoryCard } from './Summary';
import { GraphStore } from './graph-store';
import { LayoutStore } from './layout-store';
import { must } from '../../../../testing/must';

const windowApi = {
  getProjects: vi.fn<(includeArchived: boolean) => Promise<{ sessions?: { sessionId: string; name?: string }[] }[] | null>>(),
  openInMainWindow: vi.fn(),
};

beforeEach(() => {
  resetTaskManagerPage();
  vi.useFakeTimers();
  windowApi.getProjects.mockResolvedValue([{ sessions: [{ sessionId: 's1', name: 'Fix it' }] }, {}]);
  Object.assign(window.api, windowApi);
  document.body.innerHTML = '<div id="process-viewer-body"></div><span id="process-viewer-status"></span><button id="process-viewer-refresh"></button>';
});

afterEach(() => {
  vi.useRealTimers();
});

describe('standaloneHost', () => {
  test('names the sessions of every folder, reads them again every 20 s and opens an owner in the main window', async () => {
    const { host, dispose } = standaloneHost();
    expect(host.standalone).toBe(true);
    expect(host.sessionFor('s1')).toBeNull();
    await vi.advanceTimersByTimeAsync(0);
    expect(windowApi.getProjects).toHaveBeenCalledWith(false);
    expect(host.sessionFor('s1')).toEqual({ sessionId: 's1', name: 'Fix it' });
    expect(host.sessionFor('none')).toBeNull();
    windowApi.getProjects.mockResolvedValue([{ sessions: [{ sessionId: 's2', name: 'Other' }] }]);
    await vi.advanceTimersByTimeAsync(20000);
    expect(host.sessionFor('s1')).toBeNull();
    expect(host.sessionFor('s2')?.name).toBe('Other');
    host.openOwner({ kind: 'session', id: 's2' });
    expect(windowApi.openInMainWindow).toHaveBeenCalledWith({ kind: 'session', id: 's2' });
    const owner = sessionOwner('s2');
    expect(() => {
      host.stopRequested(owner);
      host.stopped(owner);
      host.forceStopped(owner);
    }).not.toThrow();
    dispose();
    windowApi.getProjects.mockClear();
    await vi.advanceTimersByTimeAsync(60000);
    expect(windowApi.getProjects).not.toHaveBeenCalled();
  });

  test('no answer from the projects, or an answer that fails, leaves the names as they were', async () => {
    const { host, dispose } = standaloneHost();
    await vi.advanceTimersByTimeAsync(0);
    windowApi.getProjects.mockResolvedValueOnce(null);
    await vi.advanceTimersByTimeAsync(20000);
    expect(host.sessionFor('s1')).toBeNull();
    windowApi.getProjects.mockResolvedValue([{ sessions: [{ sessionId: 's1', name: 'Back' }] }]);
    await vi.advanceTimersByTimeAsync(20000);
    windowApi.getProjects.mockRejectedValueOnce(new Error('no answer'));
    await vi.advanceTimersByTimeAsync(20000);
    expect(host.sessionFor('s1')?.name).toBe('Back');
    dispose();
  });
});

describe('TaskManagerWindow', () => {
  test('draws the body once the controller is there, measures at once and keeps asking', async () => {
    api.getProcessUsage.mockResolvedValue(usage([sessionOwner('s1', { found: true })]));
    const { container, unmount } = render(<TaskManagerWindow />);
    expect(container.querySelector('.pm-empty')?.textContent).toBe('Measuring…');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.getProcessUsage).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.pm-owner')).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(api.getProcessUsage).toHaveBeenCalledTimes(2);
    expect(document.getElementById('process-viewer-status')?.textContent).toMatch(/^Live · every 3s/);
    unmount();
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.getProcessUsage).toHaveBeenCalledTimes(2);
    windowApi.getProjects.mockClear();
    await vi.advanceTimersByTimeAsync(40000);
    expect(windowApi.getProjects).not.toHaveBeenCalled();
  });
});

describe('renderTaskManagerWindow', () => {
  test('loads the legacy page, empties its body, and draws the window there', async () => {
    const body = must(document.getElementById('process-viewer-body'));
    body.textContent = 'old';
    const env = { window: { document } };
    const loadLegacy = vi.fn(() => Promise.resolve(env));
    const renderReact = vi.fn<(element: ReactElement, options: Record<string, unknown>) => Promise<string>>(() => Promise.resolve('view'));
    const result = await renderTaskManagerWindow({ loadLegacy, renderReact }, { time: 1 });
    expect(result).toBe('view');
    expect(loadLegacy).toHaveBeenCalledWith({ time: 1, page: 'task-manager', scripts: ['action-icons.js', 'icons.js', 'session-config.js', 'utils.js'] });
    expect(body.textContent).toBe('');
    expect(renderReact).toHaveBeenCalledOnce();
    expect(renderReact.mock.calls.at(0)?.[1]).toEqual({ env, container: '#process-viewer-body', lexical: true });
    expect(renderReact.mock.calls.at(0)?.[0]?.type).toBe(TaskManagerWindow);
  });
});

describe('the memory card of a snapshot with no ring', () => {
  const snap = (extra: Partial<Snapshot> = {}): Snapshot => ({
    drawn: true,
    data: null,
    error: null,
    expanded: new Set(),
    stopAsked: new Set(),
    stopInFlight: new Set(),
    killAsked: new Set(),
    activeSlice: null,
    projectDisk: null,
    openLegend: new Set(),
    diskDirs: new Map(),
    mem: null,
    disk: null,
    layout: new LayoutStore(() => {}).snapshot(),
    graphs: new GraphStore(() => {}).snapshot(),
    ...extra,
  });
  const draw = (data: ProcessUsage, owners: Owner[] = []) =>
    render(
      <>
        <MemoryCard snap={snap()} data={{ ...data, owners }} />
        <DiskCard snap={snap()} data={{ ...data, owners }} />
      </>,
    );

  test('draws the card with an empty ring', () => {
    const { container } = draw(usage());
    expect(container.querySelector('.pm-card-mem')).not.toBeNull();
    expect(container.querySelectorAll('.pm-slice')).toHaveLength(0);
    expect(container.querySelector('.pm-card-disks')).toBeNull();
  });

  test('a computer that reports no disks has no disk card, two tasks are said in the plural', () => {
    const { container } = draw(usageWithout(['disks'], []), [sessionOwner('a', { rssBytes: GB }), { ...sessionOwner('b'), kind: 'task' }, { ...sessionOwner('c'), kind: 'task' }]);
    expect(container.querySelector('.pm-card-disks')).toBeNull();
    expect(container.querySelector('.pm-card-mem .pm-card-hint')?.textContent).toContain('1 session, 2 tasks');
  });
});
