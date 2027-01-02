// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent a scheduled task runs as: which are offered, what is said about the permissions it keeps, its actions that
// write the prompt, and what saving writes. A task never loses its agent unseen.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { callsOf, instance, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

vi.mock('./schedules-model', async (orig) => ({ ...(await orig<object>()), refreshSchedules: vi.fn() }));

import { showScheduleDialog } from './ScheduleDialog';
import type { Schedule } from './schedules-model';

const agent = (id: string, extra: object = {}) => ({ id, name: `Agent ${id}`, cli: 'claude', permissions: {}, status: 'active', approved: true, ...extra });
const api = {
  getHarnesses: vi.fn(),
  getScheduleContext: vi.fn(),
  getEffectiveSettings: vi.fn(),
  createSchedule: vi.fn(),
  updateSchedule: vi.fn(),
  getAgentProfiles: vi.fn(),
  getAgentActions: vi.fn(),
};
const flush = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
const el = (id: string): HTMLElement => must(document.getElementById(id), id);
const select = (id: string): HTMLSelectElement => instance(el(id), HTMLSelectElement);
const prompt = (): HTMLTextAreaElement => instance(el('sd-prompt'), HTMLTextAreaElement);
const field = (): HTMLElement | null => document.getElementById('sd-agent')?.closest<HTMLElement>('.settings-field') ?? null;
const offered = (): string[] => [...select('sd-agent').options].map((option) => option.textContent);
const button = (text: string): HTMLButtonElement => must([...document.querySelectorAll('button')].find((one) => one.textContent === text));
const task = (extra: Partial<Schedule>): Schedule => partly<Schedule>({ id: 'k1', name: 'Nightly', prompt: 'Do it', every: 'day', enabled: true, ...extra });

async function open(options: Parameters<typeof showScheduleDialog>[0] = { cwd: '/work/demo' }): Promise<void> {
  await act(() => {
    showScheduleDialog(options);
    return Promise.resolve();
  });
  await flush();
  await flush();
}
async function pick(id: string): Promise<void> {
  await act(() => {
    fireEvent.change(select('sd-agent'), { target: { value: id } });
    return Promise.resolve();
  });
  await flush();
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getHarnesses.mockResolvedValue([{ id: 'claude', label: 'Claude', enabled: true }]);
  api.getScheduleContext.mockResolvedValue({ target: { projectPath: '/work/demo' }, runtime: 'claude' });
  api.getEffectiveSettings.mockResolvedValue({});
  api.createSchedule.mockResolvedValue({});
  api.updateSchedule.mockResolvedValue({});
  api.getAgentProfiles.mockResolvedValue([agent('a1'), agent('a2', { approved: false })]);
  api.getAgentActions.mockResolvedValue([{ id: 'x', name: 'Sweep', prompt: 'Sweep {{project}} on {{branch}}' }]);
  Object.assign(window, { api });
});

afterEach(() => {
  fireEvent.keyDown(document, { key: 'Escape' });
  cleanup();
  document.body.innerHTML = '';
});

describe('the agent of a scheduled task', () => {
  test('offers the agents that can start; picking one reads the folder again for it and names its CLI', async () => {
    await open();
    expect(offered()).toEqual(['No agent', 'Agent a1']);
    expect([...select('sd-cli').options].map((option) => option.textContent)).not.toContain('From the agent');
    await pick('a1');
    expect(api.getScheduleContext).toHaveBeenLastCalledWith(expect.objectContaining({ agentProfileId: 'a1' }));
    expect(select('sd-cli').options[0]?.textContent).toBe('From the agent');
    await act(() => {
      button('Sweep').click();
      return Promise.resolve();
    });
    expect(prompt().value).toBe('Sweep this project on the current branch');
    await act(() => {
      button('Create').click();
      return Promise.resolve();
    });
    await flush();
    expect(api.createSchedule).toHaveBeenCalledWith(expect.objectContaining({ agentProfileId: 'a1', cli: null }));
  });

  test('with no agent to offer there is no field, and none is saved', async () => {
    api.getAgentProfiles.mockRejectedValue(new Error('closed'));
    await open();
    expect(field()).toBeNull();
    await act(() => {
      button('Create').click();
      return Promise.resolve();
    });
    await flush();
    expect(callsOf(api.createSchedule)[0]?.[0]).toMatchObject({ agentProfileId: null });
  });

  test("keeps the task's own agent when it cannot start any more, and saves it", async () => {
    await open({ schedule: task({ agentProfileId: 'a2', agentName: 'Agent a2', agentNote: 'wider' }) });
    expect(select('sd-agent').value).toBe('a2');
    expect(field()?.textContent).toContain('The agent may do more today than when you saved this task.');
    await pick('a1');
    expect(field()?.textContent).toContain('Saving approves the permissions it has today.');
    await pick('a2');
    await act(() => {
      button('Save').click();
      return Promise.resolve();
    });
    await flush();
    expect(api.updateSchedule).toHaveBeenCalledWith('k1', expect.objectContaining({ agentProfileId: 'a2' }));
  });

  test('a deleted agent is still named, with what main says of a task a session wrote', async () => {
    await open({ schedule: task({ agentProfileId: 'gone', agentName: 'Old reviewer', agentNote: 'session' }) });
    expect(offered()).toContain('Old reviewer');
    expect(field()?.textContent).toContain('it runs with the folder’s permissions');
    cleanup();
    document.body.innerHTML = '';
    await open({ schedule: task({ agentProfileId: 'gone' }) });
    expect(offered()).toContain('Deleted agent');
  });

  test('an action picked in a project writes its name', async () => {
    await open({ projectId: 'p1', project: partly<NonNullable<NonNullable<Parameters<typeof showScheduleDialog>[0]>['project']>>({ id: 'p1', name: 'Fernwood Shop', tracks: [], folders: [] }) });
    await pick('a1');
    await act(() => {
      button('Sweep').click();
      return Promise.resolve();
    });
    expect(prompt().value).toBe('Sweep Fernwood Shop on the current branch');
  });
});
