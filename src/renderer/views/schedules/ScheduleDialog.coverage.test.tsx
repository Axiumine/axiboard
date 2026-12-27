// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled task dialog's edges: answers that come late, after the user changed a choice or closed the dialog, errors
// without a message, times the browser could not make sense of, and closing twice.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

const stubs = vi.hoisted(() => ({ refreshSchedules: vi.fn(), deleteScheduleFlow: vi.fn() }));
vi.mock('./schedules-model', async (orig) => ({ ...(await orig<object>()), refreshSchedules: stubs.refreshSchedules, deleteScheduleFlow: stubs.deleteScheduleFlow }));

import { showScheduleDialog } from './ScheduleDialog';
import { unmountIsland } from '../../app/mount';
import { instance, must } from '../../../../testing/must';

type Fn = Mock<(...args: unknown[]) => unknown>;
type DialogApi = Record<'getHarnesses' | 'getScheduleContext' | 'getEffectiveSettings' | 'createSchedule' | 'updateSchedule', Fn> & Record<string, Fn | undefined>;

const CONTEXT = { target: { projectPath: '/work/demo' }, runtime: 'claude' };
const HARNESSES = [
  { id: 'claude', label: 'Claude', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
];

function deferred<T = unknown>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}

function api(extra: Partial<DialogApi> = {}): DialogApi {
  const value = {
    getHarnesses: vi.fn().mockResolvedValue(HARNESSES),
    getScheduleContext: vi.fn().mockResolvedValue(CONTEXT),
    getEffectiveSettings: vi.fn().mockResolvedValue({}),
    createSchedule: vi.fn().mockResolvedValue({}),
    updateSchedule: vi.fn().mockResolvedValue({}),
    ...extra,
  };
  Object.assign(window, { api: value });
  return value;
}

beforeEach(() => {
  stubs.refreshSchedules.mockReset();
  stubs.deleteScheduleFlow.mockReset();
  api();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, 'api');
  vi.useRealTimers();
});

const el = (id: string): HTMLElement => must(document.getElementById(id));
const sel = (id: string): HTMLSelectElement => instance(el(id), HTMLSelectElement);
const inp = (id: string): HTMLInputElement => instance(el(id), HTMLInputElement);
const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};
const ready = async (): Promise<void> => {
  await vi.waitFor(() => expect(sel('sd-config-mode').disabled).toBe(false));
};

test('an error that carries no message is shown as an empty one', async () => {
  api({ getScheduleContext: vi.fn().mockRejectedValue(undefined) });
  showScheduleDialog({ cwd: '/work/demo' });
  await vi.waitFor(() => expect(el('sd-defaults-folder').textContent).toBe('Could not load session settings'));
  expect(el('sd-error').hidden).toBe(false);
  expect(el('sd-error').textContent).toBe('');
  api({ getScheduleContext: vi.fn().mockRejectedValue(new Error('offline')) });
  cleanup();
  document.body.innerHTML = '';
  showScheduleDialog({ cwd: '/work/demo' });
  await vi.waitFor(() => expect(el('sd-error').textContent).toBe('offline'));
});

test('the harness list that comes after the user chose a CLI that is gone leaves the choice on its first row', async () => {
  const harnesses = deferred();
  api({ getHarnesses: vi.fn(() => harnesses.promise) });
  showScheduleDialog({ cwd: '/work/demo' });
  const cli = sel('sd-cli');
  fireEvent.change(cli, { target: { value: 'claude' } });
  expect(cli.value).toBe('claude');
  await act(async () => {
    harnesses.resolve([{ id: 'codex', label: 'Codex', enabled: true }]);
    await harnesses.promise;
  });
  expect(sel('sd-cli').value).toBe('');
  expect([...sel('sd-cli').options].map((o) => o.value)).toEqual(['', 'codex']);
});

test('a harness list that comes after the dialog was taken off the page changes nothing', async () => {
  const harnesses = deferred();
  api({ getHarnesses: vi.fn(() => harnesses.promise) });
  showScheduleDialog({ cwd: '/work/demo' });
  const container = must(el('sd-cli').closest('.new-session-overlay')?.parentElement);
  unmountIsland(container, { sync: true });
  await act(async () => {
    harnesses.resolve(HARNESSES);
    await harnesses.promise;
  });
  expect(document.getElementById('sd-cli')).toBeNull();
});

test('a context that comes after the user changed the CLI is left behind; so is one that comes after the dialog closed', async () => {
  const first = deferred();
  const second = deferred();
  const getScheduleContext = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  api({ getScheduleContext });
  showScheduleDialog({ cwd: '/work/demo' });
  await flush();
  fireEvent.change(sel('sd-cli'), { target: { value: 'codex' } });
  await act(async () => {
    first.resolve(CONTEXT);
    await first.promise;
  });
  expect(el('sd-defaults-folder').textContent).toBe('Loading folder defaults…');
  await act(async () => {
    second.resolve({ ...CONTEXT, runtime: 'codex' });
    await second.promise;
  });
  await ready();
  expect(el('sd-defaults-folder').textContent).toContain('Codex defaults from /work/demo');

  const late = deferred();
  api({ getScheduleContext: vi.fn(() => late.promise) });
  cleanup();
  document.body.innerHTML = '';
  showScheduleDialog({ cwd: '/work/demo' });
  await flush();
  fireEvent.keyDown(document, { key: 'Escape' });
  await act(async () => {
    late.resolve(CONTEXT);
    await late.promise;
  });
  expect(document.getElementById('sd-config-mode')).toBeNull();
});

test('the settings that come after the user changed the CLI, or after the dialog closed, are left behind', async () => {
  const slow = deferred();
  const getEffectiveSettings = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValue({});
  api({ getEffectiveSettings });
  showScheduleDialog({ cwd: '/work/demo' });
  await flush();
  await flush();
  fireEvent.change(sel('sd-cli'), { target: { value: 'codex' } });
  await ready();
  await act(async () => {
    slow.resolve({ stale: true });
    await slow.promise;
  });
  expect(el('sd-defaults-folder').textContent).toContain('defaults from /work/demo');

  const closing = deferred();
  api({ getEffectiveSettings: vi.fn(() => closing.promise) });
  cleanup();
  document.body.innerHTML = '';
  showScheduleDialog({ cwd: '/work/demo' });
  await flush();
  await flush();
  fireEvent.keyDown(document, { key: 'Escape' });
  await act(async () => {
    closing.resolve({});
    await closing.promise;
  });
  expect(document.getElementById('sd-defaults-folder')).toBeNull();
});

test('a failure after the user changed the CLI, or after the dialog closed, is not shown', async () => {
  const failing = deferred();
  api({ getEffectiveSettings: vi.fn().mockReturnValueOnce(failing.promise).mockResolvedValue({}) });
  showScheduleDialog({ cwd: '/work/demo' });
  await flush();
  await flush();
  fireEvent.change(sel('sd-cli'), { target: { value: 'codex' } });
  await ready();
  await act(async () => {
    failing.reject(new Error('late failure'));
    await failing.promise.catch(() => {});
  });
  expect(el('sd-error').hidden).toBe(true);

  const closing = deferred();
  api({ getEffectiveSettings: vi.fn(() => closing.promise) });
  cleanup();
  document.body.innerHTML = '';
  showScheduleDialog({ cwd: '/work/demo' });
  await flush();
  await flush();
  fireEvent.keyDown(document, { key: 'Escape' });
  await act(async () => {
    closing.reject(new Error('gone'));
    await closing.promise.catch(() => {});
  });
  expect(document.getElementById('sd-error')).toBeNull();
});

test("a time the browser cannot read falls back on nine o'clock", async () => {
  const mock = api();
  showScheduleDialog({ cwd: '/work/demo' });
  await ready();
  const time = inp('sd-time');
  Object.defineProperty(time, 'value', { get: () => 'x:y', configurable: true });
  fireEvent.change(inp('sd-name'), { target: { value: 'Digest' } });
  fireEvent.click(screen.getByText('Create'));
  await vi.waitFor(() => expect(mock.createSchedule).toHaveBeenCalledTimes(1));
  expect(mock.createSchedule.mock.calls[0]?.[0]).toMatchObject({ every: 'day', atHour: 9, atMinute: 0, name: 'Digest', cwd: '/work/demo' });
});

test('a time with no minutes keeps the hour and starts the minutes at zero', async () => {
  const mock = api();
  showScheduleDialog({ cwd: '/work/demo' });
  await ready();
  Object.defineProperty(inp('sd-time'), 'value', { get: () => '14', configurable: true });
  fireEvent.click(screen.getByText('Create'));
  await vi.waitFor(() => expect(mock.createSchedule).toHaveBeenCalledTimes(1));
  expect(mock.createSchedule.mock.calls[0]?.[0]).toMatchObject({ atHour: 14, atMinute: 0 });
});

test('session settings the form does not accept are said, and nothing is saved', async () => {
  const mock = api();
  showScheduleDialog({ cwd: '/work/demo' });
  await ready();
  fireEvent.change(sel('sd-config-mode'), { target: { value: 'custom' } });
  fireEvent.input(screen.getByLabelText('Model'), { target: { value: 'opus\u0001' } });
  fireEvent.click(screen.getByText('Create'));
  await vi.waitFor(() => expect(el('sd-error').textContent).toBe('Model contains unsafe characters'));
  expect(el('sd-error').hidden).toBe(false);
  expect(mock.createSchedule).not.toHaveBeenCalled();
  expect(document.querySelector('.schedule-dialog')).not.toBeNull();
});

test('closing a second time, while the first save is still being answered, does nothing more', async () => {
  const saving = deferred();
  const mock = api({ createSchedule: vi.fn(() => saving.promise) });
  showScheduleDialog({ cwd: '/work/demo' });
  await ready();
  fireEvent.click(screen.getByText('Create'));
  await vi.waitFor(() => expect(mock.createSchedule).toHaveBeenCalledTimes(1));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(document.querySelector('.schedule-dialog')).toBeNull();
  await act(async () => {
    saving.resolve({});
    await saving.promise;
  });
  await vi.waitFor(() => expect(stubs.refreshSchedules).toHaveBeenCalledTimes(1));
});
