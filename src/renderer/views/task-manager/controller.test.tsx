// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's controller: its owners' names and keys, the snapshot it draws, the status line and the refresh loop.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, byId, diskUsage, hostOf, MB, proc, resetTaskManagerPage, sessionOwner, taskOwner, usage, usageWithout, viewerElements } from './controller.scenarios';
import type { ProjectDisk, TaskManagerHost } from './types';
import { partly } from '../../../../testing/stand-in';

vi.mock('./legacy', async () => (await import('./controller.scenarios')).legacyModule);
vi.mock('../../ui/overlay-target', async () => (await import('./controller.scenarios')).overlayModule);

import { kindLabel, ownerKey, ownerRef, ownerTitle, TaskManagerController } from './controller';

const makeController = (host: TaskManagerHost = hostOf()) => new TaskManagerController(host, viewerElements());

beforeEach(() => {
  resetTaskManagerPage();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
});

describe('what an owner is called', () => {
  test('a task is keyed by its folder and label, a session by its id', () => {
    expect(ownerKey(taskOwner('/work/a', 'build'))).toBe('task:/work/a|build');
    expect(ownerKey(sessionOwner('s1'))).toBe('session:s1');
    expect(ownerRef(taskOwner('/work/a', 'build'))).toEqual({ kind: 'task', projectPath: '/work/a', label: 'build' });
    expect(ownerRef(sessionOwner('s1'))).toEqual({ kind: 'session', id: 's1' });
  });

  test('the kind is Task, Terminal, the harness, or the runtime made readable', () => {
    expect(kindLabel(taskOwner('/work/a', 'build'))).toBe('Task');
    expect(kindLabel(sessionOwner('s1', { type: 'terminal' }))).toBe('Terminal');
    expect(kindLabel(sessionOwner('s1'))).toBe('Claude');
    expect(kindLabel(sessionOwner('s1', { runtime: 'codex' }))).toBe('Codex');
    expect(kindLabel(sessionOwner('s1', { runtime: 'aider' }))).toBe('Aider');
  });

  test("the title is the task's label, the session's name, title or summary, or what it is", () => {
    const host = hostOf({ a: { name: 'Named' }, b: { aiTitle: 'Titled' }, c: { summary: 'Sum <b>mary</b>' }, d: {} });
    expect(ownerTitle(host, taskOwner('/work/a', 'build'))).toBe('build');
    const unlabelled = taskOwner('/work/a', '');
    delete unlabelled.label;
    expect(ownerTitle(host, unlabelled)).toBe('');
    expect(ownerTitle(host, sessionOwner('a'))).toBe('Named');
    expect(ownerTitle(host, sessionOwner('b'))).toBe('Titled');
    expect(ownerTitle(host, sessionOwner('c'))).toBe('Sum mary');
    expect(ownerTitle(host, sessionOwner('d', { type: 'terminal' }))).toBe('Terminal');
    expect(ownerTitle(host, sessionOwner('d', { runtime: 'codex' }))).toBe('Codex session');
    expect(ownerTitle(host, sessionOwner('none'))).toBe('Claude session');
    expect(ownerTitle(host, Object.assign(sessionOwner('x'), { id: undefined }))).toBe('Claude session');
  });
});

describe('the state of the view', () => {
  test('nothing is drawn until the first render, and a listener hears each one', () => {
    const controller = makeController();
    expect(controller.getSnapshot().drawn).toBe(false);
    const heard = vi.fn();
    const off = controller.subscribe(heard);
    controller.render();
    expect(controller.getSnapshot()).toMatchObject({ drawn: true, data: null, mem: null, disk: null });
    off();
    controller.render();
    expect(heard).toHaveBeenCalledOnce();
  });

  test('it is open in its own window, or when the viewer shows', () => {
    expect(makeController(hostOf({}, true)).isOpen()).toBe(true);
    const controller = makeController();
    expect(controller.isOpen()).toBe(false);
    byId('process-viewer').style.display = 'flex';
    expect(controller.isOpen()).toBe(true);
    expect(new TaskManagerController(hostOf(), { status: null, refresh: null }).isOpen()).toBe(false);
  });

  test('it asks every 3 s, and every 6 s on Windows', async () => {
    const controller = makeController(hostOf({}, true));
    expect(controller.intervalMs()).toBe(3000);
    api.getProcessUsage.mockResolvedValue(usage([], { platform: 'win32' }));
    await controller.refresh();
    expect(controller.intervalMs()).toBe(6000);
  });

  test('an owner is found by its key', async () => {
    const controller = makeController(hostOf({}, true));
    expect(controller.findOwner('session:s1')).toBeNull();
    await controller.refresh();
    expect(controller.findOwner('session:s1')?.id).toBe('s1');
    expect(controller.findOwner('session:none')).toBeNull();
    expect(controller.findOwner(undefined)).toBeNull();
  });

  test('a render makes the rings, forgets what is gone and keeps the colours it gave', async () => {
    const host = hostOf({}, true);
    const controller = makeController(host);
    api.getProcessUsage.mockResolvedValue(usage([sessionOwner('s1'), taskOwner('/work/a', 'build')]));
    await controller.refresh();
    controller.toggle(sessionOwner('s1'));
    controller.toggle(taskOwner('/work/a', 'build'));
    expect(controller.getSnapshot().mem?.slices.length).toBeGreaterThan(0);
    expect(controller.getSnapshot().disk?.level).toBeDefined();
    expect([...controller.getSnapshot().expanded]).toEqual(['session:s1', 'task:/work/a|build']);
    api.getProcessUsage.mockResolvedValue(usage([sessionOwner('s1')]));
    await controller.refresh();
    expect([...controller.getSnapshot().expanded]).toEqual(['session:s1']);
  });

  test('what was asked of a process or an owner that is gone is forgotten', async () => {
    const controller = makeController(hostOf({}, true));
    const owner = sessionOwner('s1', { processes: [proc(100), proc(101)] });
    api.getProcessUsage.mockResolvedValue(usage([owner]));
    await controller.refresh();
    await controller.killProcess(owner, 100);
    await controller.killProcess(owner, 101);
    await controller.stopOwner(owner);
    // The stop asks for a new measurement, which must be done before the next one is asked for.
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().killAsked.size).toBe(2);
    expect(controller.getSnapshot().stopAsked.size).toBe(1);
    api.getProcessUsage.mockResolvedValue(usage([sessionOwner('s1', { processes: [proc(101)] })]));
    await controller.refresh();
    expect([...controller.getSnapshot().killAsked]).toEqual(['session:s1#101']);
    api.getProcessUsage.mockResolvedValue(usage([sessionOwner('other')]));
    await controller.refresh();
    expect(controller.getSnapshot().killAsked.size).toBe(0);
    expect(controller.getSnapshot().stopAsked.size).toBe(0);
  });

  test('a measurement with no disk has no disk ring, and the projects of the disks go into it', async () => {
    const controller = makeController(hostOf({}, true));
    api.getProcessUsage.mockResolvedValue(usageWithout(['disks']));
    await controller.refresh();
    expect(controller.getSnapshot().disk).toBeNull();
    api.getProcessUsage.mockResolvedValue(usage([sessionOwner('s1')], { disks: [] }));
    await controller.refresh();
    expect(controller.getSnapshot().disk).toBeNull();
    api.getProcessUsage.mockResolvedValue(usage());
    diskUsage.mockResolvedValue({ ok: true, measuring: false, measuredAt: 1, totalBytes: 2 * MB, projects: [] });
    await controller.refresh();
    expect(controller.getSnapshot().projectDisk?.totalBytes).toBe(2 * MB);
    expect(controller.getSnapshot().disk).not.toBeNull();
  });
});

describe('the status line', () => {
  test('is empty before a measurement, says when it was made, and says when a refresh failed', async () => {
    const controller = makeController(hostOf({}, true));
    controller.setStatus();
    expect(byId('pm-status').textContent).toBe('');
    expect(byId('pm-status').className).toBe('pm-status');
    await controller.refresh();
    expect(byId('pm-status').textContent).toMatch(/^Live · every 3s · /);
    api.getProcessUsage.mockRejectedValue(new Error('no answer'));
    await controller.refresh();
    expect(byId('pm-status').textContent).toBe('Refresh failed');
    expect(byId('pm-status').className).toBe('pm-status pm-status-error');
  });

  test('a view without a status element sets none', () => {
    const controller = new TaskManagerController(hostOf(), { status: null, refresh: null });
    expect(() => {
      controller.setStatus();
    }).not.toThrow();
  });
});

describe('refresh', () => {
  test('asks for the usage and the disk, spins the button meanwhile, and draws when open', async () => {
    const controller = makeController(hostOf({}, true));
    let finish: (value: ReturnType<typeof usage>) => void = () => {};
    api.getProcessUsage.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    );
    const first = controller.refresh();
    expect(byId('pm-refresh').classList.contains('spinning')).toBe(true);
    await controller.refresh();
    expect(api.getProcessUsage).toHaveBeenCalledTimes(1);
    finish(usage());
    await first;
    expect(byId('pm-refresh').classList.contains('spinning')).toBe(false);
    expect(controller.data?.owners).toHaveLength(1);
    expect(controller.error).toBeNull();
    expect(controller.getSnapshot().drawn).toBe(true);
  });

  test('a measurement that arrives while the viewer is closed is kept, not drawn', async () => {
    const controller = makeController();
    await controller.refresh();
    expect(controller.data).not.toBeNull();
    expect(controller.getSnapshot().drawn).toBe(false);
  });

  test('a failure keeps the last measurement and says what failed, an error that is not one too', async () => {
    const controller = makeController(hostOf({}, true));
    await controller.refresh();
    api.getProcessUsage.mockRejectedValueOnce(new Error('no answer'));
    await controller.refresh();
    expect(controller.error).toBe('no answer');
    expect(controller.data).not.toBeNull();
    api.getProcessUsage.mockRejectedValueOnce('plain text');
    await controller.refresh();
    expect(controller.error).toBe('plain text');
    api.getProcessUsage.mockRejectedValueOnce(null);
    await controller.refresh();
    expect(controller.error).toBe('null');
    api.getProcessUsage.mockRejectedValueOnce(new Error(''));
    await controller.refresh();
    expect(controller.error).toBe('Error');
  });

  test('a disk answer that failed or is not ok changes nothing, an ok one is kept; a window that cannot ask has none', async () => {
    const controller = makeController(hostOf({}, true));
    diskUsage.mockRejectedValueOnce(new Error('no'));
    await controller.refresh();
    expect(controller.getSnapshot().projectDisk).toBeNull();
    diskUsage.mockResolvedValueOnce(partly<ProjectDisk>({ ok: false }));
    await controller.refresh();
    expect(controller.getSnapshot().projectDisk).toBeNull();
    Reflect.deleteProperty(api, 'getProjectDiskUsage');
    await controller.refresh();
    expect(controller.data).not.toBeNull();
  });
});

describe('the timer', () => {
  test('schedule asks again after the interval while the view is open, and a new schedule replaces the old one', async () => {
    const controller = makeController(hostOf({}, true));
    controller.schedule();
    controller.schedule(500);
    await vi.advanceTimersByTimeAsync(499);
    expect(api.getProcessUsage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.getProcessUsage).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(3000);
    expect(api.getProcessUsage).toHaveBeenCalledTimes(2);
    controller.stop();
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.getProcessUsage).toHaveBeenCalledTimes(2);
    controller.stop();
  });

  test('a tick with the viewer closed does nothing and stops the loop', async () => {
    const controller = makeController();
    controller.schedule(10);
    await vi.advanceTimersByTimeAsync(10);
    expect(api.getProcessUsage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.getProcessUsage).not.toHaveBeenCalled();
  });

  test('a hidden window skips the measurement but keeps the loop', async () => {
    const controller = makeController(hostOf({}, true));
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    controller.schedule(10);
    await vi.advanceTimersByTimeAsync(10);
    expect(api.getProcessUsage).not.toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    await vi.advanceTimersByTimeAsync(3000);
    expect(api.getProcessUsage).toHaveBeenCalledOnce();
    controller.stop();
  });

  test('a viewer closed during the measurement ends the loop', async () => {
    const controller = makeController();
    byId('process-viewer').style.display = 'flex';
    api.getProcessUsage.mockImplementationOnce(() => {
      byId('process-viewer').style.display = 'none';
      return Promise.resolve(usage());
    });
    controller.schedule(10);
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.getProcessUsage).toHaveBeenCalledOnce();
  });

  test('refreshSoon asks again in 700 ms', async () => {
    const controller = makeController(hostOf({}, true));
    controller.refreshSoon();
    await vi.advanceTimersByTimeAsync(699);
    expect(api.getProcessUsage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.getProcessUsage).toHaveBeenCalledOnce();
    controller.stop();
  });
});
