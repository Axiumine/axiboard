// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of a task that starts by itself from what others write, in a mode that asks nothing: when it asks for the
// user's yes, for how long a yes is shown, and what saving sends of it.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

vi.mock('./schedules-model', async (orig) => ({ ...(await orig<object>()), refreshSchedules: vi.fn() }));

import { showScheduleDialog } from './ScheduleDialog';

type Call = (...args: unknown[]) => Promise<unknown>;
const api = {
  getHarnesses: vi.fn(),
  getScheduleContext: vi.fn(),
  getEffectiveSettings: vi.fn(),
  getAgentProfiles: vi.fn(),
  getAgentActions: vi.fn(),
  getSetting: vi.fn(),
  createSchedule: vi.fn<Call>(),
  updateSchedule: vi.fn(),
  allowScheduleBypass: vi.fn<Call>(),
};
const COMMAND = { commits: false, checks: false, pulls: false, command: 'tickets check' };
const TASK = { id: 's1', name: 'Tickets', prompt: 'x', every: 'day', enabled: true, cwd: '/work/demo', condition: COMMAND };

const flush = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
const box = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('#sd-bypass');
const byId = (id: string): HTMLElement => must(document.getElementById(id), id);
const button = (name: string): HTMLElement =>
  must(
    [...document.querySelectorAll('button')].find((one) => one.textContent === name),
    name,
  );
async function does(what: () => unknown): Promise<void> {
  await act(() => {
    what();
    return Promise.resolve();
  });
  await flush();
}
async function open(options: Parameters<typeof showScheduleDialog>[0]): Promise<void> {
  await does(() => showScheduleDialog(options));
  await flush();
}
const write = (id: string, value: string): Promise<void> => does(() => fireEvent.change(byId(id), { target: { value } }));
const tick = (): Promise<void> => does(() => fireEvent.click(must(box())));

beforeEach(() => {
  vi.clearAllMocks();
  api.getHarnesses.mockResolvedValue([{ id: 'claude', label: 'Claude', enabled: true }]);
  api.getScheduleContext.mockResolvedValue({ target: { projectPath: '/work/demo' }, runtime: 'claude' });
  api.getEffectiveSettings.mockResolvedValue({ permissionMode: 'bypassPermissions' });
  api.getAgentProfiles.mockResolvedValue([{ id: 'a1', name: 'Reviewer', cli: 'claude', status: 'active', approved: true, permissions: { permissionMode: 'default' } }]);
  api.getAgentActions.mockResolvedValue([]);
  api.getSetting.mockResolvedValue({});
  api.createSchedule.mockResolvedValue({ ok: true, schedule: { id: 'new' } });
  api.updateSchedule.mockResolvedValue({ ok: true });
  api.allowScheduleBypass.mockResolvedValue({ ok: true });
  Object.assign(window, { api });
});
afterEach(() => {
  fireEvent.keyDown(document, { key: 'Escape' });
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

test('the yes is asked for a command or for pull requests, in Bypass only', async () => {
  await open({ cwd: '/work/demo' });
  expect(box()).toBeNull();
  await does(() => fireEvent.click(button('Only when something changed')));
  expect(box(), 'new commits alone').toBeNull();
  await does(() => fireEvent.click(byId('sd-on-pulls')));
  expect(must(box()).checked).toBe(false);
  expect(byId('sd-bypass-why').textContent).toBe('This task runs everything without asking for permission (Bypass), and others can write what it starts from: a ticket, a pull request. It does not start by itself until you allow it here. Run now always works.');
  await write('sd-config-mode', 'custom');
  await does(() => fireEvent.click(must(document.querySelector('#sd-config-fields [data-permission="auto"]'))));
  expect(box()).toBeNull();
  await does(() => fireEvent.click(must(document.querySelector('#sd-config-fields [data-permission="bypassPermissions"]'))));
  expect(box()).not.toBeNull();
  await does(() => fireEvent.click(must(document.querySelector('[data-every="once"]'))));
  expect(box(), 'a task due once waits for nothing').toBeNull();
});

test('a new task sends the yes for what it waits for, once it is there; with none it says so too', async () => {
  for (const yes of [true, false]) {
    await open({ cwd: '/work/demo' });
    await does(() => fireEvent.click(button('Only when something changed')));
    await does(() => fireEvent.click(byId('sd-on-pulls')));
    if (yes) await tick();
    await does(() => fireEvent.click(button('Create')));
    expect(api.allowScheduleBypass.mock.calls.at(-1)).toEqual(['new', { commits: true, checks: false, pulls: true, command: null }, yes]);
    expect(document.querySelector('.schedule-dialog')).toBeNull();
  }
  expect(api.createSchedule.mock.calls[0]?.[0]).not.toHaveProperty('bypassAllowed');
});

test('a yes is shown while the command is the one it was given for', async () => {
  await open({ schedule: { ...TASK, bypassAllowed: true } });
  expect(must(box()).checked).toBe(true);
  await write('sd-command', 'other');
  expect(must(box()).checked).toBe(false);
  await write('sd-command', 'tickets check');
  expect(must(box()).checked).toBe(true);
  await tick();
  expect(must(box()).checked).toBe(false);
  await does(() => fireEvent.click(button('Save')));
  expect(api.allowScheduleBypass.mock.calls).toEqual([['s1', COMMAND, false]]);
});

test("an agent's mode counts, and nothing is sent where nothing is asked", async () => {
  await open({ schedule: TASK });
  expect(must(box()).checked).toBe(false);
  await write('sd-agent', 'a1');
  expect(box()).toBeNull();
  await does(() => fireEvent.click(button('Save')));
  expect(api.updateSchedule).toHaveBeenCalledTimes(1);
  expect(api.allowScheduleBypass).not.toHaveBeenCalled();
});

test('a yes taken back is sent with a mode that asks, when its box is gone; one that was left is not touched', async () => {
  for (const isTakenBack of [true, false]) {
    api.allowScheduleBypass.mockClear();
    await open({ schedule: { ...TASK, bypassAllowed: true } });
    if (isTakenBack) await tick();
    await write('sd-agent', 'a1');
    expect(box()).toBeNull();
    await does(() => fireEvent.click(button('Save')));
    expect(api.allowScheduleBypass.mock.calls).toEqual(isTakenBack ? [['s1', COMMAND, false]] : []);
  }
});

test('a yes taken back with what the task waited for sends nothing: it is gone with it', async () => {
  await open({ schedule: { ...TASK, bypassAllowed: true } });
  await tick();
  await write('sd-command', '');
  await does(() => fireEvent.click(byId('sd-on-commits')));
  expect(box()).toBeNull();
  await does(() => fireEvent.click(button('Save')));
  expect(api.updateSchedule).toHaveBeenCalledTimes(1);
  expect(api.allowScheduleBypass).not.toHaveBeenCalled();
});

test('a task on OpenCode asks for the yes in every mode: it has none that asks', async () => {
  api.getScheduleContext.mockResolvedValue({ target: { projectPath: '/work/demo' }, runtime: 'opencode' });
  api.getHarnesses.mockResolvedValue([{ id: 'opencode', label: 'OpenCode', enabled: true }]);
  api.getEffectiveSettings.mockResolvedValue({ permissionMode: 'default' });
  await open({ schedule: { ...TASK, cli: 'opencode' } });
  expect(must(box()).checked).toBe(false);
});

test('a task that is not saved gives no yes, and a yes that is refused is told', async () => {
  const told = vi.spyOn(window, 'alert').mockImplementation(() => {});
  await open({ schedule: TASK });
  await tick();
  api.updateSchedule.mockResolvedValueOnce({ error: 'No' });
  await does(() => fireEvent.click(button('Save')));
  expect(api.allowScheduleBypass).not.toHaveBeenCalled();
  expect(byId('sd-error').textContent).toBe('No');
  api.allowScheduleBypass.mockResolvedValueOnce({ error: 'This task has changed meanwhile.' });
  await does(() => fireEvent.click(button('Save')));
  expect(told).toHaveBeenCalledWith('This task has changed meanwhile.');
  expect(document.querySelector('.schedule-dialog')).toBeNull();
});
