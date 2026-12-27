// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Task Manager's buttons do: stop, force kill and end a process, open an owner, the legend, "Measure again", and the viewer's own page.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, byId, diskUsage, hostOf, MB, page, proc, resetTaskManagerPage, sessionOwner, taskOwner, usage, viewerElements } from './controller.scenarios';
import type { ProjectDisk, TaskManagerHost } from './types';
import { partly } from '../../../../testing/stand-in';

vi.mock('./legacy', async () => (await import('./controller.scenarios')).legacyModule);
vi.mock('../../ui/overlay-target', async () => (await import('./controller.scenarios')).overlayModule);

import { TaskManagerController } from './controller';

const makeController = (host: TaskManagerHost = hostOf()) => new TaskManagerController(host, viewerElements());

beforeEach(() => {
  resetTaskManagerPage();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
});

describe('stopOwner', () => {
  test('after a question that says what ends, it asks main to stop, tells the host and measures again', async () => {
    const host = hostOf({ s1: { name: 'Fix it' } }, true);
    const controller = makeController(host);
    const owner = sessionOwner('s1', { rssBytes: 3 * MB, processCount: 1 });
    await controller.stopOwner(owner);
    expect(page.confirmOnTarget).toHaveBeenCalledWith(expect.stringContaining('Stop the session “Fix it”?'));
    expect(page.confirmOnTarget.mock.calls.at(0)?.[0]).toContain('It uses 3 MB across 1 process.');
    expect(api.stopOwner).toHaveBeenCalledWith({ kind: 'session', id: 's1' });
    expect(host.calls.stopRequested).toHaveBeenCalledWith(owner);
    expect(host.calls.stopped).toHaveBeenCalledWith(owner);
    await vi.advanceTimersByTimeAsync(0);
    expect([...controller.getSnapshot().stopAsked]).toEqual(['session:s1']);
    expect(controller.getSnapshot().stopInFlight.size).toBe(0);
    expect(api.getProcessUsage).toHaveBeenCalled();
  });

  test('a task, and several processes', async () => {
    const controller = makeController(hostOf({}, true));
    await controller.stopOwner(taskOwner('/work/a', 'build', { processCount: 3 }));
    expect(page.confirmOnTarget.mock.calls.at(0)?.[0]).toContain('Stop the task “build”?');
    expect(page.confirmOnTarget.mock.calls.at(0)?.[0]).toContain('across 3 processes.');
    expect(api.stopOwner).toHaveBeenCalledWith({ kind: 'task', projectPath: '/work/a', label: 'build' });
  });

  test('the answer no changes nothing', async () => {
    page.confirm = false;
    const host = hostOf({}, true);
    await makeController(host).stopOwner(sessionOwner('s1'));
    expect(api.stopOwner).not.toHaveBeenCalled();
    expect(host.calls.stopRequested).not.toHaveBeenCalled();
  });

  test('the owner is marked as being stopped while main works, and an error is said', async () => {
    const controller = makeController(hostOf({}, true));
    let finish: (value: { ok: boolean; error: string }) => void = () => {};
    api.stopOwner.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    );
    const stopping = controller.stopOwner(sessionOwner('s1'));
    expect([...controller.getSnapshot().stopInFlight]).toEqual(['session:s1']);
    finish({ ok: false, error: 'Permission denied' });
    await stopping;
    expect(page.alertOnTarget).toHaveBeenCalledWith('Permission denied');
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().stopInFlight.size).toBe(0);
  });

  test('a refusal with no error, and no answer at all, say nothing', async () => {
    const controller = makeController(hostOf({}, true));
    api.stopOwner.mockResolvedValueOnce({ ok: false });
    await controller.stopOwner(sessionOwner('s1'));
    api.stopOwner.mockResolvedValueOnce(null);
    await controller.stopOwner(sessionOwner('s2'));
    expect(page.alertOnTarget).not.toHaveBeenCalled();
  });

  test('a viewer that is closed does not measure again at once', async () => {
    const controller = makeController();
    await controller.stopOwner(sessionOwner('s1'));
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getProcessUsage).not.toHaveBeenCalled();
  });
});

describe('forceStopOwner', () => {
  test('after a question it kills the owner and tells the host', async () => {
    const host = hostOf({}, true);
    const owner = taskOwner('/work/a', 'build');
    await makeController(host).forceStopOwner(owner);
    expect(page.confirmOnTarget.mock.calls.at(0)?.[0]).toContain('Force kill “build”?');
    expect(api.forceStopOwner).toHaveBeenCalledWith({ kind: 'task', projectPath: '/work/a', label: 'build' });
    expect(host.calls.forceStopped).toHaveBeenCalledWith(owner);
  });

  test('the answer no changes nothing, an error is said, a refusal without one is not', async () => {
    const host = hostOf({}, true);
    const controller = makeController(host);
    page.confirm = false;
    await controller.forceStopOwner(sessionOwner('s1'));
    expect(api.forceStopOwner).not.toHaveBeenCalled();
    page.confirm = true;
    api.forceStopOwner.mockResolvedValueOnce({ ok: false, error: 'Gone' });
    await controller.forceStopOwner(sessionOwner('s1'));
    expect(page.alertOnTarget).toHaveBeenCalledWith('Gone');
    api.forceStopOwner.mockResolvedValueOnce(null);
    await controller.forceStopOwner(sessionOwner('s1'));
    expect(page.alertOnTarget).toHaveBeenCalledTimes(1);
    expect(host.calls.forceStopped).toHaveBeenCalledTimes(2);
  });
});

describe('killProcess', () => {
  const owner = sessionOwner('s1', { processes: [proc(100, { label: 'node server', rssBytes: 5 * MB }), proc(101)] });

  test('asks first to end the process, and sends SIGKILL on the second try', async () => {
    const controller = makeController(hostOf({}, true));
    await controller.killProcess(owner, 100);
    expect(page.confirmOnTarget.mock.calls.at(0)?.[0]).toBe('End “node server” (PID 100), 5 MB?\n\nThe session keeps running; only this process ends.');
    expect(api.killOwnedProcess).toHaveBeenLastCalledWith({ kind: 'session', id: 's1' }, 100, false);
    await controller.killProcess(owner, 100);
    expect(page.confirmOnTarget.mock.calls.at(1)?.[0]).toBe('“node server” (PID 100) is still running. Send SIGKILL?');
    expect(api.killOwnedProcess).toHaveBeenLastCalledWith({ kind: 'session', id: 's1' }, 100, true);
    await controller.killProcess(owner, 101);
    expect(page.confirmOnTarget.mock.calls.at(2)?.[0]).toContain('End “proc101” (PID 101)');
  });

  test('a process that is not there, and the answer no, do nothing', async () => {
    const controller = makeController(hostOf({}, true));
    await controller.killProcess(owner, 999);
    page.confirm = false;
    await controller.killProcess(owner, 100);
    expect(api.killOwnedProcess).not.toHaveBeenCalled();
  });

  test('a refusal says why when it can, and the process is not marked', async () => {
    const controller = makeController(hostOf({}, true));
    api.killOwnedProcess.mockResolvedValueOnce({ ok: false, error: 'No such process' });
    await controller.killProcess(owner, 100);
    expect(page.alertOnTarget).toHaveBeenCalledWith('No such process');
    api.killOwnedProcess.mockResolvedValueOnce(null);
    await controller.killProcess(owner, 100);
    expect(page.alertOnTarget).toHaveBeenCalledTimes(1);
    await controller.killProcess(owner, 100);
    expect(page.confirmOnTarget.mock.calls.at(2)?.[0]).toContain('End “node server”');
  });
});

describe('the rows and the legend', () => {
  test('opening an owner asks the host', () => {
    const host = hostOf({}, true);
    makeController(host).openOwner(taskOwner('/work/a', 'build'));
    expect(host.calls.openOwner).toHaveBeenCalledWith({ kind: 'task', projectPath: '/work/a', label: 'build' });
  });

  test("toggle opens and closes an owner's processes", () => {
    const controller = makeController();
    controller.toggle(sessionOwner('s1'));
    expect([...controller.getSnapshot().expanded]).toEqual(['session:s1']);
    controller.toggle(sessionOwner('s1'));
    expect(controller.getSnapshot().expanded.size).toBe(0);
  });

  test('pointing at a slice lights it, pointing at the same one again draws nothing', () => {
    const controller = makeController();
    const heard = vi.fn();
    controller.subscribe(heard);
    controller.pointAt('session:s1');
    controller.pointAt('session:s1');
    expect(heard).toHaveBeenCalledOnce();
    expect(controller.getSnapshot().activeSlice).toBe('session:s1');
    controller.pointAt(null);
    expect(controller.getSnapshot().activeSlice).toBeNull();
  });

  test('a folder row opens, reads the folder, and closes', async () => {
    const controller = makeController();
    controller.toggleLegend('dir:/work/a');
    expect(controller.getSnapshot().openLegend.has('dir:/work/a')).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getDiskFolderChildren).toHaveBeenCalledWith('/work/a', false, 10);
    expect(controller.getSnapshot().diskDirs.get('/work/a')?.status).toBe('ready');
    controller.toggleLegend('dir:/work/a');
    expect(controller.getSnapshot().openLegend.size).toBe(0);
    expect(api.getDiskFolderChildren).toHaveBeenCalledTimes(1);
  });

  test('"Other files" opens the mount point of the first disk, and a row of another kind opens nothing', async () => {
    const controller = makeController(hostOf({}, true));
    await controller.refresh();
    controller.toggleLegend('disk:other-files');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getDiskFolderChildren).toHaveBeenCalledWith('/', false, 10);
    controller.toggleLegend('mem:s1');
    expect(api.getDiskFolderChildren).toHaveBeenCalledTimes(1);
  });

  test('"Other files" before any measurement has no mount point to open', async () => {
    const controller = makeController();
    controller.toggleLegend('disk:other-files');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getDiskFolderChildren).not.toHaveBeenCalled();
  });
});

describe('measureDisks', () => {
  test('asks the disks again, keeps an answer that is ok, and reads the folders that are open again', async () => {
    const controller = makeController(hostOf({}, true));
    await controller.refresh();
    controller.toggleLegend('dir:/work/a');
    controller.toggleLegend('dir:/work/b');
    controller.toggleLegend('dir:/work/b');
    await vi.advanceTimersByTimeAsync(0);
    api.getDiskFolderChildren.mockClear();
    diskUsage.mockResolvedValueOnce({ ok: true, measuring: false, measuredAt: 1, totalBytes: 5 * MB, projects: [] });
    await controller.measureDisks();
    await vi.advanceTimersByTimeAsync(0);
    expect(diskUsage).toHaveBeenLastCalledWith(true);
    expect(controller.getSnapshot().projectDisk?.totalBytes).toBe(5 * MB);
    expect(api.getDiskFolderChildren).toHaveBeenCalledWith('/work/a', true, 10);
    expect(api.getDiskFolderChildren).toHaveBeenCalledTimes(1);
  });

  test('a failure, an answer that is not ok and a window that cannot measure leave the last measure', async () => {
    const controller = makeController();
    diskUsage.mockRejectedValueOnce(new Error('no'));
    await controller.measureDisks();
    diskUsage.mockResolvedValueOnce(partly<ProjectDisk>({ ok: false }));
    await controller.measureDisks();
    Reflect.deleteProperty(api, 'getProjectDiskUsage');
    await controller.measureDisks();
    expect(controller.getSnapshot().projectDisk).toBeNull();
  });
});

describe('start and dispose', () => {
  test('the refresh button measures at once and keeps asking', async () => {
    const controller = makeController();
    controller.start();
    expect(api.getProcessUsage).not.toHaveBeenCalled();
    byId('pm-refresh').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getProcessUsage).toHaveBeenCalledOnce();
    controller.dispose();
    byId('pm-refresh').click();
    expect(api.getProcessUsage).toHaveBeenCalledOnce();
  });

  test('in its own window it draws, measures and keeps asking, and again when the window comes back', async () => {
    const controller = makeController(hostOf({}, true));
    controller.start();
    expect(controller.getSnapshot().drawn).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getProcessUsage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(api.getProcessUsage).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getProcessUsage).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getProcessUsage).toHaveBeenCalledTimes(3);
    controller.dispose();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.getProcessUsage).toHaveBeenCalledTimes(3);
  });

  test('a view without a refresh button still starts', async () => {
    const controller = new TaskManagerController(hostOf({}, true), { status: null, refresh: null });
    controller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getProcessUsage).toHaveBeenCalledOnce();
    controller.dispose();
  });
});

describe('the viewer of the main window', () => {
  const display = (id: string) => byId(id).style.display;

  test('opening hides the others, shows the viewer, draws and measures', async () => {
    const controller = makeController();
    controller.openViewer();
    expect(page.globals.hideProjectChrome).toHaveBeenCalledOnce();
    expect(['placeholder', 'terminal-area', 'plan-viewer', 'stats-viewer', 'memory-viewer', 'jsonl-viewer', 'settings-viewer'].map(display)).toEqual(Array(7).fill('none'));
    expect(display('process-viewer')).toBe('flex');
    expect(controller.getSnapshot().drawn).toBe(true);
    expect(page.globals.noteScreen).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getProcessUsage).toHaveBeenCalledOnce();
    controller.stop();
  });

  test('a page without some of the other viewers, or without its own, still opens', () => {
    document.getElementById('plan-viewer')?.remove();
    const controller = new TaskManagerController(hostOf(), { status: null, refresh: null });
    controller.openViewer();
    expect(page.globals.noteScreen).toHaveBeenCalledOnce();
    controller.stop();
  });

  test('closing stops the loop and hides the viewer; a covered overview comes back by itself', () => {
    page.globals.reopenCoveredOverview.mockReturnValue(true);
    const controller = makeController();
    controller.openViewer();
    controller.closeViewer();
    expect(display('process-viewer')).toBe('none');
    expect(display('terminal-area')).toBe('none');
    expect(display('placeholder')).toBe('none');
  });

  test("closing brings back the active session's terminal", () => {
    page.globals.activeSessionId = 's1';
    page.globals.openSessions = new Map([['s1', {}]]);
    makeController().closeViewer();
    expect(display('terminal-area')).toBe('');
    expect(display('terminal-header')).toBe('');
    expect(display('placeholder')).toBe('none');
  });

  test('closing brings back the grid, or else the placeholder', () => {
    page.globals.gridViewActive = true;
    makeController().closeViewer();
    expect(display('terminal-area')).toBe('');
    expect(display('terminal-header')).toBe('none');
    page.globals.gridViewActive = false;
    page.globals.activeSessionId = 'gone';
    document.getElementById('terminal-area')?.setAttribute('style', 'display: none');
    makeController().closeViewer();
    expect(display('placeholder')).toBe('');
  });

  test('a page without the terminal elements, or the placeholder, closes without them', () => {
    page.globals.activeSessionId = 's1';
    page.globals.openSessions = new Map([['s1', {}]]);
    for (const id of ['terminal-area', 'terminal-header', 'placeholder']) document.getElementById(id)?.remove();
    const controller = new TaskManagerController(hostOf(), { status: null, refresh: null });
    controller.closeViewer();
    page.globals.activeSessionId = null;
    page.globals.gridViewActive = true;
    controller.closeViewer();
    page.globals.gridViewActive = false;
    controller.closeViewer();
    expect(page.globals.reopenCoveredOverview).toHaveBeenCalledTimes(3);
  });
});

test('a measurement with owners keeps the order the page gave', async () => {
  const controller = makeController(hostOf({}, true));
  api.getProcessUsage.mockResolvedValue(usage([sessionOwner('b'), sessionOwner('a')]));
  await controller.refresh();
  expect(controller.data?.owners.map((o) => o.id)).toEqual(['b', 'a']);
});
