// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New session keeps the last permissions chosen: what Start saves and when, and what the form says of it.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const launched = vi.hoisted(() => vi.fn<(place: unknown, options: Record<string, unknown>) => void>());
vi.mock('../../app/shell/open-session', () => ({ launchNewSession: launched, openSession: vi.fn(), launchOf: vi.fn() }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: vi.fn() }));
vi.mock('../../app/report-error', async (actual) => ({ ...(await actual()), reportError: vi.fn() }));

import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { instance, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { showNewSessionDialog, showResumeSessionDialog } from './dialogs';

const PROJECT = { projectPath: '/demo/shop', projectId: 'p1', trackId: null };
const NEXT = 'If you change it, your next sessions start with it too, and so do scheduled tasks and night work.';
const KEPT = 'This folder has a mode of its own. If you change it here, it holds for this session and for new sessions in other folders.';
const reviewer = partly<AgentProfileRow>({ id: 'a1', name: 'Reviewer', role: 'Reviews', icon: 'sparkle', color: 'blue', cli: 'claude', model: '', effort: '', permissions: {}, claudeConfigDir: '', status: 'active', approved: true });
const api = { getEffectiveSettings: vi.fn(), getSetting: vi.fn(), patchSetting: vi.fn(), getAgentProfiles: vi.fn(), getHarnesses: vi.fn(), getAgentActions: vi.fn(), checkAgentStart: vi.fn() };

const settle = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
async function run(what: () => unknown): Promise<void> {
  await act(async () => {
    await what();
  });
  await settle();
}
const press = (selector: string) => run(() => must(document.querySelector<HTMLElement>(selector), selector).click());
const start = () => press('.new-session-start-btn');
const line = (): string | undefined => document.querySelector('.last-permissions')?.textContent;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  api.getEffectiveSettings.mockResolvedValue({ permissionMode: 'auto', codexSandbox: 'workspace-write' });
  api.getSetting.mockResolvedValue(null);
  api.patchSetting.mockResolvedValue({ ok: true, settings: {} });
  api.getAgentProfiles.mockResolvedValue([reviewer]);
  api.getHarnesses.mockResolvedValue([{ id: 'claude', label: 'Claude', enabled: true }]);
  api.getAgentActions.mockResolvedValue([]);
  api.checkAgentStart.mockResolvedValue({ ok: true, problems: [], notes: [] });
  window.api = partly<typeof window.api>(api);
});
afterEach(async () => {
  await run(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  document.body.innerHTML = '';
  Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

describe('Start', () => {
  test('saves the mode that was changed, and starts with it', async () => {
    await run(() => showNewSessionDialog(PROJECT));
    await press('[data-permission="bypassPermissions"]');
    expect(api.patchSetting).not.toHaveBeenCalled();
    await start();
    expect(api.patchSetting).toHaveBeenCalledExactlyOnceWith('global', { permissionMode: 'bypassPermissions' });
    expect(launched).toHaveBeenCalledExactlyOnceWith(PROJECT, expect.objectContaining({ permissionMode: 'bypassPermissions', runtime: 'claude' }));
  });

  test('saves nothing when the mode is the one it opened with, and Cancel saves nothing', async () => {
    await run(() => showNewSessionDialog(PROJECT));
    await start();
    await run(() => showNewSessionDialog(PROJECT));
    await press('[data-permission="plan"]');
    await press('.new-session-cancel-btn');
    expect(api.patchSetting).not.toHaveBeenCalled();
    expect(launched).toHaveBeenCalledOnce();
  });

  test('starts the session also when the mode cannot be saved', async () => {
    api.patchSetting.mockRejectedValue(new Error('locked'));
    await run(() => showNewSessionDialog(PROJECT));
    await press('[data-permission="plan"]');
    await start();
    expect(launched).toHaveBeenCalledExactlyOnceWith(PROJECT, expect.objectContaining({ permissionMode: 'plan' }));
  });

  test('saves it also for a session a split starts, whose form opens with what the other session had', async () => {
    const onStart = vi.fn();
    await run(() => showNewSessionDialog(PROJECT, 'claude', { overrides: { permissionMode: 'plan' }, onStart }));
    await start();
    expect(api.patchSetting).not.toHaveBeenCalled();
    await run(() => showNewSessionDialog(PROJECT, 'claude', { overrides: { permissionMode: 'plan' }, onStart }));
    await press('[data-permission="auto"]');
    await start();
    expect(api.patchSetting).toHaveBeenCalledExactlyOnceWith('global', { permissionMode: 'auto' });
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  test("saves nothing of the folder's own permissions when a split's Bypass Approvals and Sandbox is taken off", async () => {
    const own = { codexSandbox: 'danger-full-access', codexApproval: 'never' };
    api.getEffectiveSettings.mockResolvedValue(own);
    api.getSetting.mockResolvedValue(own);
    await run(() => showNewSessionDialog(PROJECT, 'codex', { overrides: { dangerouslySkipPermissions: true } }));
    await press('[data-config-field="dangerouslySkipPermissions"] input');
    await start();
    expect(launched).toHaveBeenCalledExactlyOnceWith(PROJECT, expect.objectContaining({ ...own, dangerouslySkipPermissions: false }));
    expect(api.patchSetting).not.toHaveBeenCalled();
  });

  test("saves nothing with an agent: the mode is changed over the agent's", async () => {
    await run(() => showNewSessionDialog(PROJECT, 'claude', { agentId: 'a1' }));
    await press('[data-permission="plan"]');
    await start();
    expect(api.patchSetting).not.toHaveBeenCalled();
    expect(launched).toHaveBeenCalledOnce();
  });
});

describe('the line under the permissions', () => {
  test('says where a change goes, under the modes; not with an agent', async () => {
    await run(() => showNewSessionDialog(PROJECT));
    expect(line()).toBe(NEXT);
    expect(document.querySelector('[data-config-field="permissionMode"]')?.nextElementSibling?.className).toContain('last-permissions');
    const agent = instance(document.querySelector('select[aria-label="Agent"]'), HTMLSelectElement);
    await run(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(agent, 'a1');
      agent.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(line()).toBeUndefined();
  });

  test('says that a folder with a mode of its own keeps it', async () => {
    api.getSetting.mockImplementation((key: string) => Promise.resolve(key === 'project:/demo/shop' ? { permissionMode: 'plan' } : null));
    await run(() => showNewSessionDialog(PROJECT));
    expect(line()).toBe(KEPT);
  });

  test('of Codex, comes after the last of its permissions; of OpenCode, is not there', async () => {
    await run(() => showNewSessionDialog(PROJECT, 'codex'));
    expect(line()).toContain('If you change these');
    expect(document.querySelector('[data-config-field="dangerouslySkipPermissions"]')?.nextElementSibling?.className).toContain('last-permissions');
    await press('.new-session-cancel-btn');
    await run(() => showNewSessionDialog(PROJECT, 'opencode'));
    expect(document.querySelector('[data-config-field="dangerouslySkipPermissions"]')).not.toBeNull();
    expect(line()).toBeUndefined();
  });

  test('is not there when a session is resumed: that form changes that session', async () => {
    await run(() => showResumeSessionDialog({ sessionId: 's1', projectPath: '/demo/shop' }));
    expect(document.querySelector('[data-permission="plan"]')).not.toBeNull();
    expect(line()).toBeUndefined();
  });
});
