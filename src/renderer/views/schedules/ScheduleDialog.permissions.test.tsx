// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of a scheduled task says when Claude would stop to ask with nobody there, by the mode the task really gets.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { instance, must } from '../../../../testing/must';

vi.mock('./schedules-model', async (orig) => ({ ...(await orig<object>()), refreshSchedules: vi.fn() }));

import { showScheduleDialog } from './ScheduleDialog';

const api = { getHarnesses: vi.fn(), getScheduleContext: vi.fn(), getEffectiveSettings: vi.fn(), getAgentProfiles: vi.fn(), getAgentActions: vi.fn() };
const flush = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
const select = (selector: string): HTMLSelectElement => instance(must(document.querySelector(selector), selector), HTMLSelectElement);
const note = (): string => document.querySelector('.asking-mode')?.textContent ?? '';
async function choose(selector: string, value: string): Promise<void> {
  await act(() => {
    fireEvent.change(select(selector), { target: { value } });
    return Promise.resolve();
  });
  await flush();
}
async function pickMode(mode: string): Promise<void> {
  fireEvent.click(must(document.querySelector(`#sd-config-fields [data-permission="${mode}"]`)));
  await flush();
}
async function open(): Promise<void> {
  await act(() => {
    showScheduleDialog({ cwd: '/work/demo' });
    return Promise.resolve();
  });
  await flush();
  await flush();
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getHarnesses.mockResolvedValue([{ id: 'claude', label: 'Claude', enabled: true }]);
  api.getScheduleContext.mockResolvedValue({ target: { projectPath: '/work/demo' }, runtime: 'claude' });
  api.getEffectiveSettings.mockResolvedValue({ permissionMode: 'default' });
  api.getAgentProfiles.mockResolvedValue([{ id: 'a1', name: 'Reviewer', cli: 'claude', status: 'active', approved: true, permissions: { permissionMode: 'auto' } }]);
  api.getAgentActions.mockResolvedValue([]);
  Object.assign(window, { api });
});
afterEach(() => {
  fireEvent.keyDown(document, { key: 'Escape' });
  cleanup();
  document.body.innerHTML = '';
});

test("a folder that asks is told, and a mode of the task's own changes what is said at once", async () => {
  await open();
  expect(note()).toBe('Claude asks for permission here (Manual). With nobody at the computer, the session waits for you. Choose another mode for this task under Session Settings › Customize.');
  await choose('#sd-config-mode', 'custom');
  expect(note()).toContain('(Manual)');
  await pickMode('auto');
  expect(note()).toBe('');
  await pickMode('acceptEdits');
  expect(note()).toContain('(Accept Edits)');
  await choose('#sd-config-mode', 'defaults');
  expect(note()).toContain('(Manual)');
});

test('a folder in Auto is told nothing', async () => {
  api.getEffectiveSettings.mockResolvedValue({ permissionMode: 'auto' });
  await open();
  expect(note()).toBe('');
});

test("with an agent it is the agent's mode that counts", async () => {
  await open();
  await choose('#sd-agent', 'a1');
  expect(note()).toBe('');
  await choose('#sd-agent', '');
  expect(note()).toContain('(Manual)');
});

test('nothing is said while the folder is being read, or when it cannot be', async () => {
  await open();
  api.getEffectiveSettings.mockRejectedValue(new Error('gone'));
  await choose('#sd-agent', 'a1');
  await choose('#sd-agent', '');
  expect(note()).toBe('');
});
