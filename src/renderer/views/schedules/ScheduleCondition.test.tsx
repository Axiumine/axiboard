// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Run" part of the scheduled task dialog: what it offers, what saving sends of it, "Test check", and what a task
// with a condition shows while Conditions is off.
import { cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { fieldsOf } from '../../../common/unknown-values';

vi.mock('./schedules-model', async (orig) => ({ ...(await orig<object>()), refreshSchedules: vi.fn(), deleteScheduleFlow: vi.fn() }));

import { showScheduleDialog } from './ScheduleDialog';
import { instance, must } from '../../../../testing/must';

type Fn = Mock<(...args: unknown[]) => unknown>;
type DialogApi = Record<'getHarnesses' | 'getScheduleContext' | 'getEffectiveSettings' | 'getSetting' | 'createSchedule' | 'updateSchedule' | 'testScheduleCheck', Fn>;
/** The window.api of the test's page. */
let page: DialogApi;

beforeEach(() => {
  page = {
    getHarnesses: vi.fn().mockResolvedValue([{ id: 'claude', label: 'Claude', enabled: true }]),
    getScheduleContext: vi.fn().mockResolvedValue({ target: { projectPath: '/work/demo' }, runtime: 'claude' }),
    getEffectiveSettings: vi.fn().mockResolvedValue({}),
    getSetting: vi.fn().mockResolvedValue({}),
    createSchedule: vi.fn().mockResolvedValue({}),
    updateSchedule: vi.fn().mockResolvedValue({}),
    testScheduleCheck: vi.fn().mockResolvedValue({ starts: true, lines: ['Would start now: new commits', 'Could not check: the remote did not answer'] }),
  };
  Object.assign(window, { api: page });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, 'api');
});

const CONDITION = { commits: false, checks: true, pulls: false, command: 'cat version' };
const TASK = { id: 's1', name: 'Review', prompt: 'x', every: 'day', enabled: true, cwd: '/work/demo', condition: CONDITION };

const el = (id: string): HTMLElement => must(document.getElementById(id));
const inp = (id: string): HTMLInputElement => instance(el(id), HTMLInputElement);
const button = (name: string): HTMLButtonElement => instance(must([...document.querySelectorAll('button')].find((b) => b.textContent === name)), HTMLButtonElement);
const result = (): string => el('sd-test-result').textContent;

/** The dialog with its settings read, so that it can save. */
async function open(options: Parameters<typeof showScheduleDialog>[0] = { cwd: '/work/demo' }): Promise<void> {
  showScheduleDialog(options);
  await vi.waitFor(() => expect(instance(el('sd-config-mode'), HTMLSelectElement).disabled).toBe(false));
}

/** What a click on Create or Save sends. */
async function saved(call: Fn, name = 'Create'): Promise<Record<string, unknown>> {
  fireEvent.click(button(name));
  await vi.waitFor(() => expect(call).toHaveBeenCalled());
  return fieldsOf(call.mock.calls[0]?.at(-1));
}

test('a new task runs every time, and offers nothing else until asked', async () => {
  await open();
  await vi.waitFor(() => expect(el('sd-run').textContent).toContain('Starts a session at each of those times.'));
  expect(button('Every time').getAttribute('aria-pressed')).toBe('true');
  expect(document.getElementById('sd-on-commits')).toBeNull();
  expect((await saved(page.createSchedule)).condition).toBeNull();
});

test('"Only when something changed" starts with new commits ticked, and saves what is ticked', async () => {
  await open();
  await vi.waitFor(() => el('sd-run'));
  fireEvent.click(button('Only when something changed'));
  expect(el('sd-run').textContent).toContain('Starts at most 8 times a day.');
  expect(inp('sd-on-commits').checked).toBe(true);
  expect(must(document.querySelector('details')).open).toBe(false);
  fireEvent.click(inp('sd-on-pulls'));
  fireEvent.change(inp('sd-command'), { target: { value: 'cat version' } });
  expect((await saved(page.createSchedule)).condition).toEqual({ commits: true, checks: false, pulls: true, command: 'cat version' });
});

test('nothing ticked is not saved as "every time": it is asked for', async () => {
  await open();
  await vi.waitFor(() => el('sd-run'));
  fireEvent.click(button('Only when something changed'));
  fireEvent.click(inp('sd-on-commits'));
  fireEvent.change(inp('sd-command'), { target: { value: '  ' } });
  fireEvent.click(button('Test check'));
  expect(result()).toBe('Tick what to wait for, or choose Every time.');
  expect(page.testScheduleCheck).not.toHaveBeenCalled();
  fireEvent.click(button('Create'));
  await vi.waitFor(() => expect(el('sd-error').textContent).toBe('Tick what to wait for, or choose Every time.'));
  expect(page.createSchedule).not.toHaveBeenCalled();
});

test('a task with a condition opens on it, and "Every time" takes it off', async () => {
  await open({ schedule: TASK });
  await vi.waitFor(() => el('sd-run'));
  expect(inp('sd-on-checks').checked).toBe(true);
  expect(inp('sd-on-commits').checked).toBe(false);
  expect(inp('sd-command').value).toBe('cat version');
  expect(must(document.querySelector('details')).open).toBe(true);
  fireEvent.change(inp('sd-command'), { target: { value: '' } });
  fireEvent.click(button('Every time'));
  expect((await saved(page.updateSchedule, 'Save')).condition).toBeNull();
});

test('a one-shot has no "Run", and saving it sends no condition', async () => {
  await open({ schedule: TASK });
  await vi.waitFor(() => el('sd-run'));
  fireEvent.click(must(document.querySelector<HTMLElement>('[data-every="once"]')));
  expect(document.getElementById('sd-run')).toBeNull();
  expect(await saved(page.updateSchedule, 'Save')).not.toHaveProperty('condition');
});

test('"Test check" sends the task as it stands and shows what it would do, until something changes', async () => {
  await open({ schedule: TASK });
  await vi.waitFor(() => el('sd-run'));
  fireEvent.click(button('Test check'));
  expect(result()).toBe('Checking…');
  expect(button('Test check').disabled).toBe(true);
  await vi.waitFor(() => expect(result()).toBe('Would start now: new commits\nCould not check: the remote did not answer'));
  expect(page.testScheduleCheck).toHaveBeenCalledWith({ cwd: '/work/demo', cli: null, scheduleId: 's1', condition: CONDITION });
  expect(button('Test check').disabled).toBe(false);
  fireEvent.click(inp('sd-on-commits'));
  expect(result()).toBe('');
});

test('a test that cannot be made says why, and a late answer of an older one is dropped', async () => {
  await open({ projectId: 'p1' });
  await vi.waitFor(() => el('sd-run'));
  fireEvent.click(button('Only when something changed'));
  page.testScheduleCheck.mockResolvedValueOnce({ error: 'Project not found' });
  fireEvent.click(button('Test check'));
  await vi.waitFor(() => expect(result()).toBe('Project not found'));
  expect(page.testScheduleCheck).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p1', trackId: null, scheduleId: null }));
  page.testScheduleCheck.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(button('Test check'));
  await vi.waitFor(() => expect(result()).toBe('offline'));
  page.testScheduleCheck.mockResolvedValueOnce({});
  fireEvent.click(button('Test check'));
  await vi.waitFor(() => expect(result()).toBe(''));

  let answer: (value: unknown) => void = () => {};
  page.testScheduleCheck.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  fireEvent.click(button('Test check'));
  fireEvent.click(button('Every time'));
  fireEvent.click(button('Only when something changed'));
  answer({ lines: ['Would not start: nothing new'] });
  await Promise.resolve();
  await Promise.resolve();
  expect(result()).toBe('');
});

test('with Conditions off "Run" is not offered; a task that has a condition says why it waits, and keeps it', async () => {
  page.getSetting.mockResolvedValue({ scheduleConditions: false });
  await open();
  await vi.waitFor(() => expect(page.getSetting).toHaveBeenCalledWith('global'));
  expect(document.getElementById('sd-run')).toBeNull();
  expect(document.getElementById('sd-run-off')).toBeNull();
  expect(await saved(page.createSchedule)).not.toHaveProperty('condition');

  await open({ schedule: TASK });
  await vi.waitFor(() => expect(el('sd-run-off').textContent).toBe('Conditions are off in Settings › Features, so this task does not start.'));
  expect(document.getElementById('sd-run')).toBeNull();
  expect(await saved(page.updateSchedule, 'Save')).not.toHaveProperty('condition');
});

test('a setting that cannot be read leaves the conditions on, as main takes it', async () => {
  page.getSetting.mockRejectedValue(new Error('down'));
  await open();
  await vi.waitFor(() => el('sd-run'));
});
